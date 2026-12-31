import { z } from 'zod';
import type { ReviewStatus, VoidReason } from '../enums.js';
import { idSchema, type NamedRecord } from './common.js';

/** What every review scores, in the order they are shown. Their weights are in scoring.ts. */
export const REVIEW_CRITERIA = ['impact', 'feasibility', 'valueForMoney'] as const;
export type ReviewCriterion = (typeof REVIEW_CRITERIA)[number];

export const MAX_CRITERION_SCORE = 10;

const WHICH_SCORES = `Choose a whole number from 0 to ${MAX_CRITERION_SCORE}`;
const criterionScoreSchema = z
  .number(WHICH_SCORES)
  .int(WHICH_SCORES)
  .min(0, WHICH_SCORES)
  .max(MAX_CRITERION_SCORE, WHICH_SCORES);

/** Body of `PUT /api/reviews/{id}`. Once submitted, a review can't be changed. */
export const submitReviewSchema = z.object({
  impact: criterionScoreSchema,
  feasibility: criterionScoreSchema,
  valueForMoney: criterionScoreSchema,
});
export type SubmitReviewInput = z.infer<typeof submitReviewSchema>;
export type ReviewScores = Record<ReviewCriterion, number>;

/** One review of an application, as part of its detail. */
export interface Review {
  id: number;
  reviewer: NamedRecord;
  status: ReviewStatus;
  /** Null until it is submitted, and while this person may not see it yet. */
  scores: ReviewScores | null;
  /** The weighted sum with one decimal, such as "7.1". Null together with `scores`. */
  score: string | null;
  takenAt: string;
  submittedAt: string | null;
  /** Set if it doesn't count any more. */
  voided: { at: string; reason: VoidReason } | null;
}

/** Body of `POST /api/reviews/{id}/move`: who gives the review instead. */
export const moveReviewSchema = z.object({ reviewerId: idSchema });
export type MoveReviewInput = z.infer<typeof moveReviewSchema>;

/** Body of `POST /api/applications/{id}/reviewers`: who joins its group of named users. */
export const addReviewerSchema = z.object({ userId: idSchema });
export type AddReviewerInput = z.infer<typeof addReviewerSchema>;

/** `GET /api/applications/{id}/reviewers`: whom an Admin can choose. Sorted by name. */
export interface ReviewerChoices {
  /** Can take over a pending review, or take an open place. */
  available: NamedRecord[];
  /** Could give a review if they were added to the group. Empty unless the group is named users. */
  addable: NamedRecord[];
}
