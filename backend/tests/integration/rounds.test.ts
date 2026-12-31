import type { CreateRoundInput, Round, UpdateRoundInput } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import type { TestUser } from './support/factories.js';
import { historyOfOrganisation } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { errorOf, fieldsOf } from './support/responses.js';
import { createTestRound } from './support/round-factories.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

/** A Friday in winter, when London has the same time as UTC. */
const NOW = new Date('2027-01-15T12:00:00.000Z');

const NEW_ROUND: CreateRoundInput = {
  name: 'Spring 2027',
  budgetMinor: 5_000_000,
  closesOn: '2027-01-31',
  closesTime: '17:00',
};

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp({ clock: () => NOW }));
});

function getRounds(cookie: string) {
  return request(app).get('/api/rounds').set('Cookie', cookie);
}

function postRound(cookie: string, input: Partial<CreateRoundInput>) {
  return request(app).post('/api/rounds').set('Cookie', cookie).send(input);
}

function patchRound(cookie: string, id: number, input: UpdateRoundInput) {
  return request(app).patch(`/api/rounds/${id}`).set('Cookie', cookie).send(input);
}

function changeOrganisation(
  { organisationId }: TestUser,
  settings: { timezone?: string; currency?: string; default_closing_time?: string },
) {
  return db.updateTable('organisations').set(settings).where('id', '=', organisationId).execute();
}

describe('seeing the rounds', () => {
  it('shows only the own organisation, the round that closes last first', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'officer');
    const { organisationId } = user;
    await createTestRound(db, organisationId, { name: 'Closed', closesOn: '2027-01-14' });
    await createTestRound(db, organisationId, { name: 'Last', closesOn: '2027-06-30' });
    await createTestRound(db, organisationId, { name: 'Next', closesOn: '2027-01-31' });
    const stranger = await signInNewUser(db, app, 'admin');
    await createTestRound(db, stranger.organisationId);

    const response = await getRounds(cookie);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject([
      { name: 'Last', isClosed: false },
      { name: 'Next', isClosed: false },
      { name: 'Closed', isClosed: true },
    ]);
  });

  it('counts a round as closed from its closing moment on', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    const { organisationId } = user;
    const closesOn = '2027-01-15';
    await createTestRound(db, organisationId, { closesOn, closesTime: '12:00' });
    await createTestRound(db, organisationId, { closesOn, closesTime: '12:01' });
    expect((await getRounds(cookie)).body).toMatchObject([
      { closesTime: '12:01', isClosed: false },
      { closesTime: '12:00', isClosed: true },
    ]);
  });
});

describe('adding a round', () => {
  it('returns it and writes it to the history', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');

    const response = await postRound(cookie, NEW_ROUND);

    expect(response.status).toBe(201);
    const round = response.body as Round;
    expect(round).toEqual({
      ...NEW_ROUND,
      id: expect.any(Number) as number,
      currency: 'GBP',
      awardedMinor: 0,
      closesAt: '2027-01-31T17:00:00.000Z',
      isClosed: false,
      version: 1,
    });
    expect((await getRounds(cookie)).body).toEqual([round]);
    expect(await historyOfOrganisation(db, user.organisationId)).toEqual([
      expect.objectContaining({
        action: 'round.created',
        actor_user_id: user.id,
        entity_type: 'round',
        entity_id: round.id,
        changes: {
          name: { from: null, to: 'Spring 2027' },
          budgetMinor: { from: null, to: 5_000_000 },
          currency: { from: null, to: 'GBP' },
          closesOn: { from: null, to: '2027-01-31' },
          closesTime: { from: null, to: '17:00' },
        },
      }),
    ]);
  });

  it.each([
    ['in winter', 'Europe/London', '2027-01-31', '2027-01-31T17:00:00.000Z'],
    ['in summer', 'Europe/London', '2027-07-31', '2027-07-31T16:00:00.000Z'],
    ['in New York in winter', 'America/New_York', '2027-01-31', '2027-01-31T22:00:00.000Z'],
    ['in New York in summer', 'America/New_York', '2027-07-31', '2027-07-31T21:00:00.000Z'],
    ['in India', 'Asia/Kolkata', '2027-01-31', '2027-01-31T11:30:00.000Z'],
  ])('closes at 17:00 local time %s', async (_case, timezone, closesOn, closesAt) => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    await changeOrganisation(user, { timezone });
    const response = await postRound(cookie, { ...NEW_ROUND, closesOn });
    expect(response.body).toMatchObject({ closesOn, closesTime: '17:00', closesAt });
  });

  it("uses the organisation's currency, and its closing time if none is given", async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    await changeOrganisation(user, { currency: 'EUR', default_closing_time: '12:30' });
    const response = await postRound(cookie, { ...NEW_ROUND, closesTime: undefined });
    expect(response.body).toMatchObject({
      currency: 'EUR',
      closesTime: '12:30',
      closesAt: '2027-01-31T12:30:00.000Z',
    });
  });

  it('refuses a closing moment that is not in the future', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    const today = { ...NEW_ROUND, closesOn: '2027-01-15' };

    const refused = await postRound(cookie, { ...today, closesTime: '12:00' });

    expect(refused.status).toBe(422);
    expect(fieldsOf(refused)).toEqual({ closesOn: 'Choose a closing date and time in the future' });
    expect(await historyOfOrganisation(db, user.organisationId)).toEqual([]);
    expect((await postRound(cookie, { ...today, closesTime: '12:01' })).status).toBe(201);
  });

  it('refuses a year that can only be a typing mistake', async () => {
    const { cookie } = await signInNewUser(db, app, 'admin');
    const response = await postRound(cookie, { ...NEW_ROUND, closesOn: '9999-12-31' });
    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual({
      closesOn: 'Enter a date between the years 2000 and 2100',
    });
  });

  it('names every invalid value', async () => {
    const { cookie } = await signInNewUser(db, app, 'admin');
    const response = await postRound(cookie, { budgetMinor: 0, closesOn: '', closesTime: '25:00' });
    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual({
      name: 'This value is required',
      budgetMinor: 'Enter an amount above 0',
      closesOn: 'Enter a date',
      closesTime: 'Enter a time, such as 17:00',
    });
  });
});

describe('changing a round', () => {
  it('returns the new version and writes only what changed to the history', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    const { id } = await createTestRound(db, user.organisationId, { name: 'Sprng' });

    const response = await patchRound(cookie, id, {
      version: 1,
      name: 'Spring',
      budgetMinor: 10_000_000,
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id, name: 'Spring', version: 2 });
    expect((await getRounds(cookie)).body).toEqual([response.body]);
    expect(await historyOfOrganisation(db, user.organisationId)).toEqual([
      expect.objectContaining({
        action: 'round.updated',
        actor_user_id: user.id,
        entity_type: 'round',
        entity_id: id,
        changes: { name: { from: 'Sprng', to: 'Spring' } },
      }),
    ]);
  });

  it('keeps the version when everything stays the same', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    const { id, name } = await createTestRound(db, user.organisationId);
    expect((await patchRound(cookie, id, { version: 1, name })).body).toMatchObject({ version: 1 });
    expect(await historyOfOrganisation(db, user.organisationId)).toEqual([]);
  });

  it('refuses a version that is out of date', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    const { id } = await createTestRound(db, user.organisationId);
    await patchRound(cookie, id, { version: 1, name: 'First' });

    const response = await patchRound(cookie, id, { version: 1, name: 'Second' });

    expect(response.status).toBe(409);
    expect(errorOf(response).code).toBe('stale_version');
    expect((await getRounds(cookie)).body).toMatchObject([{ name: 'First', version: 2 }]);
  });

  it('keeps the date when only the time changes, and the other way round', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    const { id } = await createTestRound(db, user.organisationId, { closesOn: '2027-01-31' });

    expect((await patchRound(cookie, id, { version: 1, closesTime: '09:30' })).body).toMatchObject({
      closesOn: '2027-01-31',
      closesTime: '09:30',
      closesAt: '2027-01-31T09:30:00.000Z',
    });
    expect(
      (await patchRound(cookie, id, { version: 2, closesOn: '2027-07-31' })).body,
    ).toMatchObject({
      closesOn: '2027-07-31',
      closesTime: '09:30',
      closesAt: '2027-07-31T08:30:00.000Z',
    });
  });

  it('allows a new name, budget or later closing time after it has closed', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    const { id } = await createTestRound(db, user.organisationId, { closesOn: '2027-01-14' });

    const renamed = await patchRound(cookie, id, {
      version: 1,
      name: 'Winter',
      budgetMinor: 20_000_000,
      closesOn: '2027-01-14',
      closesTime: '17:00',
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ name: 'Winter', isClosed: true });

    const movedInThePast = await patchRound(cookie, id, { version: 2, closesTime: '18:00' });
    expect(movedInThePast.status).toBe(422);
    expect(fieldsOf(movedInThePast)).toHaveProperty('closesOn');

    const reopened = await patchRound(cookie, id, { version: 2, closesOn: '2027-01-15' });
    expect(reopened.body).toMatchObject({ isClosed: false, version: 3 });
  });

  it('refuses to move an open round to a day that has passed', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    const { id } = await createTestRound(db, user.organisationId, { closesOn: '2027-01-31' });

    const response = await patchRound(cookie, id, { version: 1, closesOn: '2027-01-14' });

    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual({
      closesOn: 'Choose a closing date and time in the future',
    });
    expect((await getRounds(cookie)).body).toMatchObject([{ closesOn: '2027-01-31', version: 1 }]);
  });

  it('refuses a budget below what has been awarded', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    const { id } = await createTestRound(db, user.organisationId, { budgetMinor: 3_000_000 });
    await db
      .updateTable('funding_rounds')
      .set({ awarded_minor: 2_400_000 })
      .where('id', '=', id)
      .execute();

    const refused = await patchRound(cookie, id, { version: 1, budgetMinor: 2_399_999 });

    expect(refused.status).toBe(422);
    expect(fieldsOf(refused)).toEqual({
      budgetMinor: "The budget can't be less than the £24,000.00 already awarded",
    });
    const allowed = await patchRound(cookie, id, { version: 1, budgetMinor: 2_400_000 });
    expect(allowed.body).toMatchObject({ budgetMinor: 2_400_000, awardedMinor: 2_400_000 });
  });

  it("answers 404 for another organisation's round, and changes nothing", async () => {
    const { cookie } = await signInNewUser(db, app, 'admin');
    const { cookie: strangerCookie, ...stranger } = await signInNewUser(db, app, 'admin');
    const { id } = await createTestRound(db, stranger.organisationId);

    expect((await patchRound(cookie, id, { version: 1, name: 'Mine' })).status).toBe(404);

    expect((await getRounds(strangerCookie)).body).toMatchObject([
      { name: 'Test round', version: 1 },
    ]);
  });
});

describe('without permission', () => {
  it('an Officer sees the rounds but gets 403 for changing them', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'officer');
    const { id } = await createTestRound(db, user.organisationId);
    expect((await getRounds(cookie)).status).toBe(200);
    expect((await postRound(cookie, NEW_ROUND)).status).toBe(403);
    expect((await patchRound(cookie, id, { version: 1, name: 'Mine' })).status).toBe(403);
  });

  it('a Reviewer gets 403 for seeing them', async () => {
    const { cookie } = await signInNewUser(db, app, 'reviewer');
    expect((await getRounds(cookie)).status).toBe(403);
  });

  it('someone who is not signed in gets 401', async () => {
    expect((await getRounds('')).status).toBe(401);
  });
});
