/** CSV files of applications: asking for one, the job that writes it, and who can download it. */
import type { ApplicationExport } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createExportHandler } from '../../src/features/exports/export-handler.js';
import { getRoleId } from '../../src/features/organisations/organisations.repository.js';
import type { Database } from '../../src/infrastructure/database.js';
import type { FileStorage } from '../../src/infrastructure/file-storage.js';
import type { ClaimedJob } from '../../src/jobs/jobs.repository.js';
import { createFakeClock, type FakeClock } from '../support/fake-clock.js';
import { createMemoryStorage, type MemoryStorage } from '../support/memory-storage.js';
import { createTestApplication, insertTestApplicant } from './support/application-factories.js';
import { createTestUser, deactivateTestUser, type TestUser } from './support/factories.js';
import { openDatabase } from './support/resources.js';
import { fieldsOf, refusalOf } from './support/responses.js';
import { createTestConflict } from './support/review-factories.js';
import { createTestRound } from './support/round-factories.js';
import { createTestApp, signIn, signInNewUser } from './support/test-app.js';

const NO_SIGNAL = new AbortController().signal;
const DAY_MS = 24 * 60 * 60_000;

let db: Database;
let app: Express;
let storage: MemoryStorage;
let time: FakeClock;

beforeAll(async () => {
  db = openDatabase();
  storage = createMemoryStorage();
  time = createFakeClock();
  ({ app } = await createTestApp({ db, storage, clock: time.clock }));
});

type SignedIn = TestUser & { cookie: string };

function get(cookie: string, path = '') {
  return request(app).get(`/api/exports${path}`).set('Cookie', cookie);
}

async function startExport(cookie: string, filters: object = {}): Promise<ApplicationExport> {
  const response = await request(app).post('/api/exports').set('Cookie', cookie).send(filters);
  expect(response.status).toBe(202);
  return response.body as ApplicationExport;
}

/** The job that a worker would find for this export. */
async function findJob(exportId: number): Promise<ClaimedJob> {
  const jobs = await db
    .selectFrom('jobs')
    .select(['id', 'queue', 'payload', 'max_attempts as maxAttempts'])
    .where('queue', '=', 'export')
    .execute();
  const job = jobs.find(({ payload }) => payload.exportId === exportId);
  if (!job) throw new Error(`No job was added for export ${exportId}`);
  return { ...job, attempt: 1, workerId: 'test' };
}

function createHandler(usedStorage: FileStorage = storage) {
  return createExportHandler({ db, storage: usedStorage, clock: time.clock });
}

/** Does the worker's part, and returns the export as its owner then sees it. */
async function runExport({ cookie }: SignedIn, exportId: number): Promise<ApplicationExport> {
  await createHandler().run(await findJob(exportId), NO_SIGNAL);
  return (await get(cookie, `/${exportId}`)).body as ApplicationExport;
}

/** The lines of the finished file, without the header. */
async function downloadLines({ cookie }: SignedIn, exportId: number): Promise<string[]> {
  const { status, text } = await get(cookie, `/${exportId}/file`);
  expect(status).toBe(200);
  return text.split('\r\n').slice(1, -1);
}

/** Exports with these filters and returns the project titles in the file, in their order. */
async function exportTitles(user: SignedIn, filters: object = {}): Promise<string[]> {
  const { id } = await startExport(user.cookie, filters);
  await runExport(user, id);
  return (await downloadLines(user, id)).map((line) => line.split(',')[9] ?? '');
}

describe('exporting applications', () => {
  it('writes the file in the background, for the person who asked for it', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const { organisationId, cookie } = officer;
    const round = await createTestRound(db, organisationId, {
      name: 'Winter 2026',
      closesOn: '2026-11-30',
    });
    const { id } = await createTestApplication(db, organisationId, 'awarded', {
      round_id: round.id,
      external_reference: 'CRM-7',
      received_at: round.closesAt,
      updated_at: new Date('2026-12-16T09:00:00.000Z'),
      applicant_name: '=HYPERLINK("http://x.example")',
      project_title: 'Zoë’s garden, part 2',
      amount_requested_minor: 125_050,
      awarded_minor: 100_000,
    });

    const waiting = await startExport(cookie, { round: round.id, state: 'awarded' });
    expect(waiting).toMatchObject({
      status: 'queued',
      rowsWritten: 0,
      filters: ['Round: Winter 2026', 'State: Awarded'],
      finishedAt: null,
      expiresAt: null,
    });
    expect(refusalOf(await get(cookie, `/${waiting.id}/file`))).toBe('409 export_not_ready');

    const now = time.clock();
    expect(await runExport(officer, waiting.id)).toMatchObject({
      status: 'ready',
      rowsWritten: 1,
      finishedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 7 * DAY_MS).toISOString(),
    });

    const file = await get(cookie, `/${waiting.id}/file`);
    expect(file.headers).toMatchObject({
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': expect.stringMatching(
        /^attachment; filename="applications-\d+\.csv"/,
      ) as string,
    });
    expect(file.text).toBe(
      [
        '\uFEFFID,External reference,Round,State,Late,Received (UTC),Applicant name,' +
          'Linked applicant,Charity number,Project title,Programme,Amount requested,Currency,' +
          'Project start,Duration (months),Contact email,Officer,Priority,Final score,' +
          'Amount awarded,Decided (UTC),Decline reason,Updated (UTC)',
        `${id},CRM-7,Winter 2026,Awarded,Yes,2026-11-30T17:00:00.000Z,` +
          `"'=HYPERLINK(""http://x.example"")",Test charity,1234567,"Zoë’s garden, part 2",` +
          'Community,1250.50,GBP,2027-04-01,12,hello@charity.example,Test officer,Normal,7.50,' +
          '1000.00,2026-12-15T10:00:00.000Z,,2026-12-16T09:00:00.000Z',
        '',
      ].join('\r\n'),
    );
  });

  it('has the applications of the list, by the filters, order and clock of the person', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const { organisationId, id: userId } = officer;
    await db
      .updateTable('users')
      .set({ timezone: 'Asia/Tokyo' })
      .where('id', '=', userId)
      .execute();
    // In Tokyo, 2 December 2026 starts at 15:00 UTC on the day before.
    const received = {
      Early: '2026-12-01T14:59:59.999Z',
      First: '2026-12-01T15:00:00.000Z',
      Last: '2026-12-02T14:59:59.999Z',
      Late: '2026-12-02T15:00:00.000Z',
    };
    for (const [project_title, receivedAt] of Object.entries(received)) {
      const received_at = new Date(receivedAt);
      await createTestApplication(db, organisationId, 'submitted', { project_title, received_at });
    }

    const day = { receivedFrom: '2026-12-02', receivedTo: '2026-12-02' };
    expect(await exportTitles(officer, day)).toEqual(['Last', 'First']);
    expect(await exportTitles(officer, { direction: 'asc' })).toEqual(Object.keys(received));
    const { filters } = await startExport(officer.cookie, day);
    expect(filters).toEqual(['Received from: 2 Dec 2026', 'Received to: 2 Dec 2026']);
  });

  it('leaves out conflicts of interest and other organisations', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const { organisationId, id: userId } = officer;
    const applicantId = await insertTestApplicant(db, organisationId);
    await createTestApplication(db, organisationId, 'submitted', { project_title: 'Seen' });
    await createTestApplication(db, organisationId, 'submitted', { applicant_id: applicantId });
    await createTestApplication(db, (await createTestUser(db)).organisationId);
    const { id } = await startExport(officer.cookie);
    // Declared after asking, so what counts is the moment of writing.
    await createTestConflict(db, organisationId, { userId, applicantId });

    expect(await runExport(officer, id)).toMatchObject({ rowsWritten: 1 });
    expect((await downloadLines(officer, id))[0]).toContain('Seen');
  });

  it('has every application once, also when one changes while the file is written', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const { organisationId, cookie } = officer;
    const count = 5_001;
    const { roundId, id: oldest } = await createTestApplication(db, organisationId, 'submitted', {
      updated_at: new Date('2026-01-01T00:00:00.000Z'),
    });
    await db
      .insertInto('applications')
      .values(
        Array.from({ length: count - 1 }, (_, index) => ({
          org_id: organisationId,
          round_id: roundId,
          updated_at: new Date(Date.UTC(2026, 5, 1) + index),
        })),
      )
      .execute();
    const { id } = await startExport(cookie, { sort: 'updated' });
    // As the first page of 5,000 is on its way, the one application of the second page changes.
    const change = db
      .updateTable('applications')
      .set({ updated_at: new Date() })
      .where('id', '=', oldest);
    const changingDb = db.withPlugin({
      transformQuery: ({ node }) => node,
      async transformResult({ result }) {
        if (result.rows.length === count) await change.execute();
        return result;
      },
    });

    await createExportHandler({ db: changingDb, storage, clock: time.clock }).run(
      await findJob(id),
      NO_SIGNAL,
    );

    const ids = (await downloadLines(officer, id)).map((line) => line.split(',')[0]);
    expect(ids).toHaveLength(count);
    expect(new Set(ids).size).toBe(count);
    expect(ids.at(-1)).toBe(String(oldest));
    expect((await get(cookie, `/${id}`)).body).toMatchObject({ rowsWritten: count });
  });

  it('starts again when an attempt fails, and leaves a finished file alone', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    await createTestApplication(db, officer.organisationId);
    const { id } = await startExport(officer.cookie);
    const brokenStorage = { ...storage, saveStream: () => Promise.reject(new Error('No space')) };

    const failed = createHandler(brokenStorage).run(await findJob(id), NO_SIGNAL);
    await expect(failed).rejects.toThrow('No space');
    expect((await get(officer.cookie, `/${id}`)).body).toMatchObject({ status: 'running' });

    expect(await runExport(officer, id)).toMatchObject({ status: 'ready', rowsWritten: 1 });
    // The worker crashed before it could say that the job was done, so the job runs again.
    await createHandler(brokenStorage).run(await findJob(id), NO_SIGNAL);
    await createHandler().onGivenUp?.(await findJob(id), new Error('The worker stopped'));
    expect((await get(officer.cookie, `/${id}`)).body).toMatchObject({ status: 'ready' });
  });

  it('says so when it was given up', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const { id } = await startExport(officer.cookie);

    await createHandler().onGivenUp?.(await findJob(id), new Error('No space'));

    expect((await get(officer.cookie, `/${id}`)).body).toMatchObject({ status: 'failed' });
    expect(refusalOf(await get(officer.cookie, `/${id}/file`))).toBe('409 export_not_ready');
  });

  it.each([
    ['was deactivated', ({ id }: TestUser) => deactivateTestUser(db, id)],
    [
      'may not export any more',
      async ({ id, organisationId }: TestUser) => {
        const role_id = await getRoleId(db, organisationId, 'reviewer');
        await db.updateTable('users').set({ role_id }).where('id', '=', id).execute();
      },
    ],
  ])('writes nothing for someone who %s in the meantime', async (_, loseAccess) => {
    const officer = await signInNewUser(db, app, 'officer');
    const { id } = await startExport(officer.cookie);
    await loseAccess(officer);

    await createHandler().run(await findJob(id), NO_SIGNAL);

    const saved = await db
      .selectFrom('exports')
      .select(['status', 'storage_key'])
      .where('id', '=', id)
      .executeTakeFirst();
    expect(saved).toEqual({ status: 'failed', storage_key: null });
  });
});

describe('who sees an export', () => {
  it('is only the person who asked for it, not even an Admin', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const colleague = await signInNewUser(db, app, 'admin', officer.organisationId);
    const stranger = await signInNewUser(db, app, 'officer');
    const { id } = await startExport(officer.cookie);
    await runExport(officer, id);

    for (const { cookie } of [colleague, stranger]) {
      expect((await get(cookie)).body).toEqual([]);
      expect(refusalOf(await get(cookie, `/${id}`))).toBe('404 not_found');
      expect(refusalOf(await get(cookie, `/${id}/file`))).toBe('404 not_found');
    }
  });

  it('nobody does any more once it has expired', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const { id } = await startExport(officer.cookie);
    await runExport(officer, id);
    const later = await startExport(officer.cookie);
    expect((await get(officer.cookie)).body).toMatchObject([{ id: later.id }, { id }]);

    time.advance(7 * DAY_MS);

    // Their session has ended long before that.
    const cookie = await signIn(app, officer.email);
    expect((await get(cookie)).body).toMatchObject([{ id: later.id }]);
    expect(refusalOf(await get(cookie, `/${id}/file`))).toBe('404 not_found');
  });

  it('is nobody without the permission', async () => {
    const { cookie } = await signInNewUser(db, app, 'reviewer');
    const attempt = request(app).post('/api/exports').set('Cookie', cookie).send({});
    expect(refusalOf(await attempt)).toBe('403 not_allowed');
    expect(refusalOf(await get(cookie))).toBe('403 not_allowed');
  });
});

it('refuses filters that make no sense', async () => {
  const { cookie } = await signInNewUser(db, app, 'officer');
  const response = await request(app)
    .post('/api/exports')
    .set('Cookie', cookie)
    .send({ state: 'lost' });
  expect(fieldsOf(response)).toHaveProperty('state');
});
