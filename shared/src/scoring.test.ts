import { describe, expect, it } from 'vitest';
import {
  finalScoreInHundredths,
  formatFinalScore,
  formatReviewScore,
  reviewScoreInTenths,
} from './scoring.js';

/** The final score as people see it, from reviews in tenths of a point. */
function finalScore(...reviewScores: number[]): string {
  return formatFinalScore(finalScoreInHundredths(reviewScores));
}

describe('the score of one review', () => {
  it.each([
    [{ impact: 7, feasibility: 8, valueForMoney: 6 }, '7.1'],
    [{ impact: 8, feasibility: 8, valueForMoney: 4 }, '7.2'],
    [{ impact: 0, feasibility: 0, valueForMoney: 0 }, '0.0'],
    [{ impact: 10, feasibility: 10, valueForMoney: 10 }, '10.0'],
    [{ impact: 1, feasibility: 0, valueForMoney: 0 }, '0.5'],
    [{ impact: 0, feasibility: 1, valueForMoney: 0 }, '0.3'],
    [{ impact: 0, feasibility: 0, valueForMoney: 1 }, '0.2'],
  ])('weighs %o as %s', (scores, expected) => {
    expect(formatReviewScore(reviewScoreInTenths(scores))).toBe(expected);
  });
});

describe('the final score', () => {
  it('rounds a half up, as in the example of the documentation', () => {
    expect(finalScore(71, 71, 71, 72)).toBe('7.13');
  });

  it.each([
    [[75], '7.50'],
    [[71, 72], '7.15'],
    [[70, 70, 71], '7.03'],
    [[70, 71, 71], '7.07'],
    [[0, 0, 0, 1], '0.03'],
    [[100, 100, 100, 100], '10.00'],
    [[0], '0.00'],
  ])('is the average of %o: %s', (scores, expected) => {
    expect(finalScore(...scores)).toBe(expected);
  });

  it('agrees with exact arithmetic for every total of one to four reviews', () => {
    for (let count = 1; count <= 4; count++) {
      for (let total = 0; total <= 100 * count; total++) {
        const scores = [total, ...Array<number>(count - 1).fill(0)];
        // Multiplied by 12, the average and the half are whole numbers for each of these counts.
        const expected = (120 * total) / count + 6;
        expect(finalScoreInHundredths(scores)).toBe((expected - (expected % 12)) / 12);
      }
    }
  });

  it('does not exist without a review', () => {
    expect(() => finalScoreInHundredths([])).toThrow();
  });
});
