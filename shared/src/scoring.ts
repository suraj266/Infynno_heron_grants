/**
 * Working out scores, only with whole numbers. Decimals such as 7.1 can't be stored exactly by a
 * computer, and adding them up could round a final score the wrong way.
 */
import type { ReviewScores } from './schemas/reviews.js';

/** The brief's weights (50%, 30%, 20%) in tenths, so a score stays a whole number. */
export const CRITERION_WEIGHTS = {
  impact: 5,
  feasibility: 3,
  valueForMoney: 2,
} as const satisfies ReviewScores;

/** One review's score in tenths of a point, from 0 to 100. The database works out the same. */
export function reviewScoreInTenths(review: ReviewScores): number {
  return (
    CRITERION_WEIGHTS.impact * review.impact +
    CRITERION_WEIGHTS.feasibility * review.feasibility +
    CRITERION_WEIGHTS.valueForMoney * review.valueForMoney
  );
}

/**
 * An application's final score in hundredths: the average of its reviews, rounded half up.
 *
 * Reviews are in tenths, so the exact average is `10 * total / count` hundredths. Adding a half
 * and rounding down gives the formula below without ever leaving whole numbers.
 */
export function finalScoreInHundredths(reviewScores: readonly number[]): number {
  if (reviewScores.length === 0) throw new Error('A final score needs at least one review');
  const total = reviewScores.reduce((sum, score) => sum + score, 0);
  const count = reviewScores.length;
  return Math.floor((20 * total + count) / (2 * count));
}

/** One review's score as it is shown: 71 becomes "7.1". */
export function formatReviewScore(tenths: number): string {
  return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

/** A final score as it is stored and shown: 713 becomes "7.13". */
export function formatFinalScore(hundredths: number): string {
  return `${Math.floor(hundredths / 100)}.${String(hundredths % 100).padStart(2, '0')}`;
}
