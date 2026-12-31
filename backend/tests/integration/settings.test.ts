import type { Round, UpdateRoundInput, UpdateSettingsInput } from '@heron/shared';
import type { Express } from 'express';
import request, { type Response, type Test } from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { waitUntilOrganisationLockIsWanted } from './support/blocked-queries.js';
import { historyOfOrganisation } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { errorOf } from './support/responses.js';
import { createTestRound } from './support/round-factories.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

/** A Friday in winter, when London has the same time as UTC. */
const NOW = new Date('2027-01-15T12:00:00.000Z');

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp({ clock: () => NOW }));
});

function getSettings(cookie: string) {
  return request(app).get('/api/settings').set('Cookie', cookie);
}

function patchSettings(cookie: string, input: UpdateSettingsInput) {
  return request(app).patch('/api/settings').set('Cookie', cookie).send(input);
}

function postRound(cookie: string, name: string) {
  return request(app)
    .post('/api/rounds')
    .set('Cookie', cookie)
    .send({ name, budgetMinor: 5_000_000, closesOn: '2027-03-01' });
}

function patchRound(cookie: string, id: number, input: UpdateRoundInput) {
  return request(app).patch(`/api/rounds/${id}`).set('Cookie', cookie).send(input);
}

async function listRounds(cookie: string): Promise<Round[]> {
  return (await request(app).get('/api/rounds').set('Cookie', cookie)).body as Round[];
}

describe('changing the settings', () => {
  it('returns the new version and writes what changed to the history', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    const { cookie: strangerCookie, ...stranger } = await signInNewUser(db, app, 'admin');

    const response = await patchSettings(cookie, {
      version: 1,
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      defaultClosingTime: '17:00',
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      name: expect.stringContaining('Test organisation') as string,
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      defaultClosingTime: '17:00',
      version: 2,
    });
    expect((await getSettings(cookie)).body).toEqual(response.body);
    expect(await historyOfOrganisation(db, user.organisationId)).toEqual([
      expect.objectContaining({
        action: 'settings.updated',
        actor_user_id: user.id,
        entity_type: 'organisation',
        entity_id: user.organisationId,
        changes: {
          timezone: { from: 'Europe/London', to: 'Asia/Kolkata' },
          currency: { from: 'GBP', to: 'INR' },
        },
      }),
    ]);

    expect((await getSettings(strangerCookie)).body).toMatchObject({ currency: 'GBP', version: 1 });
    expect(await historyOfOrganisation(db, stranger.organisationId)).toEqual([]);
  });

  it('keeps the version when everything stays the same', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    const response = await patchSettings(cookie, { version: 1, currency: 'GBP' });
    expect(response.body).toMatchObject({ version: 1 });
    expect(await historyOfOrganisation(db, user.organisationId)).toEqual([]);
  });

  it('refuses a version that is out of date', async () => {
    const { cookie } = await signInNewUser(db, app, 'admin');
    await patchSettings(cookie, { version: 1, currency: 'EUR' });

    const response = await patchSettings(cookie, { version: 1, currency: 'USD' });

    expect(response.status).toBe(409);
    expect(errorOf(response).code).toBe('stale_version');
    expect((await getSettings(cookie)).body).toMatchObject({ currency: 'EUR', version: 2 });
  });

  it('changes the currency and closing time of new rounds only', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    await createTestRound(db, user.organisationId, { name: 'Existing' });

    await patchSettings(cookie, { version: 1, currency: 'EUR', defaultClosingTime: '12:30' });
    await postRound(cookie, 'New');

    expect(await listRounds(cookie)).toMatchObject([
      { name: 'Existing', currency: 'GBP', closesTime: '17:00' },
      { name: 'New', currency: 'EUR', closesTime: '12:30' },
    ]);
  });
});

describe('changing the timezone', () => {
  it('keeps the local closing time of open rounds, and leaves closed ones alone', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    const { cookie: strangerCookie, ...stranger } = await signInNewUser(db, app, 'admin');
    const { organisationId } = user;
    await createTestRound(db, organisationId, { name: 'Summer', closesOn: '2027-07-31' });
    await createTestRound(db, organisationId, { name: 'Winter', closesOn: '2027-01-31' });
    await createTestRound(db, organisationId, { name: 'Closed', closesOn: '2027-01-14' });
    await createTestRound(db, stranger.organisationId, { closesOn: '2027-01-31' });

    const response = await patchSettings(cookie, { version: 1, timezone: 'America/New_York' });

    expect(response.status).toBe(200);
    expect(await listRounds(cookie)).toMatchObject([
      { name: 'Summer', closesTime: '17:00', closesAt: '2027-07-31T21:00:00.000Z', version: 2 },
      { name: 'Winter', closesTime: '17:00', closesAt: '2027-01-31T22:00:00.000Z', version: 2 },
      { name: 'Closed', closesTime: '17:00', closesAt: '2027-01-14T17:00:00.000Z', version: 1 },
    ]);
    expect(await listRounds(strangerCookie)).toMatchObject([
      { closesAt: '2027-01-31T17:00:00.000Z', version: 1 },
    ]);
  });

  it('refuses everything if an open round would then be closed', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    const { organisationId } = user;
    await createTestRound(db, organisationId, { name: 'Later', closesOn: '2027-01-31' });
    // 17:00 in India was half an hour ago.
    await createTestRound(db, organisationId, { name: 'Today', closesOn: '2027-01-15' });
    const roundsBefore = await listRounds(cookie);

    const response = await patchSettings(cookie, {
      version: 1,
      timezone: 'Asia/Kolkata',
      currency: 'INR',
    });

    expect(response.status).toBe(422);
    expect(errorOf(response).details).toEqual({
      fields: {
        timezone:
          'In this timezone, the round "Today" would already be closed. Change its closing time first',
      },
    });
    expect(await listRounds(cookie)).toEqual(roundsBefore);
    expect((await getSettings(cookie)).body).toMatchObject({
      timezone: 'Europe/London',
      version: 1,
    });
    expect(await historyOfOrganisation(db, user.organisationId)).toEqual([]);
  });

  it('is used the next time that a round gets a new closing time', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'admin');
    const { id } = await createTestRound(db, user.organisationId, { closesOn: '2027-01-14' });
    await patchSettings(cookie, { version: 1, timezone: 'America/New_York' });

    const response = await patchRound(cookie, id, { version: 1, closesOn: '2027-01-31' });

    expect(response.body).toMatchObject({
      closesTime: '17:00',
      closesAt: '2027-01-31T22:00:00.000Z',
    });
  });

  /** Sends a request while a change of the timezone isn't finished, and returns its answer. */
  async function sendDuringChange(organisationId: number, send: () => Test): Promise<Response> {
    const { answer } = await db.transaction().execute(async (tx) => {
      await tx
        .updateTable('organisations')
        .set({ timezone: 'America/New_York' })
        .where('id', '=', organisationId)
        .execute();
      const answer = send().then((response) => response);
      await waitUntilOrganisationLockIsWanted(db, organisationId);
      return { answer };
    });
    return answer;
  }

  it('also reaches a round that is added at the same moment', async () => {
    const { cookie, organisationId } = await signInNewUser(db, app, 'admin');

    const response = await sendDuringChange(organisationId, () => postRound(cookie, 'New'));

    expect(response.body).toMatchObject({ closesAt: '2027-03-01T22:00:00.000Z' });
  });

  it('also reaches a round that gets a new closing time at the same moment', async () => {
    const { cookie, organisationId } = await signInNewUser(db, app, 'admin');
    const { id } = await createTestRound(db, organisationId);

    const response = await sendDuringChange(organisationId, () =>
      patchRound(cookie, id, { version: 1, closesOn: '2027-03-01' }),
    );

    expect(response.body).toMatchObject({ closesAt: '2027-03-01T22:00:00.000Z' });
  });
});

it('refuses settings that do not exist', async () => {
  const { cookie } = await signInNewUser(db, app, 'admin');
  const response = await request(app)
    .patch('/api/settings')
    .set('Cookie', cookie)
    .send({ version: 1, timezone: 'Mars/Base', currency: 'JPY', defaultClosingTime: '5 pm' });
  expect(response.status).toBe(422);
  expect(errorOf(response).details).toEqual({
    fields: {
      timezone: 'Choose a timezone from the list',
      currency: 'Choose a currency from the list',
      defaultClosingTime: 'Enter a time, such as 17:00',
    },
  });
});

describe('without permission', () => {
  it.each(['officer', 'reviewer'] as const)('the role %s gets 403', async (role) => {
    const { cookie } = await signInNewUser(db, app, role);
    expect((await getSettings(cookie)).status).toBe(403);
    expect((await patchSettings(cookie, { version: 1, currency: 'EUR' })).status).toBe(403);
  });

  it('someone who is not signed in gets 401', async () => {
    expect((await getSettings('')).status).toBe(401);
  });
});
