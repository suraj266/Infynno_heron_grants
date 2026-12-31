import { ROLE_PERMISSIONS, ROLES, type ErrorBody } from '@heron/shared';
import request, { type Response } from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { hashSessionToken } from '../../src/features/auth/session-token.js';
import type { Database } from '../../src/infrastructure/database.js';
import { createFakeClock } from '../support/fake-clock.js';
import { waitUntilUserLockIsWanted } from './support/blocked-queries.js';
import { createTestOrganisation, createTestUser, deactivateTestUser } from './support/factories.js';
import { openDatabase } from './support/resources.js';
import {
  createTestApp,
  createTwoTestApps,
  getSession,
  postSignIn,
  signIn,
  type TestApp,
} from './support/test-app.js';

const HOUR_MS = 3_600_000;

let db: Database;
let api: TestApp;

beforeAll(async () => {
  db = openDatabase();
  api = await createTestApp();
});

describe('signing in', () => {
  it.each(ROLES)('works for the role %s and returns what they may do', async (role) => {
    const user = await createTestUser(db, role);

    const response = await postSignIn(api.app, user.email);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: user.id,
      name: user.name,
      email: user.email,
      role,
      permissions: ROLE_PERMISSIONS[role],
      timezone: 'Europe/London',
      organisation: {
        id: user.organisationId,
        name: expect.stringContaining('Test organisation') as string,
        timezone: 'Europe/London',
        currency: 'GBP',
      },
    });
    const cookie = await signIn(api.app, user.email);
    expect((await getSession(api.app, cookie)).body).toEqual(response.body);
  });

  it('ignores capitals and spaces around the email', async () => {
    const user = await createTestUser(db);
    const response = await postSignIn(api.app, `  ${user.email.toUpperCase()} `);
    expect(response.status).toBe(200);
  });

  it('gives a cookie that scripts and other websites cannot use', async () => {
    const user = await createTestUser(db);
    const [cookie] = (await postSignIn(api.app, user.email)).get('Set-Cookie') ?? [];
    expect(cookie).toMatch(/^heron_session=[\w-]{43}; Max-Age=43200; Path=\/; Expires=[^;]+; /);
    expect(cookie).toMatch(/; HttpOnly; SameSite=Lax$/);
  });

  it('marks the cookie Secure when the settings ask for it', async () => {
    const user = await createTestUser(db);
    const { app } = await createTestApp({ config: { cookieSecure: true } });
    const [cookie] = (await postSignIn(app, user.email)).get('Set-Cookie') ?? [];
    expect(cookie).toContain('; Secure');
  });

  it('uses a new token each time and stores only its hash', async () => {
    const user = await createTestUser(db);
    const cookies = [await signIn(api.app, user.email), await signIn(api.app, user.email)];
    const tokens = cookies.map((cookie) => cookie.replace('heron_session=', ''));

    const sessions = await db
      .selectFrom('sessions')
      .select('token_hash')
      .where('org_id', '=', user.organisationId)
      .execute();

    expect(tokens[0]).not.toBe(tokens[1]);
    expect(sessions.map((session) => session.token_hash.toString('hex')).sort()).toEqual(
      tokens.map((token) => hashSessionToken(token).toString('hex')).sort(),
    );
  });

  it('answers an unknown email, a wrong password and a deactivated user in the same way', async () => {
    const active = await createTestUser(db);
    const deactivated = await createTestUser(db);
    await deactivateTestUser(db, deactivated.id);

    const answers = [
      await postSignIn(api.app, active.email, 'not the password'),
      await postSignIn(api.app, 'nobody@test.example'),
      await postSignIn(api.app, deactivated.email),
    ];

    for (const answer of answers) {
      expect(answer.status).toBe(401);
      expect(answer.get('Set-Cookie')).toBeUndefined();
      expect(withoutRequestId(answer)).toEqual({
        code: 'invalid_credentials',
        message: 'The email or password is wrong',
      });
    }
  });

  it('names the missing and invalid values', async () => {
    const response = await request(api.app).post('/api/session').send({ email: 'not an email' });
    expect(response.status).toBe(422);
    expect((response.body as ErrorBody).error.details).toEqual({
      fields: { email: 'Enter a valid email address', password: 'This value is required' },
    });
  });
});

describe('a session', () => {
  it('is needed to see who is signed in', async () => {
    const answers = [
      await request(api.app).get('/api/session'),
      await getSession(api.app, 'heron_session=made-up'),
      await getSession(api.app, 'another_cookie=1'),
    ];
    for (const answer of answers) {
      expect(answer.status).toBe(401);
      expect(withoutRequestId(answer)).toMatchObject({ code: 'not_signed_in' });
    }
  });

  it('follows a role change on the next request, on every copy of the API', async () => {
    const [first, second] = await createTwoTestApps();
    const organisationId = await createTestOrganisation(db);
    const user = await createTestUser(db, 'officer', organisationId);
    const cookie = await signIn(first.app, user.email);
    expect((await getSession(second.app, cookie)).body).toMatchObject({ role: 'officer' });

    await db
      .updateTable('users')
      .set({
        role_id: (eb) =>
          eb
            .selectFrom('roles')
            .select('roles.id')
            .where('roles.org_id', '=', organisationId)
            .where('roles.code', '=', 'reviewer'),
      })
      .where('id', '=', user.id)
      .execute();

    for (const { app } of [first, second]) {
      expect((await getSession(app, cookie)).body).toMatchObject({
        role: 'reviewer',
        permissions: ROLE_PERMISSIONS.reviewer,
      });
    }
  });

  it('ends at once on every copy when the user is deactivated', async () => {
    const [first, second] = await createTwoTestApps();
    const user = await createTestUser(db);
    const cookie = await signIn(first.app, user.email);
    expect((await getSession(second.app, cookie)).status).toBe(200);

    await deactivateTestUser(db, user.id);

    expect((await getSession(first.app, cookie)).status).toBe(401);
    expect((await getSession(second.app, cookie)).status).toBe(401);
  });

  it('expires after the configured number of hours', async () => {
    const time = createFakeClock();
    const { app } = await createTestApp({ clock: time.clock, config: { sessionHours: 2 } });
    const user = await createTestUser(db);
    const cookie = await signIn(app, user.email);

    time.advance(2 * HOUR_MS - 1);
    expect((await getSession(app, cookie)).status).toBe(200);
    time.advance(1);
    expect((await getSession(app, cookie)).status).toBe(401);
  });

  it('ends on every copy after signing out, and other sessions go on', async () => {
    const [first, second] = await createTwoTestApps();
    const user = await createTestUser(db);
    const cookie = await signIn(first.app, user.email);
    const otherCookie = await signIn(first.app, user.email);

    const response = await request(first.app).delete('/api/session').set('Cookie', cookie);

    expect(response.status).toBe(204);
    expect(response.get('Set-Cookie')?.[0]).toMatch(/^heron_session=; .*Expires=Thu, 01 Jan 1970/);
    expect((await getSession(second.app, cookie)).status).toBe(401);
    expect((await getSession(second.app, otherCookie)).status).toBe(200);
  });

  it('can be signed out of when there is none', async () => {
    expect((await request(api.app).delete('/api/session')).status).toBe(204);
  });
});

it('refuses a sign-in whose password was changed while it was being checked', async () => {
  const user = await createTestUser(db);

  // Holding the user's lock stops the sign-in after it has checked the old password.
  const { signingIn } = await db.transaction().execute(async (tx) => {
    await tx
      .updateTable('users')
      .set({ password_hash: 'changed' })
      .where('id', '=', user.id)
      .execute();
    const signingIn = postSignIn(api.app, user.email).then((response) => response);
    await waitUntilUserLockIsWanted(db, user.id);
    return { signingIn };
  });

  expect((await signingIn).status).toBe(401);
});

function withoutRequestId(response: Response): Partial<ErrorBody['error']> {
  const { request_id: requestId, ...rest } = (response.body as ErrorBody).error;
  expect(requestId).toBe(response.get('X-Request-Id'));
  return rest;
}
