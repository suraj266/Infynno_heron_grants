import { randomUUID } from 'node:crypto';
import type { CreateUserInput, UpdateUserInput, User } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { createTestApplication } from './support/application-factories.js';
import { waitUntilOrganisationLockIsWanted } from './support/blocked-queries.js';
import { createTestUser } from './support/factories.js';
import { historyOfOrganisation } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { errorOf } from './support/responses.js';
import { createTestReview, SAMPLE_SCORES } from './support/review-factories.js';
import {
  createTestApp,
  createTwoTestApps,
  getSession,
  postSignIn,
  signIn,
  signInNewUser,
} from './support/test-app.js';

const FIRST_PASSWORD = 'chosen by the admin';

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
});

function getUsers(cookie: string) {
  return request(app).get('/api/users').set('Cookie', cookie);
}

function postUser(cookie: string, input: Partial<CreateUserInput>, target = app) {
  return request(target).post('/api/users').set('Cookie', cookie).send(input);
}

function patchUser(cookie: string, id: number, body: UpdateUserInput, target = app) {
  return request(target).patch(`/api/users/${id}`).set('Cookie', cookie).send(body);
}

function newUser(input: Partial<CreateUserInput> = {}): CreateUserInput {
  return {
    name: 'Priya Raman',
    email: `priya-${randomUUID()}@test.example`,
    role: 'reviewer',
    password: FIRST_PASSWORD,
    ...input,
  };
}

describe('seeing the users', () => {
  it('shows only the own organisation, active users first and then by name', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    await createTestUser(db);
    for (const [name, isActive] of [
      ['Aaron', false],
      ['Zoe', true],
      ['bella', true],
    ] as const) {
      const { id } = await createTestUser(db, 'officer', admin.organisationId);
      await db
        .updateTable('users')
        .set({ name, deactivated_at: isActive ? null : new Date() })
        .where('id', '=', id)
        .execute();
    }

    const response = await getUsers(cookie);

    expect(response.status).toBe(200);
    const users = response.body as User[];
    expect(users.map(({ name }) => name)).toEqual(['bella', 'Test admin', 'Zoe', 'Aaron']);
    expect(users[1]).toEqual({
      id: admin.id,
      name: 'Test admin',
      email: admin.email,
      role: 'admin',
      timezone: 'Europe/London',
      deactivatedAt: null,
      createdAt: expect.any(String) as string,
    });
  });
});

describe('adding a user', () => {
  it('lets them sign in, with the timezone of the organisation', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    await db
      .updateTable('organisations')
      .set({ timezone: 'America/New_York' })
      .where('id', '=', admin.organisationId)
      .execute();
    const input = newUser();

    const response = await postUser(cookie, input);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: expect.any(Number) as number,
      name: input.name,
      email: input.email,
      role: 'reviewer',
      timezone: 'America/New_York',
      deactivatedAt: null,
      createdAt: expect.any(String) as string,
    });
    expect((await postSignIn(app, input.email, FIRST_PASSWORD)).status).toBe(200);
  });

  it('is written to the history without the password', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const input = newUser();
    const { id } = (await postUser(cookie, input)).body as User;
    expect(await historyOfOrganisation(db, admin.organisationId)).toEqual([
      expect.objectContaining({
        action: 'user.created',
        actor_user_id: admin.id,
        entity_type: 'user',
        entity_id: id,
        changes: {
          name: { from: null, to: input.name },
          email: { from: null, to: input.email },
          role: { from: null, to: 'reviewer' },
        },
      }),
    ]);
  });

  it('refuses an email that exists, without saying in which organisation', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const stranger = await createTestUser(db);

    const answers = [
      await postUser(cookie, newUser({ email: admin.email })),
      await postUser(cookie, newUser({ email: stranger.email.toUpperCase() })),
    ];

    for (const answer of answers) {
      expect(answer.status).toBe(422);
      expect(errorOf(answer).details).toEqual({
        fields: { email: "This email address can't be used. Enter a different one" },
      });
    }
    expect(await historyOfOrganisation(db, admin.organisationId)).toEqual([]);
  });

  it('works once when two requests add the same email at the same moment', async () => {
    const [first, second] = await createTwoTestApps();
    const { cookie } = await signInNewUser(db, app, 'admin');
    const { cookie: otherCookie } = await signInNewUser(db, app, 'admin');
    const input = newUser();

    const answers = await Promise.all([
      postUser(cookie, input, first.app),
      postUser(otherCookie, input, second.app),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual([201, 422]);
  });

  it('names every invalid value', async () => {
    const { cookie } = await signInNewUser(db, app, 'admin');
    const response = await postUser(cookie, { name: ' ', email: 'priya', password: 'short' });
    expect(response.status).toBe(422);
    expect(errorOf(response).details).toEqual({
      fields: {
        name: 'Enter a name',
        email: 'Enter a valid email address',
        role: 'Choose a role',
        password: 'Use at least 10 characters',
      },
    });
  });
});

describe('changing a user', () => {
  it('works on their next request and is written to the history', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const user = await createTestUser(db, 'officer', admin.organisationId);
    const userCookie = await signIn(app, user.email);

    const response = await patchUser(cookie, user.id, { name: 'Amara Okafor', role: 'reviewer' });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: user.id, name: 'Amara Okafor', role: 'reviewer' });
    expect((await getSession(app, userCookie)).body).toMatchObject({
      name: 'Amara Okafor',
      role: 'reviewer',
    });
    expect(await historyOfOrganisation(db, admin.organisationId)).toEqual([
      expect.objectContaining({
        action: 'user.updated',
        actor_user_id: admin.id,
        entity_type: 'user',
        entity_id: user.id,
        changes: {
          name: { from: 'Test officer', to: 'Amara Okafor' },
          role: { from: 'officer', to: 'reviewer' },
        },
      }),
    ]);
  });

  it('writes nothing to the history when everything stays the same', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const same: UpdateUserInput = { name: admin.name, role: 'admin', active: true };
    expect((await patchUser(cookie, admin.id, same)).status).toBe(200);
    expect(await historyOfOrganisation(db, admin.organisationId)).toEqual([]);
  });

  it("answers 404 for another organisation's user, and changes nothing", async () => {
    const { cookie } = await signInNewUser(db, app, 'admin');
    const { cookie: strangerCookie, ...stranger } = await signInNewUser(db, app, 'officer');

    expect((await patchUser(cookie, stranger.id, { active: false })).status).toBe(404);

    expect((await getSession(app, strangerCookie)).status).toBe(200);
    expect(await historyOfOrganisation(db, stranger.organisationId)).toEqual([]);
  });

  it('asks for something to change', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const response = await patchUser(cookie, admin.id, {});
    expect(response.status).toBe(422);
    expect(errorOf(response).message).toBe('Send at least one value to change');
  });
});

describe('deactivating a user', () => {
  it('signs them out for good, even after they are reactivated', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const user = await createTestUser(db, 'officer', admin.organisationId);
    const userCookie = await signIn(app, user.email);

    const deactivated = await patchUser(cookie, user.id, { active: false });
    expect(deactivated.status).toBe(200);
    expect((deactivated.body as User).deactivatedAt).toEqual(expect.any(String));
    expect((await getSession(app, userCookie)).status).toBe(401);
    expect((await postSignIn(app, user.email)).status).toBe(401);

    const reactivated = await patchUser(cookie, user.id, { active: true });
    expect(reactivated.body).toMatchObject({ deactivatedAt: null });
    expect((await getSession(app, userCookie)).status).toBe(401);
    expect((await postSignIn(app, user.email)).status).toBe(200);

    expect(await historyOfOrganisation(db, admin.organisationId)).toMatchObject([
      { action: 'user.deactivated', entity_id: user.id, changes: null },
      { action: 'user.reactivated', entity_id: user.id, changes: null },
    ]);
  });

  it('keeps the first time when it is done twice', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const user = await createTestUser(db, 'officer', admin.organisationId);
    const first = await patchUser(cookie, user.id, { active: false });
    const second = await patchUser(cookie, user.id, { active: false });
    expect(second.body).toEqual(first.body);
    expect(await historyOfOrganisation(db, admin.organisationId)).toHaveLength(1);
  });
});

describe('the reviews of a user', () => {
  /** A Reviewer with a pending review on one application, and a submitted one on another. */
  async function createReviewer(organisationId: number) {
    const reviewer = await createTestUser(db, 'reviewer', organisationId);
    const values = { active_reviews: 1 };
    const waiting = await createTestApplication(db, organisationId, 'in_review', values);
    const reviewed = await createTestApplication(db, organisationId, 'in_review', values);
    const pendingId = await createTestReview(db, waiting, reviewer.id);
    const submittedId = await createTestReview(db, reviewed, reviewer.id, {
      scores: SAMPLE_SCORES,
    });
    return { reviewer, waiting, reviewed, pendingId, submittedId };
  }

  async function takenPlaces(applicationIds: number[]): Promise<number[]> {
    const rows = await db
      .selectFrom('applications')
      .select('active_reviews')
      .where('id', 'in', applicationIds)
      .orderBy('id')
      .execute();
    return rows.map(({ active_reviews }) => active_reviews);
  }

  async function statusOf(reviewId: number) {
    return db
      .selectFrom('reviews')
      .select(['status', 'void_reason'])
      .where('id', '=', reviewId)
      .executeTakeFirstOrThrow();
  }

  it.each<[string, UpdateUserInput, string]>([
    ['are deactivated', { active: false }, 'user.deactivated'],
    ['get another role', { role: 'admin' }, 'user.updated'],
  ])(
    'are released while pending when they %s, and count once submitted',
    async (_change, input, action) => {
      const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
      const { reviewer, waiting, reviewed, pendingId, submittedId } = await createReviewer(
        admin.organisationId,
      );

      expect((await patchUser(cookie, reviewer.id, input)).status).toBe(200);

      expect(await statusOf(pendingId)).toEqual({
        status: 'void',
        void_reason: 'reviewer_removed',
      });
      expect(await statusOf(submittedId)).toEqual({ status: 'submitted', void_reason: null });
      expect(await takenPlaces([waiting.id, reviewed.id])).toEqual([0, 1]);
      expect(await historyOfOrganisation(db, admin.organisationId)).toMatchObject([
        { action, entity_id: reviewer.id },
        {
          action: 'review.voided',
          actor_user_id: admin.id,
          entity_id: pendingId,
          application_id: waiting.id,
          changes: {
            reviewerId: { from: reviewer.id, to: null },
            status: { from: 'pending', to: 'void' },
            voidReason: { from: null, to: 'reviewer_removed' },
          },
        },
      ]);
    },
  );

  it('stay theirs when only their name changes', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const { reviewer, pendingId } = await createReviewer(admin.organisationId);
    expect((await patchUser(cookie, reviewer.id, { name: 'Amara Okafor' })).status).toBe(200);
    expect(await statusOf(pendingId)).toMatchObject({ status: 'pending' });
  });
});

describe('the last active Admin', () => {
  it.each<[string, UpdateUserInput]>([
    ['demoted', { role: 'officer' }],
    ['deactivated', { active: false }],
  ])("can't be %s", async (_change, input) => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    await createTestUser(db, 'officer', admin.organisationId);
    const formerAdmin = await createTestUser(db, 'admin', admin.organisationId);
    await patchUser(cookie, formerAdmin.id, { active: false });

    const response = await patchUser(cookie, admin.id, input);

    expect(response.status).toBe(409);
    expect(errorOf(response)).toMatchObject({
      code: 'last_admin',
      message: 'This is the only active Admin. Make someone else an Admin first.',
    });
    expect((await getSession(app, cookie)).body).toMatchObject({ role: 'admin' });
  });

  it('can still change their own name', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    expect((await patchUser(cookie, admin.id, { name: 'Helen Ashworth' })).status).toBe(200);
  });

  it('can step down once someone else is an Admin', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    await createTestUser(db, 'admin', admin.organisationId);
    expect((await patchUser(cookie, admin.id, { role: 'officer' })).status).toBe(200);
  });

  it('stays when two Admins demote each other at the same moment', async () => {
    const [first, second] = await createTwoTestApps();
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const otherAdmin = await createTestUser(db, 'admin', admin.organisationId);
    const otherCookie = await signIn(app, otherAdmin.email);

    // Holding the organisation's lock lets both requests pass every check before it.
    const { demotions } = await db.transaction().execute(async (tx) => {
      await tx
        .selectFrom('organisations')
        .select('id')
        .where('id', '=', admin.organisationId)
        .forUpdate()
        .execute();
      const demotions = Promise.all([
        patchUser(cookie, otherAdmin.id, { role: 'officer' }, first.app),
        patchUser(otherCookie, admin.id, { role: 'officer' }, second.app),
      ]);
      await waitUntilOrganisationLockIsWanted(db, admin.organisationId, 2);
      return { demotions };
    });

    expect((await demotions).map(({ status }) => status).sort()).toEqual([200, 409]);
  });
});

describe('without permission', () => {
  it.each(['officer', 'reviewer'] as const)('the role %s gets 403', async (role) => {
    const { cookie, ...user } = await signInNewUser(db, app, role);
    const answers = [
      await getUsers(cookie),
      await postUser(cookie, newUser()),
      await patchUser(cookie, user.id, { role: 'admin' }),
    ];
    expect(answers.map(({ status }) => status)).toEqual([403, 403, 403]);
  });

  it('someone who is not signed in gets 401', async () => {
    expect((await getUsers('')).status).toBe(401);
  });
});
