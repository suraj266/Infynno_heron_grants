import type { UpdateProfileInput } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { createTestUser, TEST_PASSWORD } from './support/factories.js';
import { historyOfOrganisation } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { errorOf } from './support/responses.js';
import {
  createTestApp,
  createTwoTestApps,
  getSession,
  postSignIn,
  signIn,
} from './support/test-app.js';

const NEW_PASSWORD = 'a completely new password';

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
});

function patchMe(cookie: string, body: UpdateProfileInput, target = app) {
  return request(target).patch('/api/me').set('Cookie', cookie).send(body);
}

describe('changing the timezone', () => {
  it('works at once and is written to the history', async () => {
    const user = await createTestUser(db, 'reviewer');
    const cookie = await signIn(app, user.email);

    const response = await patchMe(cookie, { timezone: 'Asia/Kolkata' });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: user.id, timezone: 'Asia/Kolkata' });
    expect((await getSession(app, cookie)).body).toEqual(response.body);
    expect(await historyOfOrganisation(db, user.organisationId)).toMatchObject([
      {
        actor_type: 'user',
        actor_user_id: user.id,
        actor_api_key_id: null,
        action: 'user.updated',
        entity_type: 'user',
        entity_id: user.id,
        changes: { timezone: { from: 'Europe/London', to: 'Asia/Kolkata' } },
        request_id: response.get('X-Request-Id'),
      },
    ]);
  });

  it('writes nothing to the history when it stays the same', async () => {
    const user = await createTestUser(db);
    const cookie = await signIn(app, user.email);
    expect((await patchMe(cookie, { timezone: 'Europe/London' })).status).toBe(200);
    expect(await historyOfOrganisation(db, user.organisationId)).toEqual([]);
  });

  it('refuses a timezone that does not exist', async () => {
    const user = await createTestUser(db);
    const response = await patchMe(await signIn(app, user.email), { timezone: 'Mars/Base' });
    expect(response.status).toBe(422);
    expect(errorOf(response).details).toEqual({
      fields: { timezone: 'Choose a timezone from the list' },
    });
  });
});

describe('changing the password', () => {
  it('ends the other sessions on every copy, and keeps this one', async () => {
    const [first, second] = await createTwoTestApps();
    const user = await createTestUser(db);
    const cookie = await signIn(first.app, user.email);
    const otherCookie = await signIn(second.app, user.email);

    const response = await patchMe(
      cookie,
      { password: { current: TEST_PASSWORD, next: NEW_PASSWORD } },
      first.app,
    );

    expect(response.status).toBe(200);
    expect((await getSession(second.app, cookie)).status).toBe(200);
    expect((await getSession(second.app, otherCookie)).status).toBe(401);
    expect((await postSignIn(first.app, user.email, TEST_PASSWORD)).status).toBe(401);
    expect((await postSignIn(first.app, user.email, NEW_PASSWORD)).status).toBe(200);
  });

  it('is written to the history without the password', async () => {
    const user = await createTestUser(db);
    const cookie = await signIn(app, user.email);
    await patchMe(cookie, { password: { current: TEST_PASSWORD, next: NEW_PASSWORD } });
    expect(await historyOfOrganisation(db, user.organisationId)).toMatchObject([
      { action: 'user.password_changed', actor_user_id: user.id, changes: null },
    ]);
  });

  it('needs the current password, and changes nothing without it', async () => {
    const user = await createTestUser(db);
    const cookie = await signIn(app, user.email);

    const response = await patchMe(cookie, {
      timezone: 'Asia/Kolkata',
      password: { current: 'wrong password', next: NEW_PASSWORD },
    });

    expect(response.status).toBe(422);
    expect(errorOf(response).details).toEqual({
      fields: { 'password.current': 'This is not your current password' },
    });
    expect((await getSession(app, cookie)).body).toMatchObject({ timezone: 'Europe/London' });
    expect(await historyOfOrganisation(db, user.organisationId)).toEqual([]);
    expect((await postSignIn(app, user.email)).status).toBe(200);
  });

  it('slows down someone who guesses the current password', async () => {
    const user = await createTestUser(db);
    const cookie = await signIn(app, user.email);
    const guess = (current: string) =>
      patchMe(cookie, { password: { current, next: NEW_PASSWORD } });

    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect((await guess('wrong password')).status).toBe(422);
    }

    const refused = await guess(TEST_PASSWORD);
    expect(refused.status).toBe(429);
    expect(Number(refused.get('Retry-After'))).toBeGreaterThan(0);
  });

  it('refuses a new password that is too short', async () => {
    const user = await createTestUser(db);
    const response = await patchMe(await signIn(app, user.email), {
      password: { current: TEST_PASSWORD, next: 'short' },
    });
    expect(response.status).toBe(422);
    expect(errorOf(response).details).toEqual({
      fields: { 'password.next': 'Use at least 10 characters' },
    });
  });
});

it('asks for something to change', async () => {
  const user = await createTestUser(db);
  const response = await patchMe(await signIn(app, user.email), {});
  expect(response.status).toBe(422);
  expect(errorOf(response)).toMatchObject({
    code: 'validation_failed',
    message: 'Send a timezone, a password, or both',
  });
});

it('needs a signed-in user', async () => {
  expect((await patchMe('', { timezone: 'Asia/Kolkata' })).status).toBe(401);
});
