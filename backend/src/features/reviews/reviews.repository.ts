import {
  formatReviewScore,
  type NamedRecord,
  type Review,
  type ReviewScores,
  type ReviewStatus,
  type VoidReason,
} from '@heron/shared';
import type { InferResult } from 'kysely';
import { insertedId, type Database, type Transaction } from '../../infrastructure/database.js';

/** A pending review holds a place and a submitted one counts. A void one does neither. */
export const COUNTING_STATUSES: readonly ReviewStatus[] = ['pending', 'submitted'];

/** Every review of an application, the oldest first, including those that are void. */
export async function listReviews(
  db: Database,
  organisationId: number,
  applicationId: number,
): Promise<Review[]> {
  const rows = await selectReviews(db, organisationId)
    .where('reviews.application_id', '=', applicationId)
    .orderBy('reviews.id')
    .execute();
  return rows.map(toReview);
}

/**
 * Whose review it is, and of which application. Neither ever changes, so both can be read before
 * anything is locked. Undefined if it doesn't exist in this organisation.
 */
export function findReview(
  db: Database,
  organisationId: number,
  reviewId: number,
): Promise<{ reviewerId: number; applicationId: number } | undefined> {
  return db
    .selectFrom('reviews')
    .select(['reviewer_id as reviewerId', 'application_id as applicationId'])
    .where('org_id', '=', organisationId)
    .where('id', '=', reviewId)
    .executeTakeFirst();
}

/**
 * Whether a review still waits for its scores. The caller holds the lock on the application, which
 * everyone who changes a review takes first.
 */
export async function getReviewStatus(
  tx: Transaction,
  organisationId: number,
  reviewId: number,
): Promise<ReviewStatus> {
  const { status } = await tx
    .selectFrom('reviews')
    .select('status')
    .where('org_id', '=', organisationId)
    .where('id', '=', reviewId)
    .executeTakeFirstOrThrow();
  return status;
}

/** Whether exactly these scores have been given for a review, and it counts. */
export async function hasScores(
  tx: Transaction,
  organisationId: number,
  reviewId: number,
  { impact, feasibility, valueForMoney }: ReviewScores,
): Promise<boolean> {
  const row = await tx
    .selectFrom('reviews')
    .select('id')
    .where('org_id', '=', organisationId)
    .where('id', '=', reviewId)
    .where('status', '=', 'submitted')
    .where('impact', '=', impact)
    .where('feasibility', '=', feasibility)
    .where('value_for_money', '=', valueForMoney)
    .executeTakeFirst();
  return row !== undefined;
}

/** Some of the reviews that one person has given or still has to give. */
export interface ReviewSelection {
  reviewerId: number;
  statuses: readonly ReviewStatus[];
  /** Only those of applications from this applicant. */
  applicantId?: number;
}

/** The applications that these reviews belong to, in the order of their ids. */
export async function listReviewedApplicationIds(
  db: Database,
  organisationId: number,
  { reviewerId, statuses, applicantId }: ReviewSelection,
): Promise<number[]> {
  let query = db
    .selectFrom('reviews')
    .innerJoin('applications', (join) =>
      join
        .onRef('applications.org_id', '=', 'reviews.org_id')
        .onRef('applications.id', '=', 'reviews.application_id'),
    )
    .select('applications.id')
    .distinct()
    .where('reviews.org_id', '=', organisationId)
    .where('reviews.reviewer_id', '=', reviewerId)
    .where('reviews.status', 'in', statuses);
  if (applicantId !== undefined) {
    query = query.where('applications.applicant_id', '=', applicantId);
  }
  const rows = await query.orderBy('applications.id').execute();
  return rows.map(({ id }) => id);
}

/** The people that this application's reviews can come from, if its group is named users. */
export function listNamedReviewers(
  db: Database,
  organisationId: number,
  applicationId: number,
): Promise<NamedRecord[]> {
  return db
    .selectFrom('application_review_users as named')
    .innerJoin('users', (join) =>
      join.onRef('users.org_id', '=', 'named.org_id').onRef('users.id', '=', 'named.user_id'),
    )
    .select(['users.id', 'users.name'])
    .where('named.org_id', '=', organisationId)
    .where('named.application_id', '=', applicationId)
    .orderBy('users.name')
    .orderBy('users.id')
    .execute();
}

/** Adds people to those that this application's reviews can come from. */
export async function insertNamedReviewers(
  tx: Transaction,
  organisationId: number,
  applicationId: number,
  userIds: readonly number[],
): Promise<void> {
  await tx
    .insertInto('application_review_users')
    .values(
      userIds.map((userId) => ({
        org_id: organisationId,
        application_id: applicationId,
        user_id: userId,
      })),
    )
    .execute();
}

/**
 * Gives someone a place, and returns the id of their review. The caller holds the lock on the
 * application. A unique key makes sure that nobody has two reviews that count.
 */
export async function insertReview(
  tx: Transaction,
  organisationId: number,
  { applicationId, reviewerId }: { applicationId: number; reviewerId: number },
): Promise<number> {
  const result = await tx
    .insertInto('reviews')
    .values({ org_id: organisationId, application_id: applicationId, reviewer_id: reviewerId })
    .executeTakeFirstOrThrow();
  return insertedId(result);
}

/** Saves the scores of a pending review, which then counts for good. */
export async function saveScores(
  tx: Transaction,
  organisationId: number,
  reviewId: number,
  scores: ReviewScores,
  submittedAt: Date,
): Promise<void> {
  await tx
    .updateTable('reviews')
    .set({
      status: 'submitted',
      impact: scores.impact,
      feasibility: scores.feasibility,
      value_for_money: scores.valueForMoney,
      submitted_at: submittedAt,
    })
    .where('org_id', '=', organisationId)
    .where('id', '=', reviewId)
    .execute();
}

/** Marks a review as one that doesn't count any more. Its scores stay, for the history. */
export async function markVoid(
  tx: Transaction,
  organisationId: number,
  reviewId: number,
  reason: VoidReason,
  voidedAt: Date,
): Promise<void> {
  await tx
    .updateTable('reviews')
    .set({ status: 'void', void_reason: reason, voided_at: voidedAt })
    .where('org_id', '=', organisationId)
    .where('id', '=', reviewId)
    .execute();
}

function selectReviews(db: Database, organisationId: number) {
  return db
    .selectFrom('reviews')
    .innerJoin('users as reviewer', (join) =>
      join
        .onRef('reviewer.org_id', '=', 'reviews.org_id')
        .onRef('reviewer.id', '=', 'reviews.reviewer_id'),
    )
    .select([
      'reviews.id',
      'reviews.status',
      'reviews.impact',
      'reviews.feasibility',
      'reviews.value_for_money',
      'reviews.score_tenths',
      'reviews.void_reason',
      'reviews.created_at',
      'reviews.submitted_at',
      'reviews.voided_at',
      'reviewer.id as reviewer_id',
      'reviewer.name as reviewer_name',
    ])
    .where('reviews.org_id', '=', organisationId);
}

type ReviewRow = InferResult<ReturnType<typeof selectReviews>>[number];

function toReview(row: ReviewRow): Review {
  return {
    id: row.id,
    reviewer: { id: row.reviewer_id, name: row.reviewer_name },
    status: row.status,
    scores: toScores(row),
    score: row.score_tenths === null ? null : formatReviewScore(row.score_tenths),
    takenAt: row.created_at.toISOString(),
    submittedAt: row.submitted_at?.toISOString() ?? null,
    voided:
      row.voided_at && row.void_reason
        ? { at: row.voided_at.toISOString(), reason: row.void_reason }
        : null,
  };
}

/** Null until the review is submitted, which is when all three are filled in at once. */
function toScores({ impact, feasibility, value_for_money }: ReviewRow): ReviewScores | null {
  if (impact === null || feasibility === null || value_for_money === null) return null;
  return { impact, feasibility, valueForMoney: value_for_money };
}
