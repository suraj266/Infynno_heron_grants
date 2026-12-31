import { createHash } from 'node:crypto';
import { AppError } from '../../errors.js';
import type { RateLimit, RateLimiter } from '../../infrastructure/rate-limiter.js';

const WINDOW_MS = 15 * 60_000;

/** Room for typing mistakes and old passwords, but fewer than 1,000 guesses a day. */
const MAX_FAILURES_PER_ACCOUNT = 10;

/** Higher, because everyone in an office can share one address. */
const MAX_FAILURES_PER_ADDRESS = 100;

/** For signing in with this email. It counts whether or not the account exists. */
export function emailLimit(email: string): RateLimit {
  // Hashed, so that nobody can read from Redis who has been trying to sign in.
  const hashedEmail = createHash('sha256').update(email).digest('hex');
  return {
    key: `sign-in:email:${hashedEmail}`,
    max: MAX_FAILURES_PER_ACCOUNT,
    windowMs: WINDOW_MS,
  };
}

/** For signing in from this network address, whatever the email. */
export function addressLimit(address: string): RateLimit {
  return {
    key: `sign-in:address:${address}`,
    max: MAX_FAILURES_PER_ADDRESS,
    windowMs: WINDOW_MS,
  };
}

/**
 * Higher again, because every request with a key counts until the key has been checked, and a
 * partner may send many at once. A key is random and long, so even this many guesses are hopeless.
 */
const MAX_WRONG_KEYS_PER_ADDRESS = 1_000;

/** For using the public API with wrong keys from this network address. */
export function apiKeyAddressLimit(address: string): RateLimit {
  return {
    key: `api-key:address:${address}`,
    max: MAX_WRONG_KEYS_PER_ADDRESS,
    windowMs: WINDOW_MS,
  };
}

/** For guessing the current password at a computer that someone left signed in. */
export function currentPasswordLimit(userId: number): RateLimit {
  return {
    key: `current-password:${userId}`,
    max: MAX_FAILURES_PER_ACCOUNT,
    windowMs: WINDOW_MS,
  };
}

/**
 * Runs `guess`, which returns undefined when the guess was wrong, and refuses to run it after too
 * many wrong ones.
 *
 * Each guess is counted before it is checked, and taken back if it was right. Counting afterwards
 * would let many guesses through at the same moment.
 */
export async function limitWrongGuesses<Result>(
  limiter: RateLimiter,
  limits: readonly RateLimit[],
  guess: () => Promise<Result | undefined>,
): Promise<Result | undefined> {
  const waitMs = await limiter.take(limits);
  if (waitMs > 0) throw tooManyGuesses(waitMs);

  let result: Result | undefined;
  try {
    result = await guess();
  } catch (error) {
    // Our own failure, such as a database problem, isn't a wrong guess.
    await limiter.giveBack(limits);
    throw error;
  }
  if (result !== undefined) await limiter.giveBack(limits);
  return result;
}

function tooManyGuesses(waitMs: number): AppError {
  const minutes = Math.ceil(waitMs / 60_000);
  return new AppError(
    'too_many_requests',
    'too_many_attempts',
    `Too many attempts. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
    { retryAfterSeconds: Math.ceil(waitMs / 1000) },
  );
}
