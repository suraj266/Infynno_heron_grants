import { expect, it } from 'vitest';
import { retryDelayMs } from '../../src/jobs/process-job.js';

const HOUR_MS = 3_600_000;

it('grows with every attempt, and spreads the default of eight over about a day', () => {
  // The eighth attempt is the last, so seven of them are followed by a delay.
  const delays = [1, 2, 3, 4, 5, 6, 7].map(retryDelayMs);
  expect(delays.slice(0, 3)).toEqual([5_000, 25_000, 125_000]);
  expect(delays).toEqual(delays.toSorted((a, b) => a - b));

  const total = delays.reduce((sum, delay) => sum + delay, 0);
  expect(total).toBeGreaterThan(20 * HOUR_MS);
  expect(total).toBeLessThan(30 * HOUR_MS);
});
