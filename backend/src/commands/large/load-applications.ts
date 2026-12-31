/**
 * Adds 200,000 applications to one organisation, for trying out how the app behaves with that many.
 *
 * MySQL makes the rows itself, which takes minutes instead of the hours that the services would
 * need. Their "random" values come from the number of the application, so every run gives the same.
 */
import { createHash } from 'node:crypto';
import { DEFAULT_REVIEW_PLAN, DEFAULT_RULE_NAME, type Role } from '@heron/shared';
import { sql, type RawBuilder } from 'kysely';
import { DateTime } from 'luxon';
import { insertBankAccounts } from '../../features/applicants/bank-accounts.repository.js';
import { insertRound, listRounds } from '../../features/rounds/rounds.repository.js';
import type { Database, Transaction } from '../../infrastructure/database.js';
import type { Encryption } from '../../infrastructure/encryption.js';
import type { FileStorage } from '../../infrastructure/file-storage.js';
import { toInstant } from '../../infrastructure/local-time.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { createApplicationPdf } from '../demo/application-pdf.js';
import { LARGE_APPLICANTS, LARGE_PROJECTS } from './names.js';

export interface LoadDependencies {
  /** With a single connection, because the temporary tables only exist on that one. */
  db: Database;
  storage: FileStorage;
  encryption: Encryption;
  /** Called after each batch with how many of the applications are there. */
  onProgress: (loaded: number) => void;
}

/** The organisation that gets the applications. */
export interface LoadTarget {
  organisationId: number;
  timezone: string;
  currency: string;
  people: readonly { id: number; role: Role }[];
}

/** How much is loaded. Tests load less. */
export interface LoadSize {
  applications: number;
  /** Rows of one transaction. A run that was interrupted goes on with the first missing batch. */
  batch: number;
}

export const FULL_SIZE: LoadSize = { applications: 200_000, batch: 10_000 };

const ROUNDS = 10;
const DAYS_PER_ROUND = 72;
/** The last application came in this long ago, so that everything after it is in the past, too. */
const LAST_RECEIVED_DAYS_AGO = 45;
/** Far more than the awards of one round add up to. The table refuses to go over it. */
const ROUND_BUDGET_MINOR = 12_000_000_000;

/** Applications share these files. Storing 200,000 of them would only take time and space. */
const SHARED_PDFS = 5;

/** Loads what isn't there yet. Emails, webhooks and jobs are not part of it. */
export async function loadApplications(
  { db, storage, encryption, onProgress }: LoadDependencies,
  target: LoadTarget,
  { applications, batch }: LoadSize = FULL_SIZE,
): Promise<void> {
  await addRounds(db, target);
  await addApplicants(db, encryption, target);
  await fillLookups(db, storage, target);
  await createBatchTable(db, batch);

  for (let last = batch; last <= applications; last += batch) {
    if (!(await isLoaded(db, target.organisationId, last))) {
      await withTransaction(db, async (tx) => {
        await prepareBatch(tx, target, { first: last - batch + 1, last, applications });
        await insertBatch(tx, target.organisationId);
      });
    }
    onProgress(last);
  }
  // The new rows change which index is best for a query, and MySQL has to hear of that.
  await sql`ANALYZE TABLE applications, application_documents, reviews, payments, audit_events,
    applicants, funding_rounds`.execute(db);
}

function roundName(index: number): string {
  return `Small Grants, round ${index + 1}`;
}

/** Ten rounds, one after the other, that have all closed. */
async function addRounds(db: Database, target: LoadTarget): Promise<void> {
  const { organisationId, timezone, currency } = target;
  const existing = new Set((await listRounds(db, organisationId)).map(({ name }) => name));
  for (let index = 0; index < ROUNDS; index += 1) {
    const name = roundName(index);
    if (existing.has(name)) continue;
    const closesOn = firstDay(timezone)
      .plus({ days: (index + 1) * DAYS_PER_ROUND })
      .toFormat('yyyy-MM-dd');
    const closesTime = '17:00';
    await insertRound(db, organisationId, {
      name,
      currency,
      budgetMinor: ROUND_BUDGET_MINOR,
      closesOn,
      closesTime,
      closesAt: toInstant(closesOn, closesTime, timezone),
    });
  }
}

/** The day on which the first application comes in, if none has been loaded yet. */
function firstDay(timezone: string): DateTime {
  const days = LAST_RECEIVED_DAYS_AGO + ROUNDS * DAYS_PER_ROUND;
  return DateTime.now().setZone(timezone).startOf('day').minus({ days });
}

/** The applicants, each with a bank account, because many of the applications have been paid. */
async function addApplicants(
  db: Database,
  encryption: Encryption,
  { organisationId, people }: LoadTarget,
): Promise<void> {
  const savedBy = idsOf(people, 'officer')[0];
  if (savedBy === undefined) throw new Error('The large data needs an Officer');
  await withTransaction(db, async (tx) => {
    const existing = await findApplicantIds(tx, organisationId);
    const missing = LARGE_APPLICANTS.filter(({ name }) => !existing.has(name));
    if (missing.length === 0) return;

    await tx
      .insertInto('applicants')
      .values(missing.map(({ name, type }) => ({ org_id: organisationId, name, type })))
      .execute();
    const ids = await findApplicantIds(tx, organisationId);
    const accounts = LARGE_APPLICANTS.flatMap(({ name }, index) => {
      const applicantId = ids.get(name);
      if (applicantId === undefined || existing.has(name)) return [];
      return [{ applicantId, iban: createIban(index), version: 1, savedBy }];
    });
    await insertBankAccounts(tx, encryption, organisationId, accounts);
  });
}

async function findApplicantIds(
  db: Database,
  organisationId: number,
): Promise<Map<string, number>> {
  const rows = await db
    .selectFrom('applicants')
    .select(['id', 'name'])
    .where('org_id', '=', organisationId)
    .execute();
  return new Map(rows.map(({ id, name }) => [name, id]));
}

/** A British IBAN with correct check digits, of a bank that doesn't exist. */
function createIban(index: number): string {
  const account = `HRON${String(index).padStart(14, '0')}`;
  // Letters count from A = 10, and "GB00" goes to the end (ISO 7064).
  const digits = [...`${account}GB00`].map((character) => parseInt(character, 36)).join('');
  const check = 98n - (BigInt(digits) % 97n);
  return `GB${String(check).padStart(2, '0')}${account}`;
}

/** Temporary tables with what the applications are made from, numbered from 0. */
async function fillLookups(
  db: Database,
  storage: FileStorage,
  { organisationId, timezone }: LoadTarget,
): Promise<void> {
  await sql`
    CREATE TEMPORARY TABLE load_projects (
      number INT PRIMARY KEY, title VARCHAR(300) NOT NULL, programme VARCHAR(20) NOT NULL
    )`.execute(db);
  await sql`INSERT INTO load_projects VALUES ${sql.join(
    LARGE_PROJECTS.map(({ title, programme }, number) => sql`(${number}, ${title}, ${programme})`),
  )}`.execute(db);

  await sql`
    CREATE TEMPORARY TABLE load_applicants (PRIMARY KEY (number)) AS
    SELECT ROW_NUMBER() OVER (ORDER BY applicants.id) - 1 AS number, applicants.id, applicants.name,
      account.id AS bank_account_id
    FROM applicants
    JOIN applicant_bank_accounts AS account
      ON account.org_id = applicants.org_id AND account.applicant_id = applicants.id
    WHERE applicants.org_id = ${organisationId}
      AND applicants.name IN (${sql.join(LARGE_APPLICANTS.map(({ name }) => name))})`.execute(db);

  await sql`
    CREATE TEMPORARY TABLE load_rounds (
      number INT PRIMARY KEY, id BIGINT UNSIGNED NOT NULL, starts_at DATETIME(3) NOT NULL
    )`.execute(db);
  const rounds = new Map(
    (await listRounds(db, organisationId)).map((round) => [round.name, round]),
  );
  for (let index = 0; index < ROUNDS; index += 1) {
    const round = rounds.get(roundName(index));
    if (!round) throw new Error(`There is no "${roundName(index)}"`);
    // Counted back from its closing day and not from today: an earlier run may have made the round.
    const startsAt = DateTime.fromISO(round.closesOn, { zone: timezone })
      .minus({ days: DAYS_PER_ROUND })
      .toJSDate();
    await sql`INSERT INTO load_rounds VALUES (${index}, ${round.id}, ${startsAt})`.execute(db);
  }

  await sql`
    CREATE TEMPORARY TABLE load_documents (
      number INT PRIMARY KEY, storage_key VARCHAR(255) NOT NULL, size_bytes INT NOT NULL,
      sha256 BINARY(32) NOT NULL
    )`.execute(db);
  for (let number = 0; number < SHARED_PDFS; number += 1) {
    const content = await createSharedPdf(number);
    const storageKey = `applications/${organisationId}/shared-${number + 1}.pdf`;
    await storage.save(storageKey, content, 'application/pdf');
    const sha256 = createHash('sha256').update(content).digest();
    await sql`INSERT INTO load_documents
      VALUES (${number}, ${storageKey}, ${content.length}, ${sha256})`.execute(db);
  }
}

function createSharedPdf(number: number): Promise<Buffer> {
  return createApplicationPdf('form', {
    applicant: `Sample applicant ${number + 1}`,
    title: 'Sample project',
    amountMinor: 1_000_000,
    currency: 'GBP',
    startsOn: '2027-01-01',
    months: 12,
    email: 'sample@heron.example',
    summary: 'Many applications of the large data share this file, so their values differ from it.',
  });
}

function idsOf(people: LoadTarget['people'], role: Role): number[] {
  return people.filter((person) => person.role === role).map(({ id }) => id);
}

/** Whether the batch that ends with this application has been loaded, by an earlier run. */
async function isLoaded(db: Database, organisationId: number, last: number): Promise<boolean> {
  const row = await db
    .selectFrom('applications')
    .select('id')
    .where('org_id', '=', organisationId)
    .where('external_reference', '=', `LOAD-${last}`)
    .executeTakeFirst();
  return row !== undefined;
}

/** One row for each application of a batch, with everything that the real tables need. */
async function createBatchTable(db: Database, batch: number): Promise<void> {
  // MySQL stops counting at 1,000 by itself.
  await sql`SET SESSION cte_max_recursion_depth = ${batch}`.execute(db);
  await sql`
    CREATE TEMPORARY TABLE load_batch (
      number INT PRIMARY KEY,
      application_id BIGINT UNSIGNED NULL,
      reference VARCHAR(100) COLLATE utf8mb4_0900_bin NOT NULL,
      round_id BIGINT UNSIGNED NOT NULL,
      applicant INT NOT NULL,
      project INT NOT NULL,
      document INT NOT NULL,
      officer_id BIGINT UNSIGNED NOT NULL,
      admin_id BIGINT UNSIGNED NOT NULL,
      first_reviewer_id BIGINT UNSIGNED NOT NULL,
      second_reviewer_id BIGINT UNSIGNED NOT NULL,
      state VARCHAR(20) NOT NULL,
      -- Declined applications can have been declined before any review.
      is_reviewed BOOLEAN NOT NULL,
      -- For one that is in review: how many of its two places are taken.
      places INT NOT NULL,
      amount_minor BIGINT NOT NULL,
      awarded_minor BIGINT NOT NULL,
      months INT NOT NULL,
      -- The scores of the two reviews: impact, feasibility and value for money.
      i1 INT NOT NULL, f1 INT NOT NULL, v1 INT NOT NULL,
      i2 INT NOT NULL, f2 INT NOT NULL, v2 INT NOT NULL,
      final_score DECIMAL(4, 2) NOT NULL,
      received_at DATETIME(3) NOT NULL,
      picked_up_at DATETIME(3) NOT NULL,
      sent_at DATETIME(3) NOT NULL,
      scored_at DATETIME(3) NOT NULL,
      decided_at DATETIME(3) NOT NULL,
      paid_at DATETIME(3) NOT NULL,
      UNIQUE KEY (reference)
    )`.execute(db);
}

interface BatchRange {
  first: number;
  last: number;
  /** Of the whole load, which is spread evenly over the rounds. */
  applications: number;
}

/** Decides what happened to each application of a batch. */
async function prepareBatch(
  tx: Transaction,
  { people }: LoadTarget,
  { first, last, applications }: BatchRange,
): Promise<void> {
  const officers = idsOf(people, 'officer');
  const reviewers = idsOf(people, 'reviewer');
  const admins = idsOf(people, 'admin');
  const perRound = applications / ROUNDS;
  // A number that looks random, but is always the same for the same application and purpose.
  const pick = (purpose: string) => sql`CRC32(CONCAT(number, ${purpose}))`;
  // One id of a list, by its place. A temporary table can't be joined more than once in a query.
  const personAt = (ids: number[], place: RawBuilder<unknown>) =>
    sql`ELT(1 + ${place}, ${sql.join(ids)})`;

  await sql`DELETE FROM load_batch`.execute(tx);
  await sql`
    INSERT INTO load_batch
    WITH RECURSIVE numbers AS (
      SELECT ${first} AS number UNION ALL SELECT number + 1 FROM numbers WHERE number < ${last}
    ),
    chosen AS (
      SELECT number,
        (number - 1) DIV ${perRound} AS round_number,
        (number - 1) % ${perRound} AS place_in_round,
        ${pick('state')} % 20 AS fate,
        ${pick('early')} % 2 = 0 AS is_early,
        ${pick('places')} % 3 AS places,
        ${pick('applicant')} % ${LARGE_APPLICANTS.length} AS applicant,
        ${pick('project')} % ${LARGE_PROJECTS.length} AS project,
        ${pick('officer')} % ${officers.length} AS officer,
        ${pick('admin')} % ${admins.length} AS admin,
        ${pick('reviewer')} % ${reviewers.length} AS reviewer,
        -- Added to the first reviewer, so that the second one is always someone else.
        1 + ${pick('other')} % ${reviewers.length - 1} AS distance,
        -- From 500.00 to 20,000.00, in steps of 50.00.
        (10 + ${pick('amount')} % 391) * 5000 AS amount_minor,
        60 + ${pick('award')} % 41 AS award_percent,
        3 + ${pick('months')} % 22 AS months,
        2 + ${pick('i1')} % 9 AS i1, 2 + ${pick('f1')} % 9 AS f1, 2 + ${pick('v1')} % 9 AS v1,
        2 + ${pick('i2')} % 9 AS i2, 2 + ${pick('f2')} % 9 AS f2, 2 + ${pick('v2')} % 9 AS v2,
        8 + ${pick('decided')} % 25 AS decision_days,
        5 + ${pick('paid')} % 5 AS payment_days
      FROM numbers
    ),
    told AS (
      SELECT chosen.*, round.id AS round_id,
        round.starts_at + INTERVAL (place_in_round * ${DAYS_PER_ROUND * 86_400} DIV ${perRound}) SECOND
          AS received_at,
        CASE
          -- Only the last two rounds still have work to do. All others are decided.
          WHEN round_number < ${ROUNDS - 2} THEN
            CASE WHEN fate < 8 THEN 'declined' WHEN fate < 11 THEN 'awarded' ELSE 'disbursed' END
          WHEN fate < 2 THEN 'submitted'
          WHEN fate < 4 THEN 'eligibility'
          WHEN fate < 7 THEN 'in_review'
          WHEN fate < 9 THEN 'scored'
          WHEN fate < 13 THEN 'awarded'
          WHEN fate < 17 THEN 'declined'
          ELSE 'disbursed'
        END AS state
      FROM chosen JOIN load_rounds AS round ON round.number = chosen.round_number
    )
    SELECT told.number, NULL, CONCAT('LOAD-', told.number), round_id, applicant, project,
      told.number % ${SHARED_PDFS}, ${personAt(officers, sql`officer`)},
      ${personAt(admins, sql`admin`)}, ${personAt(reviewers, sql`reviewer`)},
      ${personAt(reviewers, sql`(reviewer + distance) % ${reviewers.length}`)}, state,
      state IN ('scored', 'awarded', 'disbursed') OR (state = 'declined' AND NOT is_early),
      places, amount_minor, amount_minor * award_percent DIV 10000 * 100, months,
      i1, f1, v1, i2, f2, v2,
      (5 * (i1 + i2) + 3 * (f1 + f2) + 2 * (v1 + v2)) / 20,
      received_at,
      received_at + INTERVAL 1 DAY,
      received_at + INTERVAL 26 HOUR,
      received_at + INTERVAL 5 DAY,
      received_at + INTERVAL decision_days DAY,
      received_at + INTERVAL decision_days + payment_days DAY
    FROM told`.execute(tx);
}

const DECLINE_REASON = 'Not a priority for this round';

/** Copies a batch into the real tables. */
async function insertBatch(tx: Transaction, organisationId: number): Promise<void> {
  const { reviews, group, priority } = DEFAULT_REVIEW_PLAN;
  const isSent = sql`(is_reviewed OR state = 'in_review')`;
  const isAwarded = sql`state IN ('awarded', 'disbursed')`;
  const isDecided = sql`state IN ('awarded', 'declined', 'disbursed')`;

  await sql`
    INSERT INTO applications (org_id, round_id, applicant_id, external_reference, state,
      processing_status, received_at, applicant_name, project_title, amount_requested_minor,
      project_start_date, duration_months, contact_email, programme, assigned_officer_id,
      sent_to_review_at, sent_to_review_by, required_reviews, review_group, priority, active_reviews,
      final_score, awarded_minor, decline_reason, decided_at, updated_at)
    SELECT ${organisationId}, round_id, applicant.id, reference, state, 'done', received_at,
      applicant.name, project.title, amount_minor, DATE(received_at + INTERVAL 120 DAY), months,
      CONCAT('applicant', applicant.id, '@large-data.example'), project.programme,
      IF(state = 'submitted', NULL, officer_id),
      IF(${isSent}, sent_at, NULL), IF(${isSent}, officer_id, NULL), IF(${isSent}, ${reviews}, NULL),
      IF(${isSent}, ${group}, NULL), IF(${isSent}, ${priority}, NULL),
      CASE WHEN is_reviewed THEN 2 WHEN state = 'in_review' THEN places ELSE 0 END,
      IF(is_reviewed, final_score, NULL), IF(${isAwarded}, awarded_minor, NULL),
      IF(state = 'declined', ${DECLINE_REASON}, NULL), IF(${isDecided}, decided_at, NULL),
      CASE state
        WHEN 'submitted' THEN received_at
        WHEN 'eligibility' THEN picked_up_at
        WHEN 'in_review' THEN sent_at + INTERVAL places DAY
        WHEN 'scored' THEN scored_at
        WHEN 'disbursed' THEN paid_at
        ELSE decided_at
      END
    FROM load_batch
    JOIN load_applicants AS applicant ON applicant.number = load_batch.applicant
    JOIN load_projects AS project ON project.number = load_batch.project
    ORDER BY load_batch.number`.execute(tx);
  await sql`
    UPDATE load_batch JOIN applications
      ON applications.org_id = ${organisationId} AND applications.external_reference = reference
    SET application_id = applications.id`.execute(tx);

  await sql`
    INSERT INTO application_documents (org_id, application_id, storage_key, original_filename,
      size_bytes, sha256, processed_at)
    SELECT ${organisationId}, application_id, document.storage_key, CONCAT(reference, '.pdf'),
      document.size_bytes, document.sha256, received_at
    FROM load_batch JOIN load_documents AS document ON document.number = load_batch.document
  `.execute(tx);

  // Both reviews of what has been scored. Of those in review, the last place taken is pending.
  await sql`
    INSERT INTO reviews (org_id, application_id, reviewer_id, status, impact, feasibility,
      value_for_money, created_at, submitted_at)
    SELECT ${organisationId}, application_id, first_reviewer_id,
      IF(is_reviewed OR places = 2, 'submitted', 'pending'),
      IF(is_reviewed OR places = 2, i1, NULL), IF(is_reviewed OR places = 2, f1, NULL),
      IF(is_reviewed OR places = 2, v1, NULL), sent_at + INTERVAL 1 DAY,
      IF(is_reviewed OR places = 2, sent_at + INTERVAL 2 DAY, NULL)
    FROM load_batch WHERE is_reviewed OR (state = 'in_review' AND places >= 1)`.execute(tx);
  await sql`
    INSERT INTO reviews (org_id, application_id, reviewer_id, status, impact, feasibility,
      value_for_money, created_at, submitted_at)
    SELECT ${organisationId}, application_id, second_reviewer_id,
      IF(is_reviewed, 'submitted', 'pending'), IF(is_reviewed, i2, NULL), IF(is_reviewed, f2, NULL),
      IF(is_reviewed, v2, NULL), sent_at + INTERVAL 2 DAY, IF(is_reviewed, scored_at, NULL)
    FROM load_batch WHERE is_reviewed OR (state = 'in_review' AND places = 2)`.execute(tx);

  await sql`
    INSERT INTO payments (org_id, application_id, reference, bank_account_id, recorded_by_user_id,
      paid_at)
    SELECT ${organisationId}, application_id, CONCAT('PAY-', load_batch.number),
      applicant.bank_account_id, admin_id, paid_at
    FROM load_batch JOIN load_applicants AS applicant ON applicant.number = load_batch.applicant
    WHERE state = 'disbursed'`.execute(tx);

  await insertHistory(tx, organisationId);

  await sql`
    UPDATE funding_rounds JOIN (
      SELECT round_id, SUM(awarded_minor) AS total FROM load_batch WHERE ${isAwarded} GROUP BY round_id
    ) AS awards ON awards.round_id = funding_rounds.id
    SET funding_rounds.awarded_minor = funding_rounds.awarded_minor + awards.total
    WHERE funding_rounds.org_id = ${organisationId}`.execute(tx);
}

/** How each application moved from state to state, as the services would have written it. */
async function insertHistory(tx: Transaction, organisationId: number): Promise<void> {
  const { reviews, group, priority } = DEFAULT_REVIEW_PLAN;
  const change = (from: unknown, to: unknown) => sql`JSON_OBJECT('from', ${from}, 'to', ${to})`;
  const added = (column: string) => change(null, sql.ref(column));

  const events = [
    {
      action: 'application.uploaded',
      actor: sql`officer_id`,
      at: sql`received_at`,
      changes: sql`JSON_OBJECT('roundId', ${added('round_id')},
        'filename', ${change(null, sql`CONCAT(reference, '.pdf')`)})`,
      where: sql`TRUE`,
    },
    {
      at: sql`picked_up_at`,
      actor: sql`officer_id`,
      changes: sql`JSON_OBJECT('state', ${change('submitted', 'eligibility')},
        'assignedOfficerId', ${added('officer_id')})`,
      where: sql`state <> 'submitted'`,
    },
    {
      at: sql`sent_at`,
      actor: sql`officer_id`,
      changes: sql`JSON_OBJECT('state', ${change('eligibility', 'in_review')},
        'rule', ${change(null, DEFAULT_RULE_NAME)}, 'requiredReviews', ${change(null, reviews)},
        'reviewGroup', ${change(null, group)}, 'priority', ${change(null, priority)})`,
      where: sql`is_reviewed OR state = 'in_review'`,
    },
    {
      at: sql`scored_at`,
      actor: null,
      changes: sql`JSON_OBJECT('state', ${change('in_review', 'scored')},
        'finalScore', ${change(null, sql`CAST(final_score AS CHAR)`)})`,
      where: sql`is_reviewed`,
    },
    {
      at: sql`decided_at`,
      actor: sql`admin_id`,
      changes: sql`JSON_OBJECT('state', ${change('scored', 'awarded')},
        'awardedMinor', ${added('awarded_minor')})`,
      where: sql`state IN ('awarded', 'disbursed')`,
    },
    {
      at: sql`decided_at`,
      actor: sql`admin_id`,
      changes: sql`JSON_OBJECT(
        'state', ${change(sql`IF(is_reviewed, 'scored', 'eligibility')`, 'declined')},
        'declineReason', ${change(null, DECLINE_REASON)})`,
      where: sql`state = 'declined'`,
    },
    {
      at: sql`paid_at`,
      actor: sql`admin_id`,
      changes: sql`JSON_OBJECT('state', ${change('awarded', 'disbursed')},
        'paymentReference', ${change(null, sql`CONCAT('PAY-', number)`)})`,
      where: sql`state = 'disbursed'`,
    },
  ];
  for (const { action = 'application.status_changed', at, actor, changes, where } of events) {
    await sql`
      INSERT INTO audit_events (org_id, actor_type, actor_user_id, action, entity_type, entity_id,
        application_id, changes, created_at)
      SELECT ${organisationId}, ${actor ? 'user' : 'system'}, ${actor}, ${action}, 'application',
        application_id, application_id, ${changes}, ${at}
      FROM load_batch WHERE ${where} ORDER BY number`.execute(tx);
  }
}
