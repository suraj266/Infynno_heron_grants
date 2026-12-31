import type { ErrorBody } from '@heron/shared';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { addressLimit } from '../../src/features/auth/guess-limits.js';
import { systemClock } from '../../src/infrastructure/clock.js';
import type { Database } from '../../src/infrastructure/database.js';
import { createRateLimiter } from '../../src/infrastructure/rate-limiter.js';
import { createFakeClock } from '../support/fake-clock.js';
import { createTestUser, TEST_PASSWORD } from './support/factories.js';
import {
  openDatabase,
  openUnreachableDatabase,
  openUnreachableRedis,
} from './support/resources.js';
import { createTestApp, createTwoTestApps, postSignIn, type TestApp } from './support/test-app.js';

const MAX_FAILURES = 10;
const WINDOW_SECONDS = 15 * 60;

let db: Database;

beforeAll(() => {
  db = openDatabase();
});

/** Sends wrong passwords in turn to each of the given copies, and returns the statuses. */
async function failToSignIn(
  apps: [TestApp, ...TestApp[]],
  email: string,
  times: number,
): Promise<number[]> {
  const statuses: number[] = [];
  for (let attempt = 0; attempt < times; attempt += 1) {
    const { app } = apps[attempt % apps.length] ?? apps[0];
    statuses.push((await postSignIn(app, email, 'wrong password')).status);
  }
  return statuses;
}

describe('with Redis', () => {
  it('counts failures of both copies together and then refuses even the right password', async () => {
    const [first, second] = await createTwoTestApps();
    const user = await createTestUser(db);
    const statuses = await failToSignIn([first, second], user.email, MAX_FAILURES);
    expect(new Set(statuses)).toEqual(new Set([401]));

    for (const { app } of [first, second]) {
      const response = await postSignIn(app, user.email);
      expect(response.status).toBe(429);
      expect((response.body as ErrorBody).error).toMatchObject({
        code: 'too_many_attempts',
        message: 'Too many attempts. Try again in 15 minutes.',
      });
      const retryAfter = Number(response.get('Retry-After'));
      expect(retryAfter).toBeGreaterThan(WINDOW_SECONDS - 60);
      expect(retryAfter).toBeLessThanOrEqual(WINDOW_SECONDS);
    }
  });

  it('treats an email without an account in the same way', async () => {
    const api = await createTestApp();
    const statuses = await failToSignIn([api], 'nobody@test.example', MAX_FAILURES + 1);
    expect(statuses.at(-1)).toBe(429);
  });

  it('does not make other people wait', async () => {
    const api = await createTestApp();
    const [guessed, colleague] = [await createTestUser(db), await createTestUser(db)];
    await failToSignIn([api], guessed.email, MAX_FAILURES + 5);
    expect((await postSignIn(api.app, colleague.email)).status).toBe(200);
  });

  it('forgets earlier failures after a successful sign-in', async () => {
    const api = await createTestApp();
    const user = await createTestUser(db);
    await failToSignIn([api], user.email, MAX_FAILURES - 1);
    expect((await postSignIn(api.app, user.email)).status).toBe(200);

    const statuses = await failToSignIn([api], user.email, MAX_FAILURES);
    expect(new Set(statuses)).toEqual(new Set([401]));
  });

  it('lets no extra guesses through when many arrive at the same moment', async () => {
    const [first, second] = await createTwoTestApps();
    const user = await createTestUser(db);
    const responses = await Promise.all(
      Array.from({ length: 30 }, (_, index) =>
        postSignIn((index % 2 ? first : second).app, user.email, 'wrong password'),
      ),
    );
    const checked = responses.filter(({ status }) => status === 401);
    expect(checked).toHaveLength(MAX_FAILURES);
  });

  it('also counts per address, and only failures', async () => {
    const api = await createTestApp();
    const user = await createTestUser(db);
    const signInFrom = (address: string, password: string) =>
      request(api.app)
        .post('/api/session')
        .set('X-Forwarded-For', address)
        .send({ email: user.email, password });
    const limit = addressLimit('203.0.113.7');
    const limiter = createRateLimiter(api.redis, systemClock);
    for (let failure = 1; failure < limit.max; failure += 1) await limiter.take([limit]);

    expect((await signInFrom('203.0.113.7', TEST_PASSWORD)).status).toBe(200);
    expect((await signInFrom('203.0.113.7', 'wrong password')).status).toBe(401);
    expect((await signInFrom('203.0.113.7', TEST_PASSWORD)).status).toBe(429);
    expect((await signInFrom('203.0.113.8', TEST_PASSWORD)).status).toBe(200);
  });
});

describe('without Redis', () => {
  it('still signs people in, and counts failures in the process', async () => {
    const time = createFakeClock();
    const api = await createTestApp({ redis: openUnreachableRedis(), clock: time.clock });
    const user = await createTestUser(db);
    expect((await postSignIn(api.app, user.email)).status).toBe(200);

    const statuses = await failToSignIn([api], user.email, MAX_FAILURES);
    expect(new Set(statuses)).toEqual(new Set([401]));
    const refused = await postSignIn(api.app, user.email);
    expect(refused.status).toBe(429);
    expect(refused.get('Retry-After')).toBe(String(WINDOW_SECONDS));

    time.advance(WINDOW_SECONDS * 1000);
    expect((await postSignIn(api.app, user.email)).status).toBe(200);
  });
});

it('does not count failures that are our own', async () => {
  const api = await createTestApp({ db: openUnreachableDatabase() });
  const statuses = await failToSignIn([api], 'someone@test.example', MAX_FAILURES + 1);
  expect(new Set(statuses)).toEqual(new Set([500]));
});
