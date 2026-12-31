import type { Redis } from 'ioredis';
import type { Clock } from './clock.js';

/** At most `max` events for `key` in one window. The window starts with its first event. */
export interface RateLimit {
  key: string;
  max: number;
  windowMs: number;
}

/** Where a limit stands after an event, for a client that has to know when to slow down. */
export interface RateLimitUse {
  /** False if the limit had been reached before. The event wasn't counted then. */
  isAllowed: boolean;
  /** How many more events fit in this window. */
  remaining: number;
  /** When the window ends and the count starts again. */
  resetsInMs: number;
}

/** Counts events, such as failed sign-ins, and says when there have been too many. */
export interface RateLimiter {
  /**
   * Counts one event against every limit and returns 0. If any limit has been reached, it counts
   * nothing and returns how many milliseconds to wait.
   */
  take(limits: readonly RateLimit[]): Promise<number>;
  /** Counts one event against one limit, and says how much of the limit is left. */
  use(limit: RateLimit): Promise<RateLimitUse>;
  /** Takes back one event, because it turned out not to count. */
  giveBack(limits: readonly RateLimit[]): Promise<void>;
  /** Forgets everything counted for these limits. */
  reset(limits: readonly RateLimit[]): Promise<void>;
}

/**
 * Counts in Redis, so that all API copies share one count. While Redis is unavailable each copy
 * counts for itself, which is less strict but better than no limit.
 */
export function createRateLimiter(redis: Redis, clock: Clock): RateLimiter {
  const shared = createRedisLimiter(redis);
  const local = createMemoryLimiter(clock);

  return {
    take: (limits) => shared.take(limits).catch(() => local.take(limits)),
    use: (limit) => shared.use(limit).catch(() => local.use(limit)),
    // Both, because Redis may have come or gone since the event was counted.
    async giveBack(limits) {
      await local.giveBack(limits);
      await shared.giveBack(limits).catch(ignoreUnavailable);
    },
    async reset(limits) {
      await local.reset(limits);
      await shared.reset(limits).catch(ignoreUnavailable);
    },
  };
}

/** The count then stays a little too high until its window ends, which is harmless. */
function ignoreUnavailable(): void {}

/**
 * Checking and counting must be one step. Otherwise many guesses sent at the same moment would
 * all be checked before any of them was counted. Redis runs a script without interruption.
 *
 * KEYS: one per limit. ARGV: the maximum and the window in milliseconds of each.
 */
const TAKE_SCRIPT = `
  local wait = 0
  for i, key in ipairs(KEYS) do
    if tonumber(redis.call('GET', key) or '0') >= tonumber(ARGV[2 * i - 1]) then
      wait = math.max(wait, redis.call('PTTL', key), 1)
    end
  end
  if wait > 0 then return wait end
  for i, key in ipairs(KEYS) do
    if redis.call('INCR', key) == 1 then redis.call('PEXPIRE', key, ARGV[2 * i]) end
  end
  return 0`;

/**
 * The same for one limit, but it also tells how many events are left and when the window ends.
 *
 * KEYS: the limit. ARGV: its maximum and its window in milliseconds.
 */
const USE_SCRIPT = `
  local max = tonumber(ARGV[1])
  local count = tonumber(redis.call('GET', KEYS[1]) or '0')
  if count >= max then return {0, 0, math.max(redis.call('PTTL', KEYS[1]), 1)} end
  if redis.call('INCR', KEYS[1]) == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
  return {1, max - count - 1, redis.call('PTTL', KEYS[1])}`;

/** Only counts that still exist: a new key made here would never expire. */
const GIVE_BACK_SCRIPT = `
  for _, key in ipairs(KEYS) do
    if tonumber(redis.call('GET', key) or '0') > 0 then redis.call('DECR', key) end
  end`;

function createRedisLimiter(redis: Redis): RateLimiter {
  const keysOf = (limits: readonly RateLimit[]) => limits.map(({ key }) => `rate:${key}`);
  return {
    async take(limits) {
      const settings = limits.flatMap(({ max, windowMs }) => [max, windowMs]);
      return Number(await redis.eval(TAKE_SCRIPT, limits.length, ...keysOf(limits), ...settings));
    },
    async use(limit) {
      const { max, windowMs } = limit;
      const answer = await redis.eval(USE_SCRIPT, 1, ...keysOf([limit]), max, windowMs);
      const [isAllowed, remaining, resetsInMs] = answer as [number, number, number];
      return { isAllowed: isAllowed === 1, remaining, resetsInMs };
    },
    async giveBack(limits) {
      await redis.eval(GIVE_BACK_SCRIPT, limits.length, ...keysOf(limits));
    },
    async reset(limits) {
      await redis.del(...keysOf(limits));
    },
  };
}

/** Above this many keys, windows that have ended are removed to free their memory. */
const CLEAN_UP_ABOVE_KEYS = 10_000;

function createMemoryLimiter(clock: Clock): RateLimiter {
  const windows = new Map<string, { count: number; endsAt: number }>();

  function currentWindow(key: string, now: number) {
    const window = windows.get(key);
    return window && window.endsAt > now ? window : undefined;
  }

  function removeEndedWindows(now: number) {
    if (windows.size <= CLEAN_UP_ABOVE_KEYS) return;
    for (const [key, { endsAt }] of windows) if (endsAt <= now) windows.delete(key);
  }

  /** Adds one event to the window of a limit, and starts that window if there is none. */
  function count({ key, windowMs }: RateLimit, now: number) {
    const window = currentWindow(key, now) ?? { count: 0, endsAt: now + windowMs };
    window.count += 1;
    windows.set(key, window);
    return window;
  }

  return {
    take(limits) {
      const now = clock().getTime();
      removeEndedWindows(now);

      const waits = limits.map(({ key, max }) => {
        const window = currentWindow(key, now);
        return window && window.count >= max ? window.endsAt - now : 0;
      });
      const longestWait = Math.max(0, ...waits);
      if (longestWait > 0) return Promise.resolve(longestWait);

      for (const limit of limits) count(limit, now);
      return Promise.resolve(0);
    },
    use(limit) {
      const now = clock().getTime();
      removeEndedWindows(now);

      const full = currentWindow(limit.key, now);
      if (full && full.count >= limit.max) {
        return Promise.resolve({ isAllowed: false, remaining: 0, resetsInMs: full.endsAt - now });
      }
      const window = count(limit, now);
      return Promise.resolve({
        isAllowed: true,
        remaining: limit.max - window.count,
        resetsInMs: window.endsAt - now,
      });
    },
    giveBack(limits) {
      const now = clock().getTime();
      for (const { key } of limits) {
        const window = currentWindow(key, now);
        if (window && window.count > 0) window.count -= 1;
      }
      return Promise.resolve();
    },
    reset(limits) {
      for (const { key } of limits) windows.delete(key);
      return Promise.resolve();
    },
  };
}
