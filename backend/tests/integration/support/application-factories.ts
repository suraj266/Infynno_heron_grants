import { randomUUID } from 'node:crypto';
import type { ApplicationState } from '@heron/shared';
import type { Insertable } from 'kysely';
import { insertedId, type Database } from '../../../src/infrastructure/database.js';
import type { Tables } from '../../../src/infrastructure/database-tables.js';
import { createTestUser } from './factories.js';
import { createTestRound } from './round-factories.js';

/** Some columns of a new row. */
type NewRow<Table extends keyof Tables> = Omit<Partial<Insertable<Tables[Table]>>, 'org_id'>;

/** The smallest file that counts as a PDF here. Nothing in these tests reads what is in it. */
export const SAMPLE_PDF = Buffer.from('%PDF-1.7\n%%EOF\n');

const AMOUNT_REQUESTED_MINOR = 500_000;
const DECIDED_AT = new Date('2026-12-15T10:00:00.000Z');

export interface TestApplication {
  id: number;
  organisationId: number;
  roundId: number;
  state: ApplicationState;
  /** Who is responsible for it. Null while it is Submitted, unless the test chose someone. */
  officerId: number | null;
}

/** Adds an applicant without a bank account. */
export async function insertTestApplicant(
  db: Database,
  organisationId: number,
  values: NewRow<'applicants'> = {},
): Promise<number> {
  const result = await db
    .insertInto('applicants')
    .values({ name: 'Test charity', type: 'charity', ...values, org_id: organisationId })
    .executeTakeFirstOrThrow();
  return insertedId(result);
}

/**
 * Adds an application in any state, as if it had gone through all the steps before. What that
 * state needs is made up, including a round, an Officer and an applicant. Every value can be
 * chosen instead, by the name of its column.
 *
 * Only the rows are created. Reviews, history and the file itself are up to the test.
 */
export async function createTestApplication(
  db: Database,
  organisationId: number,
  state: ApplicationState = 'submitted',
  {
    document,
    ...chosen
  }: Omit<NewRow<'applications'>, 'state'> & { document?: NewRow<'application_documents'> } = {},
): Promise<TestApplication> {
  const roundId = chosen.round_id ?? (await createTestRound(db, organisationId)).id;
  const values = {
    ...VALUES_FROM_PDF,
    ...(await columnsOfState(db, organisationId, state, chosen)),
    ...chosen,
  };
  const result = await db
    .insertInto('applications')
    .values({ ...values, org_id: organisationId, round_id: roundId, state })
    .executeTakeFirstOrThrow();
  const id = insertedId(result);
  await db
    .insertInto('application_documents')
    .values({
      storage_key: `applications/${organisationId}/${randomUUID()}.pdf`,
      original_filename: 'application.pdf',
      size_bytes: SAMPLE_PDF.length,
      sha256: Buffer.alloc(32),
      ...document,
      org_id: organisationId,
      application_id: id,
    })
    .execute();
  await addToAwarded(db, roundId, values.awarded_minor ?? 0);

  return { id, organisationId, roundId, state, officerId: values.assigned_officer_id ?? null };
}

const VALUES_FROM_PDF: NewRow<'applications'> = {
  processing_status: 'done',
  applicant_name: 'Test charity',
  charity_number: '1234567',
  project_title: 'A garden for everyone',
  amount_requested_minor: AMOUNT_REQUESTED_MINOR,
  project_start_date: '2027-04-01',
  duration_months: 12,
  contact_email: 'hello@charity.example',
  programme: 'community',
};

/**
 * What each state has more than the one before it. The database checks most of these, also against
 * the values that the test chose.
 */
async function columnsOfState(
  db: Database,
  organisationId: number,
  state: ApplicationState,
  chosen: NewRow<'applications'>,
): Promise<NewRow<'applications'>> {
  if (state === 'submitted') return {};

  const officerId =
    chosen.assigned_officer_id ?? (await createTestUser(db, 'officer', organisationId)).id;
  const eligibility = { assigned_officer_id: officerId };
  if (state === 'eligibility') return eligibility;
  if (state === 'declined') {
    return { ...eligibility, decline_reason: 'Outside our area', decided_at: DECIDED_AT };
  }

  const requiredReviews = chosen.required_reviews ?? 2;
  const inReview = {
    ...eligibility,
    applicant_id: chosen.applicant_id ?? (await insertTestApplicant(db, organisationId)),
    sent_to_review_at: new Date('2026-12-01T10:00:00.000Z'),
    sent_to_review_by: officerId,
    required_reviews: requiredReviews,
    review_group: 'reviewers',
    priority: 'normal',
    active_reviews: requiredReviews,
  } as const;
  if (state === 'in_review') return inReview;

  const scored = { ...inReview, final_score: '7.50' };
  if (state === 'scored') return scored;
  return {
    ...scored,
    awarded_minor: chosen.amount_requested_minor ?? AMOUNT_REQUESTED_MINOR,
    decided_at: DECIDED_AT,
  };
}

/** Keeps the total that the round remembers equal to what its applications were awarded. */
async function addToAwarded(db: Database, roundId: number, amountMinor: number): Promise<void> {
  await db
    .updateTable('funding_rounds')
    .set((eb) => ({ awarded_minor: eb('awarded_minor', '+', amountMinor) }))
    .where('id', '=', roundId)
    .execute();
}
