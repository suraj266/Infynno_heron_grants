import type { Clock } from '../../src/infrastructure/clock.js';

/** A clock that only moves when a test says so. */
export interface FakeClock {
  clock: Clock;
  advance(ms: number): void;
}

/** Creates a clock that starts at the real time and then stands still. */
export function createFakeClock(start = new Date()): FakeClock {
  let now = start.getTime();
  return {
    clock: () => new Date(now),
    advance(ms) {
      now += ms;
    },
  };
}
