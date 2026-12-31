import type { Applicant, CreateApplicantInput, Page, UpdateApplicantInput } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateApplicant } from '../../src/features/applicants/applicants.repository.js';
import type { Database } from '../../src/infrastructure/database.js';
import { encodeCursor } from '../../src/infrastructure/keyset.js';
import { waitUntilApplicantLockIsWanted } from './support/blocked-queries.js';
import { historyOfOrganisation } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { errorOf } from './support/responses.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
});

function getApplicants(cookie: string, query: Record<string, string | number> = {}) {
  return request(app).get('/api/applicants').query(query).set('Cookie', cookie);
}

function getApplicant(cookie: string, id: number) {
  return request(app).get(`/api/applicants/${id}`).set('Cookie', cookie);
}

function postApplicant(cookie: string, body: object) {
  return request(app).post('/api/applicants').set('Cookie', cookie).send(body);
}

function patchApplicant(cookie: string, id: number, body: UpdateApplicantInput) {
  return request(app).patch(`/api/applicants/${id}`).set('Cookie', cookie).send(body);
}

async function createApplicant(
  cookie: string,
  input: Partial<CreateApplicantInput> = {},
): Promise<Applicant> {
  const response = await postApplicant(cookie, {
    name: 'Reading Trust',
    type: 'charity',
    ...input,
  });
  expect(response.status).toBe(201);
  return response.body as Applicant;
}

async function listNames(cookie: string, query: Record<string, string | number> = {}) {
  const response = await getApplicants(cookie, query);
  expect(response.status).toBe(200);
  return (response.body as Page<Applicant>).items.map(({ name }) => name);
}

describe('adding an applicant', () => {
  it('returns it and writes it to the history', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'officer');

    const response = await postApplicant(cookie, { name: '  Reading Trust ', type: 'school' });

    expect(response.status).toBe(201);
    const applicant = response.body as Applicant;
    expect(applicant).toEqual({
      id: expect.any(Number) as number,
      name: 'Reading Trust',
      type: 'school',
      bankAccount: null,
      version: 1,
    });
    expect((await getApplicants(cookie)).body).toEqual({ items: [applicant], nextCursor: null });
    expect(await historyOfOrganisation(db, user.organisationId)).toMatchObject([
      {
        actor_user_id: user.id,
        action: 'applicant.created',
        entity_type: 'applicant',
        entity_id: applicant.id,
        changes: {
          name: { from: null, to: 'Reading Trust' },
          type: { from: null, to: 'school' },
        },
        request_id: response.get('X-Request-Id'),
      },
    ]);
  });

  it('needs a name and a known type', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'officer');
    const response = await postApplicant(cookie, { name: ' ', type: 'company' });
    expect(response.status).toBe(422);
    expect(errorOf(response).details).toEqual({
      fields: { name: 'Enter a name', type: 'Choose a type' },
    });
    expect(await historyOfOrganisation(db, user.organisationId)).toEqual([]);
  });

  it.each([
    ['half of a two-part character', 'Reading \ud83c'],
    ['a character that nobody can see', 'Reading\u0000Trust'],
  ])('refuses a name with %s', async (_what, name) => {
    const { cookie } = await signInNewUser(db, app, 'officer');
    const response = await postApplicant(cookie, { name, type: 'charity' });
    expect(response.status).toBe(422);
    expect(errorOf(response).details).toEqual({
      fields: { name: "Remove the characters that can't be shown" },
    });
  });
});

describe('one applicant', () => {
  it('can be loaded again, as it is now', async () => {
    const { cookie } = await signInNewUser(db, app, 'officer');
    const applicant = await createApplicant(cookie);
    await patchApplicant(cookie, applicant.id, { version: 1, name: 'Renamed' });

    const response = await getApplicant(cookie, applicant.id);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ...applicant, name: 'Renamed', version: 2 });
  });

  it('has to exist', async () => {
    const { cookie } = await signInNewUser(db, app, 'officer');
    expect((await getApplicant(cookie, 999_999_999)).status).toBe(404);
  });
});

describe('changing an applicant', () => {
  it('changes only what was sent and writes that to the history', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'officer');
    const applicant = await createApplicant(cookie, { name: 'Reading Trust', type: 'charity' });

    const response = await patchApplicant(cookie, applicant.id, { version: 1, type: 'school' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ...applicant, type: 'school', version: 2 });
    expect((await historyOfOrganisation(db, user.organisationId)).at(-1)).toMatchObject({
      actor_user_id: user.id,
      action: 'applicant.updated',
      entity_type: 'applicant',
      entity_id: applicant.id,
      changes: { type: { from: 'charity', to: 'school' } },
      request_id: response.get('X-Request-Id'),
    });
  });

  it('does nothing when the values stay the same', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'officer');
    const applicant = await createApplicant(cookie);
    const { id, name, type, version } = applicant;

    const response = await patchApplicant(cookie, id, { version, name, type });

    expect(response.status).toBe(200);
    expect(response.body).toEqual(applicant);
    expect(await historyOfOrganisation(db, user.organisationId)).toHaveLength(1);
  });

  it('refuses to overwrite a change that the person has not seen', async () => {
    const { cookie } = await signInNewUser(db, app, 'officer');
    const { id, version } = await createApplicant(cookie);
    await patchApplicant(cookie, id, { version, name: 'First' });

    const response = await patchApplicant(cookie, id, { version, name: 'Second' });

    expect(response.status).toBe(409);
    expect(errorOf(response).code).toBe('stale_version');
    expect(await listNames(cookie)).toEqual(['First']);
  });

  it('refuses it too when the other change is only just being saved', async () => {
    const { cookie, ...user } = await signInNewUser(db, app, 'officer');
    const { id, version } = await createApplicant(cookie);

    // An unfinished change by someone else, which this one has to wait for.
    const { patching } = await db.transaction().execute(async (tx) => {
      await updateApplicant(tx, user.organisationId, id, { name: 'First' });
      const patching = patchApplicant(cookie, id, { version, name: 'Second' }).then(
        (response) => response,
      );
      await waitUntilApplicantLockIsWanted(db, id);
      return { patching };
    });

    expect((await patching).status).toBe(409);
    expect(await listNames(cookie)).toEqual(['First']);
  });
});

describe('the list', () => {
  it('is sorted by name and finds part of one, whatever its capitals and accents', async () => {
    const { cookie } = await signInNewUser(db, app, 'officer');
    for (const name of ['Oak School', 'café Zürich', 'Arts for All']) {
      await createApplicant(cookie, { name });
    }
    expect(await listNames(cookie)).toEqual(['Arts for All', 'café Zürich', 'Oak School']);
    expect(await listNames(cookie, { search: ' CAFE ZUR' })).toEqual(['café Zürich']);
    expect(await listNames(cookie, { search: 'nobody' })).toEqual([]);
  });

  it.each(['100%', 'a_b', 'a\\b'])('finds %s as it is written, not as a pattern', async (name) => {
    const { cookie } = await signInNewUser(db, app, 'officer');
    await createApplicant(cookie, { name });
    await createApplicant(cookie, { name: '100 axb a\\\\b' });
    expect(await listNames(cookie, { search: name })).toEqual([name]);
  });

  it('shows every applicant exactly once across pages, even with equal names', async () => {
    const { cookie } = await signInNewUser(db, app, 'officer');
    // For the database the first three are the same name.
    for (const name of ['Café', 'cafe', 'CAFE', 'Bakery', 'Dairy']) {
      await createApplicant(cookie, { name });
    }

    const pages: string[][] = [];
    let cursor: string | null = null;
    do {
      const response = await getApplicants(cookie, { limit: 2, ...(cursor && { cursor }) });
      const page = response.body as Page<Applicant>;
      pages.push(page.items.map(({ name }) => name));
      cursor = page.nextCursor;
    } while (cursor !== null);

    expect(pages).toEqual([['Bakery', 'Café'], ['cafe', 'CAFE'], ['Dairy']]);
  });

  it('can continue after the longest name in any script', async () => {
    const { cookie } = await signInNewUser(db, app, 'officer');
    const longest = 'अ'.repeat(200);
    await createApplicant(cookie, { name: longest });
    await createApplicant(cookie, { name: longest });

    const first = (await getApplicants(cookie, { limit: 1 })).body as Page<Applicant>;

    expect(await listNames(cookie, { limit: 1, cursor: first.nextCursor ?? '' })).toEqual([
      longest,
    ]);
  });

  it('refuses a cursor that is not ours, and copes with one from another list', async () => {
    const { cookie } = await signInNewUser(db, app, 'officer');
    expect((await getApplicants(cookie, { cursor: 'nonsense' })).status).toBe(422);
    const fromAnotherList = encodeCursor({ value: null, id: 1 });
    expect((await getApplicants(cookie, { cursor: fromAnotherList })).status).toBe(200);
  });
});

describe('who may see and change applicants', () => {
  it('nobody from another organisation', async () => {
    const [owner, stranger] = [
      await signInNewUser(db, app, 'officer'),
      await signInNewUser(db, app, 'admin'),
    ];
    const { id, version } = await createApplicant(owner.cookie, { name: 'Private' });

    expect(await listNames(stranger.cookie)).toEqual([]);
    expect(await listNames(stranger.cookie, { search: 'Private' })).toEqual([]);
    const response = await patchApplicant(stranger.cookie, id, { version, name: 'Taken' });
    expect(response.status).toBe(404);
    expect((await getApplicant(stranger.cookie, id)).status).toBe(404);
    expect(await listNames(owner.cookie)).toEqual(['Private']);
  });

  it('no Reviewer', async () => {
    const { cookie } = await signInNewUser(db, app, 'reviewer');
    const responses = [
      await getApplicants(cookie),
      await getApplicant(cookie, 1),
      await postApplicant(cookie, { name: 'Mine', type: 'charity' }),
      await patchApplicant(cookie, 1, { version: 1, name: 'Mine' }),
    ];
    expect(responses.map(({ status }) => status)).toEqual([403, 403, 403, 403]);
  });

  it('nobody who is not signed in', async () => {
    expect((await getApplicants('')).status).toBe(401);
  });
});
