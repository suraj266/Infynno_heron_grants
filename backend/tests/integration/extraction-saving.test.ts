/** The job that reads a PDF: what it saves, and when it must leave an application alone. */
import type { ApplicationState, ProcessingStatus } from '@heron/shared';
import { describe, expect, it, vi } from 'vitest';
import { createExtractionHandler } from '../../src/features/extraction/extraction.service.js';
import { EXTRACTOR_VERSION } from '../../src/features/extraction/extract-values.js';
import type { FileStorage } from '../../src/infrastructure/file-storage.js';
import type { ClaimedJob } from '../../src/jobs/jobs.repository.js';
import { createMemoryStorage } from '../support/memory-storage.js';
import { createPdfWithoutText, createTextPdf } from '../support/pdf.js';
import { createTestApplication, type TestApplication } from './support/application-factories.js';
import { createTestOrganisation } from './support/factories.js';
import { historyOfApplication } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { createTestRound } from './support/round-factories.js';

const NOW = new Date('2027-01-05T09:30:00.000Z');
const NO_SIGNAL = new AbortController().signal;
const STORAGE_KEY = 'applications/test.pdf';

const db = openDatabase();

/** Applications as they are right after the upload: without any values. */
const NOT_READ = {
  applicant_name: null,
  charity_number: null,
  project_title: null,
  amount_requested_minor: null,
  project_start_date: null,
  duration_months: null,
  contact_email: null,
  programme: null,
};

const APPLICATION_TEXT = [
  'Applicant: Lantern Reading Project',
  'Charity number: 1158803',
  'Project title: Reading buddies for primary schools',
  'Amount requested: £24,000.00',
  'Project start: 2027-01-20',
  'Duration: 12 months',
  'Contact: info@lantern.example',
];

/** An application that waits to be read, and the handler that will find this PDF in its storage. */
async function prepare(
  pdf: Buffer,
  {
    state = 'submitted',
    processingStatus = 'queued',
    currency = 'GBP',
  }: { state?: ApplicationState; processingStatus?: ProcessingStatus; currency?: string } = {},
) {
  const organisationId = await createTestOrganisation(db);
  const application = await createTestApplication(db, organisationId, state, {
    ...NOT_READ,
    round_id: (await createTestRound(db, organisationId, { currency })).id,
    processing_status: processingStatus,
    document: { storage_key: STORAGE_KEY },
  });
  const storage = createMemoryStorage();
  await storage.save(STORAGE_KEY, pdf, 'application/pdf');
  return { application, storage, handler: createHandler(storage) };
}

function createHandler(storage: FileStorage) {
  return createExtractionHandler({ db, storage, clock: () => NOW });
}

function jobFor({
  id,
  organisationId,
}: Pick<TestApplication, 'id' | 'organisationId'>): ClaimedJob {
  return {
    id: 1,
    queue: 'extraction',
    payload: { organisationId, applicationId: id },
    attempt: 1,
    maxAttempts: 5,
    workerId: 'test',
  };
}

function loadApplication({ id }: TestApplication) {
  return db
    .selectFrom('applications')
    .innerJoin('application_documents as document', 'document.application_id', 'applications.id')
    .select([
      'state',
      'version',
      'processing_status',
      'applicant_name',
      'charity_number',
      'project_title',
      'amount_requested_minor',
      'project_start_date',
      'duration_months',
      'contact_email',
      'programme',
      'document.extracted_text',
      'document.extracted_values',
      'document.extractor_version',
      'document.processing_error',
      'document.processed_at',
    ])
    .where('applications.id', '=', id)
    .executeTakeFirstOrThrow();
}

describe('reading an application', () => {
  it('saves the values, how they were found, and a line of history', async () => {
    const { application, handler } = await prepare(await createTextPdf(APPLICATION_TEXT));

    await handler.run(jobFor(application), NO_SIGNAL);

    expect(await loadApplication(application)).toMatchObject({
      state: 'submitted',
      version: 2,
      processing_status: 'done',
      applicant_name: 'Lantern Reading Project',
      charity_number: '1158803',
      project_title: 'Reading buddies for primary schools',
      amount_requested_minor: 2_400_000,
      project_start_date: '2027-01-20',
      duration_months: 12,
      contact_email: 'info@lantern.example',
      programme: 'education',
      extracted_text: expect.stringContaining('Reading buddies') as string,
      extracted_values: {
        charityNumber: {
          value: '1158803',
          confidence: 0.95,
          sourceText: 'Charity number: 1158803',
          warning: null,
        },
      },
      extractor_version: EXTRACTOR_VERSION,
      processing_error: null,
      processed_at: NOW,
    });
    expect(await historyOfApplication(db, application.id)).toEqual([
      {
        action: 'application.read',
        actor_user_id: null,
        changes: {
          applicantName: { from: null, to: 'Lantern Reading Project' },
          charityNumber: { from: null, to: '1158803' },
          projectTitle: { from: null, to: 'Reading buddies for primary schools' },
          amountRequestedMinor: { from: null, to: 2_400_000 },
          projectStartDate: { from: null, to: '2027-01-20' },
          durationMonths: { from: null, to: 12 },
          contactEmail: { from: null, to: 'info@lantern.example' },
          programme: { from: null, to: 'education' },
        },
      },
    ]);
  });

  it('compares the amount with the currency of the round', async () => {
    const pdf = await createTextPdf(['Amount requested: £24,000']);
    const { application, handler } = await prepare(pdf, { currency: 'EUR' });

    await handler.run(jobFor(application), NO_SIGNAL);

    const { amount_requested_minor: amount, extracted_values: extracted } =
      await loadApplication(application);
    expect(amount).toBe(2_400_000);
    expect(extracted).toMatchObject({
      amountRequestedMinor: {
        warning: 'The PDF gives this amount in £, but the round is in EUR. It was not converted.',
      },
    });
  });

  it('changes nothing when it runs again', async () => {
    const { application, handler } = await prepare(await createTextPdf(APPLICATION_TEXT));
    await handler.run(jobFor(application), NO_SIGNAL);
    const before = await loadApplication(application);

    await handler.run(jobFor(application), NO_SIGNAL);
    await handler.onGivenUp?.(jobFor(application), new Error('Too late'));

    expect(await loadApplication(application)).toEqual(before);
    expect(await historyOfApplication(db, application.id)).toHaveLength(1);
  });

  it('works again after a worker crashed in the middle', async () => {
    const { application, handler } = await prepare(await createTextPdf(APPLICATION_TEXT), {
      processingStatus: 'processing',
    });

    await handler.run(jobFor(application), NO_SIGNAL);

    expect(await loadApplication(application)).toMatchObject({
      processing_status: 'done',
      charity_number: '1158803',
    });
  });

  it.each<[string, ApplicationState, ProcessingStatus]>([
    ['was already read', 'submitted', 'done'],
    ['could not be read before', 'submitted', 'failed'],
    ['is already checked by people', 'eligibility', 'queued'],
  ])('leaves an application alone that %s', async (_what, state, processingStatus) => {
    const pdf = await createTextPdf(APPLICATION_TEXT);
    const { application, handler } = await prepare(pdf, { state, processingStatus });
    const before = await loadApplication(application);

    await handler.run(jobFor(application), NO_SIGNAL);

    expect(await loadApplication(application)).toEqual(before);
    expect(await historyOfApplication(db, application.id)).toEqual([]);
  });

  it('saves nothing if the application was picked up in the meantime', async () => {
    const { application, storage } = await prepare(await createTextPdf(APPLICATION_TEXT));
    const handler = createHandler({
      ...storage,
      async read(key) {
        await db
          .updateTable('applications')
          .set({ processing_status: 'done', applicant_name: 'Typed by a person' })
          .where('id', '=', application.id)
          .execute();
        return storage.read(key);
      },
    });

    await handler.run(jobFor(application), NO_SIGNAL);

    expect(await loadApplication(application)).toMatchObject({
      version: 1,
      applicant_name: 'Typed by a person',
      charity_number: null,
      extracted_values: null,
    });
  });

  it('never touches the application of another organisation', async () => {
    const { application, handler } = await prepare(await createTextPdf(APPLICATION_TEXT));
    const before = await loadApplication(application);
    const job = jobFor({ id: application.id, organisationId: await createTestOrganisation(db) });

    await handler.run(job, NO_SIGNAL);
    await handler.onGivenUp?.(job, new Error('Given up'));

    expect(await loadApplication(application)).toEqual(before);
  });
});

describe('a PDF that can never be read', () => {
  it('is marked as failed, and the job is not tried again', async () => {
    const { application, handler } = await prepare(await createPdfWithoutText());

    // The queue tries a job again when it throws, so it must not.
    await handler.run(jobFor(application), NO_SIGNAL);

    const message = expect.stringContaining('No text was found in this PDF') as string;
    expect(await loadApplication(application)).toMatchObject({
      state: 'submitted',
      processing_status: 'failed',
      processing_error: message,
      processed_at: NOW,
      applicant_name: null,
      extracted_values: null,
    });
    expect(await historyOfApplication(db, application.id)).toEqual([
      {
        action: 'application.reading_failed',
        actor_user_id: null,
        changes: { processingError: { from: null, to: message } },
      },
    ]);
  });
});

describe('a failure that may be gone next time', () => {
  it('lets the job run again, and then succeeds', async () => {
    const { application, storage } = await prepare(await createTextPdf(APPLICATION_TEXT));
    const read = vi.fn((key: string) => storage.read(key));
    read.mockRejectedValueOnce(new Error('The storage is not reachable'));
    const handler = createHandler({ ...storage, read });

    await expect(handler.run(jobFor(application), NO_SIGNAL)).rejects.toThrow('not reachable');
    expect(await loadApplication(application)).toMatchObject({ processing_status: 'processing' });
    expect(await historyOfApplication(db, application.id)).toEqual([]);

    await handler.run(jobFor(application), NO_SIGNAL);
    expect(await loadApplication(application)).toMatchObject({ processing_status: 'done' });
  });

  it('ends with a general message when the job is given up', async () => {
    const { application, handler } = await prepare(await createTextPdf(APPLICATION_TEXT));

    await handler.onGivenUp?.(jobFor(application), new Error('connect ECONNREFUSED 10.0.0.7'));

    const { processing_status: status, processing_error: error } =
      await loadApplication(application);
    expect(status).toBe('failed');
    expect(error).toBe(
      'This PDF could not be read because of a technical problem. Please enter the values yourself.',
    );
  });
});
