import {
  APPLICATION_STATES,
  finalScoreInHundredths,
  formatFinalScore,
  isValidIban,
} from '@heron/shared';
import { sql } from 'kysely';
import { DateTime } from 'luxon';
import { beforeAll, expect, it, vi } from 'vitest';
import { loadApplications, type LoadTarget } from '../../src/commands/large/load-applications.js';
import { LARGE_APPLICANTS } from '../../src/commands/large/names.js';
import { findCurrentBankAccount } from '../../src/features/applicants/bank-accounts.repository.js';
import type { Database } from '../../src/infrastructure/database.js';
import { createEncryption } from '../../src/infrastructure/encryption.js';
import { createMemoryStorage } from '../support/memory-storage.js';
import { createTestOrganisation, createTestUser } from './support/factories.js';
import { openDatabase, openOwnDatabase } from './support/resources.js';
import { testDatabaseConfig } from './support/settings.js';
import { TEST_CONFIG } from './support/test-app.js';

const BATCH = 500;

/** Both runs take about 15 seconds, and several times that on a busy computer. */
const LOAD_TIMEOUT_MS = 180_000;

const storage = createMemoryStorage();
const encryption = createEncryption(TEST_CONFIG.encryptionKeys);
let db: Database;
let target: LoadTarget;

/** Loads one batch, as if the command had been stopped then, and all of them a month later. */
beforeAll(async () => {
  db = await openOwnDatabase('load');
  const organisationId = await createTestOrganisation(db);
  const people: { id: number; role: 'officer' | 'reviewer' | 'admin' }[] = [];
  for (const role of ['officer', 'reviewer', 'reviewer', 'reviewer', 'admin'] as const) {
    people.push(await createTestUser(db, role, organisationId));
  }
  target = { organisationId, timezone: 'Europe/London', currency: 'GBP', people };
  await stopAfterFirstBatch();
  // Changes only the clock of the command. MySQL has its own.
  vi.setSystemTime(DateTime.now().plus({ days: 30 }).toJSDate());
  await load();
  vi.useRealTimers();
}, LOAD_TIMEOUT_MS);

async function load(onProgress: (loaded: number) => void = () => undefined): Promise<void> {
  // The command has a connection of its own, because temporary tables belong to only one.
  const own = openDatabase({ ...testDatabaseConfig('load'), poolSize: 1 });
  const size = { applications: 2 * BATCH, batch: BATCH };
  await loadApplications({ db: own, storage, encryption, onProgress }, target, size);
}

async function stopAfterFirstBatch(): Promise<void> {
  const stopped = load(() => {
    throw new Error('stopped');
  });
  await expect(stopped).rejects.toThrow('stopped');
  expect((await countRows()).applications).toBe(BATCH);
}

async function countRows() {
  const { rows } = await sql<Record<string, number>>`
    SELECT (SELECT COUNT(*) FROM applications) AS applications,
           (SELECT COUNT(*) FROM application_documents) AS documents,
           (SELECT COUNT(*) FROM applicants) AS applicants,
           (SELECT COUNT(*) FROM applicant_bank_accounts) AS accounts,
           (SELECT COUNT(*) FROM reviews) AS reviews,
           (SELECT COUNT(*) FROM payments) AS payments,
           (SELECT COUNT(*) FROM audit_events) AS events,
           (SELECT COUNT(*) FROM jobs) AS jobs,
           (SELECT SUM(awarded_minor) FROM funding_rounds) AS awarded`.execute(db);
  return rows[0] ?? {};
}

it('loads every application once, although it was interrupted', async () => {
  const rows = await countRows();
  expect(rows).toMatchObject({
    applications: 2 * BATCH,
    documents: 2 * BATCH,
    applicants: LARGE_APPLICANTS.length,
    accounts: LARGE_APPLICANTS.length,
    jobs: 0,
  });

  await load();
  expect(await countRows()).toEqual(rows);
});

it('receives every application before its round closes, also in a later run', async () => {
  const late = await db
    .selectFrom('applications')
    .innerJoin('funding_rounds', 'funding_rounds.id', 'applications.round_id')
    .select('applications.external_reference')
    .whereRef('applications.received_at', '>=', 'funding_rounds.closes_at')
    .execute();
  expect(late).toEqual([]);
});

it('has applications in every state', async () => {
  const rows = await db.selectFrom('applications').select('state').distinct().execute();
  expect(rows.map(({ state }) => state).sort()).toEqual([...APPLICATION_STATES].sort());
});

it('remembers for each round what it has awarded', async () => {
  const { rows } = await sql<{ remembered: number; awarded: string | null }>`
    SELECT round.awarded_minor AS remembered, SUM(application.awarded_minor) AS awarded
    FROM funding_rounds AS round JOIN applications AS application ON application.round_id = round.id
    GROUP BY round.id`.execute(db);
  expect(rows).toHaveLength(10);
  for (const { remembered, awarded } of rows) expect(remembered).toBe(Number(awarded));
});

it('gives each application the reviews and the score that belong to its state', async () => {
  const { rows } = await sql<{
    state: string;
    active_reviews: number;
    required_reviews: number | null;
    final_score: string | null;
    taken: number;
    scores: number[] | null;
  }>`
    SELECT application.state, application.active_reviews, application.required_reviews,
      application.final_score, COUNT(review.id) AS taken,
      IF(COUNT(review.score_tenths) = 0, NULL, JSON_ARRAYAGG(review.score_tenths)) AS scores
    FROM applications AS application LEFT JOIN reviews AS review
      ON review.application_id = application.id
    GROUP BY application.id`.execute(db);

  for (const { state, active_reviews, required_reviews, final_score, taken, scores } of rows) {
    expect(taken).toBe(active_reviews);
    if (state === 'in_review') expect(taken).toBeLessThanOrEqual(required_reviews ?? 0);
    if (['scored', 'awarded', 'disbursed'].includes(state)) expect(final_score).not.toBeNull();
    if (final_score === null) continue;
    expect(scores).toHaveLength(2);
    expect(final_score).toBe(formatFinalScore(finalScoreInHundredths(scores ?? [])));
  }
});

it('writes a history that ends in the state of each application', async () => {
  const { rows } = await sql<{ state: string; last: string; ordered: number }>`
    SELECT application.state, (
        SELECT changes->>'$.state.to' FROM audit_events
        WHERE org_id = application.org_id AND application_id = application.id
        ORDER BY created_at DESC, id DESC LIMIT 1
      ) AS last, application.updated_at < NOW(3) AS ordered
    FROM applications AS application WHERE application.state <> 'submitted'`.execute(db);
  expect(rows.length).toBeGreaterThan(0);
  for (const { state, last, ordered } of rows) {
    expect(last).toBe(state);
    expect(ordered).toBe(1);
  }
});

it('stores the PDFs, and bank accounts that can be read and are valid', async () => {
  const documents = await db
    .selectFrom('application_documents')
    .select('storage_key')
    .distinct()
    .execute();
  for (const { storage_key } of documents) expect(storage.files.has(storage_key)).toBe(true);

  const paid = await db
    .selectFrom('payments')
    .innerJoin('applications', 'applications.id', 'payments.application_id')
    .select(['applications.applicant_id', 'payments.bank_account_id'])
    .limit(20)
    .execute();
  expect(paid.length).toBeGreaterThan(0);
  for (const { applicant_id, bank_account_id } of paid) {
    const account = await findCurrentBankAccount(
      db,
      encryption,
      target.organisationId,
      applicant_id ?? 0,
    );
    expect(account?.id).toBe(bank_account_id);
    expect(isValidIban(account?.readIban() ?? '')).toBe(true);
  }
});
