import type { ReviewScores, VoidReason } from '@heron/shared';
import { insertedId, type Database } from '../../../src/infrastructure/database.js';
import { createTestApplication, type TestApplication } from './application-factories.js';

/** Scores that are worth 7.5 points. */
export const SAMPLE_SCORES: ReviewScores = { impact: 8, feasibility: 7, valueForMoney: 7 };

const SUBMITTED_AT = new Date('2026-12-10T10:00:00.000Z');
const VOIDED_AT = new Date('2026-12-11T10:00:00.000Z');

/** What a review is like, besides whose it is. */
interface ReviewDetails {
  /** Makes it a submitted review. Without them, it is pending. */
  scores?: ReviewScores;
  /** Makes it one that doesn't count any more. */
  voidReason?: VoidReason;
}

/** Adds an application in review whose two places are both open, unless the test chose otherwise. */
export function createWaitingApplication(
  db: Database,
  organisationId: number,
  chosen: Parameters<typeof createTestApplication>[3] = {},
): Promise<TestApplication> {
  return createTestApplication(db, organisationId, 'in_review', { active_reviews: 0, ...chosen });
}

/**
 * Adds a review and returns its id. The number of places that are taken belongs to the
 * application: choose its `active_reviews` when creating it.
 */
export async function createTestReview(
  db: Database,
  application: Pick<TestApplication, 'id' | 'organisationId'>,
  reviewerId: number,
  { scores, voidReason }: ReviewDetails = {},
): Promise<number> {
  const result = await db
    .insertInto('reviews')
    .values({
      org_id: application.organisationId,
      application_id: application.id,
      reviewer_id: reviewerId,
      status: voidReason ? 'void' : scores ? 'submitted' : 'pending',
      impact: scores?.impact,
      feasibility: scores?.feasibility,
      value_for_money: scores?.valueForMoney,
      submitted_at: scores && SUBMITTED_AT,
      void_reason: voidReason,
      voided_at: voidReason && VOIDED_AT,
    })
    .executeTakeFirstOrThrow();
  return insertedId(result);
}

/** Adds people to the named users that an application's reviews come from. */
export async function nameTestReviewers(
  db: Database,
  application: Pick<TestApplication, 'id' | 'organisationId'>,
  userIds: readonly number[],
): Promise<void> {
  await db
    .insertInto('application_review_users')
    .values(
      userIds.map((user_id) => ({
        org_id: application.organisationId,
        application_id: application.id,
        user_id,
      })),
    )
    .execute();
}

/** Declares a conflict of interest, without anything that follows from it. */
export async function createTestConflict(
  db: Database,
  organisationId: number,
  { userId, applicantId }: { userId: number; applicantId: number },
): Promise<void> {
  await db
    .insertInto('reviewer_conflicts')
    .values({ org_id: organisationId, user_id: userId, applicant_id: applicantId })
    .execute();
}
