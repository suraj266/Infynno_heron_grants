import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createRateLimiter,
  type RateLimit,
  type RateLimiter,
} from '../../src/infrastructure/rate-limiter.js';
import { createFakeClock } from '../support/fake-clock.js';
import { openRedis, openUnreachableRedis } from './support/resources.js';

const WINDOW_MS = 60_000;

function newLimit(max: number): RateLimit {
  return { key: randomUUID(), max, windowMs: WINDOW_MS };
}

async function takeMany(limiter: RateLimiter, limit: RateLimit, times: number): Promise<number[]> {
  const waits: number[] = [];
  for (let count = 0; count < times; count += 1) waits.push(await limiter.take([limit]));
  return waits;
}

/** Both ways of counting must follow the same rules. */
describe.each([
  ['Redis', () => openRedis()],
  ['memory, while Redis is away', () => Promise.resolve(openUnreachableRedis())],
])('counting in %s', (_name, connect) => {
  it('allows the maximum, and then says how long to wait', async () => {
    const limiter = createRateLimiter(await connect(), createFakeClock().clock);
    const [first, second, third] = await takeMany(limiter, newLimit(2), 3);
    expect([first, second]).toEqual([0, 0]);
    expect(third).toBeGreaterThan(WINDOW_MS - 10_000);
    expect(third).toBeLessThanOrEqual(WINDOW_MS);
  });

  it('counts against no limit when one of them has been reached', async () => {
    const limiter = createRateLimiter(await connect(), createFakeClock().clock);
    const [reached, other] = [newLimit(1), newLimit(1)];
    await limiter.take([reached]);
    expect(await limiter.take([reached, other])).toBeGreaterThan(0);
    expect(await limiter.take([other])).toBe(0);
  });

  it('makes room when an event is taken back, but never more than there was', async () => {
    const limiter = createRateLimiter(await connect(), createFakeClock().clock);
    const limit = newLimit(1);
    await limiter.giveBack([limit]);
    await limiter.take([limit]);
    await limiter.giveBack([limit]);
    await limiter.giveBack([limit]);
    const [first, second] = await takeMany(limiter, limit, 2);
    expect(first).toBe(0);
    expect(second).toBeGreaterThan(0);
  });

  it('says how much of a limit is left, and counts nothing once it is reached', async () => {
    const limiter = createRateLimiter(await connect(), createFakeClock().clock);
    const limit = newLimit(2);
    const uses = [await limiter.use(limit), await limiter.use(limit), await limiter.use(limit)];

    expect(uses).toMatchObject([
      { isAllowed: true, remaining: 1 },
      { isAllowed: true, remaining: 0 },
      { isAllowed: false, remaining: 0 },
    ]);
    for (const { resetsInMs } of uses) {
      expect(resetsInMs).toBeGreaterThan(WINDOW_MS - 10_000);
      expect(resetsInMs).toBeLessThanOrEqual(WINDOW_MS);
    }
  });

  it('starts again after a reset', async () => {
    const limiter = createRateLimiter(await connect(), createFakeClock().clock);
    const limit = newLimit(1);
    await limiter.take([limit]);
    await limiter.reset([limit]);
    expect(await limiter.take([limit])).toBe(0);
  });
});

it('gives every count in Redis an end, so that nobody is refused for ever', async () => {
  const redis = await openRedis();
  const limiter = createRateLimiter(redis, createFakeClock().clock);
  const limit = newLimit(2);
  await limiter.take([limit]);
  await limiter.giveBack([limit]);
  await limiter.take([limit]);
  const remaining = await redis.pttl(`rate:${limit.key}`);
  expect(remaining).toBeGreaterThan(0);
  expect(remaining).toBeLessThanOrEqual(WINDOW_MS);
});
