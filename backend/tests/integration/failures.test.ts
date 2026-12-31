/** Background work that was given up on: what Admins see of it, and how they run it again. */
import type { FailureCounts, FailureKind, FailuresPage, ProcessingFailure } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { EmailJob } from '../../src/features/emails/queue-emails.js';
import type { Database } from '../../src/infrastructure/database.js';
import { createFakeClock, type FakeClock } from '../support/fake-clock.js';
import { createTestApplication, insertTestApplicant } from './support/application-factories.js';
import { createTestUser, deactivateTestUser, type TestUser } from './support/factories.js';
import { historyOfOrganisation } from './support/history.js';
import { openOwnDatabase } from './support/resources.js';
import { errorOf, refusalOf } from './support/responses.js';
import { createTestConflict } from './support/review-factories.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

const DAY_MS = 24 * 60 * 60_000;
const NOT_READ = {
  processing_status: 'failed',
  applicant_name: null,
  charity_number: null,
  project_title: null,
  amount_requested_minor: null,
  project_start_date: null,
  duration_months: null,
  contact_email: null,
  programme: null,
} as const;

/** Jobs have no organisation to keep tests apart, so this file has a database of its own. */
let db: Database;
let app: Express;
let time: FakeClock;

beforeAll(async () => {
  db = await openOwnDatabase('failures');
  time = createFakeClock();
  ({ app } = await createTestApp({ db, clock: time.clock }));
});

afterEach(async () => {
  await db.deleteFrom('jobs').execute();
});

type SignedIn = TestUser & { cookie: string };

function get({ cookie }: SignedIn, kind: FailureKind, query: object = {}) {
  return request(app)
    .get('/api/failures')
    .query({ kind, ...query })
    .set('Cookie', cookie);
}

async function list(admin: SignedIn, kind: FailureKind): Promise<ProcessingFailure[]> {
  const response = await get(admin, kind);
  expect(response.status).toBe(200);
  return (response.body as FailuresPage).items;
}

async function count({ cookie }: SignedIn): Promise<FailureCounts> {
  const response = await request(app).get('/api/failures/counts').set('Cookie', cookie);
  return response.body as FailureCounts;
}

function retry({ cookie }: SignedIn, kind: string, id: number) {
  return request(app).post(`/api/failures/${kind}/${id}/retry`).set('Cookie', cookie);
}

function jobs() {
  return db
    .selectFrom('jobs')
    .select(['queue', 'status', 'attempts', 'payload', 'max_attempts', 'last_error'])
    .orderBy('id')
    .execute();
}

/** A job that a worker has given up on. */
async function addDeadJob(
  queue: 'email' | 'export' | 'extraction' | 'webhook',
  payload: object,
  error = 'connect ECONNREFUSED',
): Promise<number> {
  const { insertId } = await db
    .insertInto('jobs')
    .values({
      queue,
      payload: JSON.stringify(payload),
      status: 'dead',
      attempts: 8,
      last_error: error,
    })
    .executeTakeFirstOrThrow();
  return Number(insertId);
}

/** An application whose PDF couldn't be read. */
async function addUnreadable({ organisationId }: TestUser, values: object = {}) {
  const { id } = await createTestApplication(db, organisationId, 'submitted', {
    ...NOT_READ,
    ...values,
    document: { original_filename: 'scan.pdf', processing_error: 'This PDF is only a picture' },
  });
  await addDeadJob('extraction', { organisationId, applicationId: id });
  return id;
}

async function addFailedDelivery(
  { organisationId }: TestUser,
  { isDeleted = false, enabled = true, applicantId }: Partial<DeliveryOptions> = {},
) {
  const { id: applicationId } = await createTestApplication(db, organisationId, 'in_review', {
    ...(applicantId !== undefined && { applicant_id: applicantId }),
  });
  const endpoint = await db
    .insertInto('webhook_endpoints')
    .values({
      org_id: organisationId,
      url: 'https://partner.example/heron',
      secret_encrypted: Buffer.alloc(60),
      encryption_key_id: 'test',
      enabled,
      deleted_at: isDeleted ? new Date() : null,
    })
    .executeTakeFirstOrThrow();
  const delivery = await db
    .insertInto('webhook_deliveries')
    .values({
      org_id: organisationId,
      endpoint_id: Number(endpoint.insertId),
      application_id: applicationId,
      event_id: crypto.randomUUID(),
      event_type: 'application.status_changed',
      payload: '{}',
      status: 'failed',
      attempts: 8,
      last_error: 'It answered with status 500',
    })
    .executeTakeFirstOrThrow();
  const id = Number(delivery.insertId);
  await addDeadJob('webhook', { organisationId, deliveryId: id });
  return { id, applicationId, webhookId: Number(endpoint.insertId) };
}

interface DeliveryOptions {
  isDeleted: boolean;
  enabled: boolean;
  applicantId: number;
}

async function addFailedExport({ id, organisationId }: TestUser, expiresInDays = 7) {
  const now = time.clock();
  const { insertId } = await db
    .insertInto('exports')
    .values({
      org_id: organisationId,
      requested_by_user_id: id,
      filters: '{"sort":"receivedAt","direction":"desc"}',
      status: 'failed',
      rows_written: 5_000,
      finished_at: now,
      expires_at: new Date(now.getTime() + expiresInDays * DAY_MS),
    })
    .executeTakeFirstOrThrow();
  await addDeadJob('export', { organisationId, exportId: Number(insertId) });
  return Number(insertId);
}

describe('PDFs that could not be read', () => {
  it('are listed until someone enters a value or goes on with the application', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const id = await addUnreadable(admin);
    await addUnreadable(admin, { project_title: 'Typed in by hand' });
    await createTestApplication(db, admin.organisationId, 'eligibility', NOT_READ);
    await createTestApplication(db, admin.organisationId, 'submitted');

    expect(await list(admin, 'pdf')).toEqual([
      {
        kind: 'pdf',
        id,
        startedAt: expect.any(String) as string,
        error: 'This PDF is only a picture',
        application: { id, name: 'scan.pdf' },
      },
    ]);
    expect(await count(admin)).toEqual({ pdf: 1, email: 0, webhook: 0, export: 0 });
  });

  it('are read again, once, and never over what people have entered', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const id = await addUnreadable(admin);
    const typed = await addUnreadable(admin, { programme: 'health' });

    const answers = await Promise.all([retry(admin, 'pdf', id), retry(admin, 'pdf', id)]);

    expect(answers.map(({ status }) => status).toSorted()).toEqual([204, 409]);
    expect(refusalOf(await retry(admin, 'pdf', typed))).toBe('409 already_handled');
    // The dead job of this one is gone, and that of the other one is still there.
    expect(await jobs()).toMatchObject([
      { status: 'dead', payload: { applicationId: typed } },
      { status: 'ready', attempts: 0, max_attempts: 5, payload: { applicationId: id } },
    ]);
    const saved = await db
      .selectFrom('applications')
      .innerJoin('application_documents as document', 'document.application_id', 'applications.id')
      .select(['processing_status', 'processing_error', 'version'])
      .where('applications.id', '=', id)
      .executeTakeFirst();
    expect(saved).toEqual({ processing_status: 'queued', processing_error: null, version: 2 });
    expect(await list(admin, 'pdf')).toEqual([]);
    const history = await historyOfOrganisation(db, admin.organisationId);
    expect(history).toMatchObject([
      { action: 'application.reading_restarted', actor_user_id: admin.id, application_id: id },
    ]);
  });
});

describe('emails that could not be sent', () => {
  it('are listed by whom they are for and what they are about, and sent again', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const reviewer = await createTestUser(db, 'reviewer', organisationId);
    const application = await createTestApplication(db, organisationId, 'in_review');
    const applicantId = await insertTestApplicant(db, organisationId, { name: 'Lantern' });
    const emails: EmailJob[] = [
      {
        type: 'review_needed',
        organisationId,
        userId: reviewer.id,
        applicationId: application.id,
      },
      { type: 'bank_account_changed', organisationId, userId: admin.id, applicantId, version: 2 },
    ];
    const reviewId = await addDeadJob('email', emails[0]!, 'Mailbox not found');
    const accountId = await addDeadJob('email', emails[1]!);

    expect(await list(admin, 'email')).toMatchObject([
      {
        id: accountId,
        type: 'bank_account_changed',
        recipient: { id: admin.id },
        application: null,
        applicant: { id: applicantId, name: 'Lantern' },
      },
      {
        id: reviewId,
        type: 'review_needed',
        error: 'Mailbox not found',
        recipient: { id: reviewer.id },
        application: { id: application.id, name: 'A garden for everyone' },
        applicant: null,
      },
    ]);

    expect((await retry(admin, 'email', reviewId)).status).toBe(204);
    expect(refusalOf(await retry(admin, 'email', reviewId))).toBe('409 already_handled');
    expect(await jobs()).toMatchObject([
      { status: 'ready', attempts: 0, last_error: null, payload: emails[0]! },
      { status: 'dead' },
    ]);
    expect((await count(admin)).email).toBe(1);
    const history = await historyOfOrganisation(db, organisationId);
    expect(history).toMatchObject([
      {
        action: 'user.email_resent',
        entity_id: reviewer.id,
        application_id: application.id,
        changes: { email: { from: null, to: 'review_needed' } },
      },
    ]);
  });
});

describe('webhook deliveries that did not arrive', () => {
  it('are listed for webhooks that are still there, and sent again', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { id, applicationId } = await addFailedDelivery(admin);
    const deleted = await addFailedDelivery(admin, { isDeleted: true });
    const off = await addFailedDelivery(admin, { enabled: false });

    expect(await list(admin, 'webhook')).toMatchObject([
      { id: off.id },
      {
        id,
        event: 'application.status_changed',
        url: 'https://partner.example/heron',
        error: 'It answered with status 500',
        application: { id: applicationId, name: 'A garden for everyone' },
      },
    ]);
    expect((await retry(admin, 'webhook', id)).status).toBe(204);
    expect(refusalOf(await retry(admin, 'webhook', id))).toBe('409 already_handled');
    expect(refusalOf(await retry(admin, 'webhook', deleted.id))).toBe('409 already_handled');
    expect(refusalOf(await retry(admin, 'webhook', off.id))).toBe('409 webhook_off');
    expect((await count(admin)).webhook).toBe(1);
    expect((await jobs()).filter(({ status }) => status === 'ready')).toMatchObject([
      { queue: 'webhook', payload: { deliveryId: id } },
    ]);
  });
});

describe('exports that could not be written', () => {
  it('are listed for everyone in the organisation until they expire, and written again', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const officer = await createTestUser(db, 'officer', admin.organisationId);
    const id = await addFailedExport(officer);
    const expired = await addFailedExport(officer, 0);

    expect(await list(admin, 'export')).toMatchObject([
      { id, error: null, requestedBy: { id: officer.id } },
    ]);
    expect((await retry(admin, 'export', id)).status).toBe(204);
    expect(refusalOf(await retry(admin, 'export', id))).toBe('409 already_handled');
    expect(refusalOf(await retry(admin, 'export', expired))).toBe('409 already_handled');

    const saved = await db.selectFrom('exports').selectAll().where('id', '=', id).execute();
    expect(saved).toMatchObject([
      { status: 'queued', rows_written: 0, finished_at: null, expires_at: null },
    ]);
    expect((await jobs()).filter(({ status }) => status === 'ready')).toMatchObject([
      { queue: 'export', max_attempts: 4, payload: { exportId: id } },
    ]);
    const history = await historyOfOrganisation(db, admin.organisationId);
    expect(history).toMatchObject([{ action: 'user.export_restarted', entity_id: officer.id }]);
  });

  it('are not written for someone who may not export any more', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const officer = await createTestUser(db, 'officer', admin.organisationId);
    const id = await addFailedExport(officer);
    await deactivateTestUser(db, officer.id);

    const reason = 'The person who asked for it may not export applications any more';
    expect(await list(admin, 'export')).toMatchObject([{ id, error: reason }]);
    const refused = await retry(admin, 'export', id);
    expect(refusalOf(refused)).toBe('409 cannot_export');
    expect(errorOf(refused).message).toBe(reason);
  });
});

describe('who sees and restarts failures', () => {
  /** One failure of each kind, by kind. */
  async function addOneOfEach(admin: TestUser): Promise<Record<FailureKind, number>> {
    const { id: userId, organisationId } = admin;
    const application = await createTestApplication(db, organisationId, 'in_review');
    const email: EmailJob = {
      type: 'reviewer_missing',
      organisationId,
      userId,
      applicationId: application.id,
    };
    return {
      pdf: await addUnreadable(admin),
      email: await addDeadJob('email', email),
      webhook: (await addFailedDelivery(admin)).id,
      export: await addFailedExport(admin),
    };
  }

  it('is up to the Admins of the same organisation', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const stranger = await signInNewUser(db, app, 'admin');
    const officer = await signInNewUser(db, app, 'officer', admin.organisationId);
    const failures = await addOneOfEach(admin);

    expect(await count(admin)).toEqual({ pdf: 1, email: 1, webhook: 1, export: 1 });
    expect(await count(stranger)).toEqual({ pdf: 0, email: 0, webhook: 0, export: 0 });
    for (const [kind, id] of Object.entries(failures) as [FailureKind, number][]) {
      expect(await list(stranger, kind), kind).toEqual([]);
      expect(refusalOf(await retry(stranger, kind, id)), kind).toBe('409 already_handled');
      expect(refusalOf(await retry(officer, kind, id)), kind).toBe('403 not_allowed');
    }
    expect(refusalOf(await get(officer, 'pdf'))).toBe('403 not_allowed');
    expect((await jobs()).every(({ status }) => status === 'dead')).toBe(true);
    expect((await retry(admin, 'invoice', 1)).status).toBe(422);
  });

  it('leaves out applications that a conflict of interest hides', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { id: userId, organisationId } = admin;
    const applicantId = await insertTestApplicant(db, organisationId);
    const delivery = await addFailedDelivery(admin, { applicantId });
    const email: EmailJob = {
      type: 'application_scored',
      organisationId,
      userId,
      applicationId: delivery.applicationId,
    };
    const emailId = await addDeadJob('email', email);
    await createTestConflict(db, organisationId, { userId, applicantId });

    expect(await count(admin)).toEqual({ pdf: 0, email: 0, webhook: 0, export: 0 });
    expect(await list(admin, 'email')).toEqual([]);
    expect(refusalOf(await retry(admin, 'email', emailId))).toBe('409 already_handled');
    expect(refusalOf(await retry(admin, 'webhook', delivery.id))).toBe('409 already_handled');
    // The log of the webhook keeps the same secret.
    const log = await request(app)
      .get(`/api/webhooks/${delivery.webhookId}/deliveries`)
      .set('Cookie', admin.cookie);
    expect((log.body as FailuresPage).items).toEqual([]);
  });

  it('shows long lists page by page, the newest first', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const ids = [
      await addUnreadable(admin),
      await addUnreadable(admin),
      await addUnreadable(admin),
    ];

    const first = (await get(admin, 'pdf', { limit: 2 })).body as FailuresPage;
    const cursor = first.nextCursor;
    const second = (await get(admin, 'pdf', { limit: 2, cursor })).body as FailuresPage;

    expect([...first.items, ...second.items].map(({ id }) => id)).toEqual(ids.toReversed());
    expect(second.nextCursor).toBeNull();
  });
});
