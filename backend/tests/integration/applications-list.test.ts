import type { ApplicationFilterOptions, ApplicationList, Role } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { createTestApplication } from './support/application-factories.js';
import { createTestUser } from './support/factories.js';
import { openDatabase } from './support/resources.js';
import { fieldsOf } from './support/responses.js';
import { createTestReview, SAMPLE_SCORES } from './support/review-factories.js';
import { createTestRound } from './support/round-factories.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
});

function getList(cookie: string, query: Record<string, string | number> = {}) {
  return request(app).get('/api/applications').query(query).set('Cookie', cookie);
}

async function readList(cookie: string, query: Record<string, string | number> = {}) {
  const response = await getList(cookie, query);
  expect(response.status).toBe(200);
  return response.body as ApplicationList;
}

async function readIds(cookie: string, query: Record<string, string | number>): Promise<number[]> {
  return (await readList(cookie, query)).items.map(({ id }) => id);
}

/** Reads a list to its end, page by page. */
async function readAllIds(cookie: string, query: Record<string, string | number>) {
  const ids: number[] = [];
  let cursor: string | null = null;
  do {
    const page: ApplicationList = await readList(cookie, { ...query, ...(cursor && { cursor }) });
    ids.push(...page.items.map(({ id }) => id));
    cursor = page.nextCursor;
  } while (cursor !== null);
  return ids;
}

describe('the application list', () => {
  it('shows what a row needs', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const { id: roundId } = await createTestRound(db, organisationId, {
      name: 'Autumn 2026',
      currency: 'EUR',
      closesOn: '2026-11-30',
    });
    const { id, officerId } = await createTestApplication(db, organisationId, 'scored', {
      round_id: roundId,
      received_at: new Date('2026-11-30T16:59:59.999Z'),
      applicant_name: 'Riverside Trust',
      project_title: 'Clean water',
      amount_requested_minor: 125_050,
      programme: 'environment',
      priority: 'high',
      final_score: '8.50',
    });

    const list = await readList(cookie);

    expect(list).toEqual({
      items: [
        {
          id,
          round: { id: roundId, name: 'Autumn 2026', currency: 'EUR' },
          state: 'scored',
          processingStatus: 'done',
          receivedAt: '2026-11-30T16:59:59.999Z',
          isLate: false,
          assignedOfficer: { id: officerId, name: 'Test officer' },
          applicantName: 'Riverside Trust',
          projectTitle: 'Clean water',
          amountRequestedMinor: 125_050,
          programme: 'environment',
          priority: 'high',
          finalScore: '8.50',
          updatedAt: expect.any(String) as string,
        },
      ],
      nextCursor: null,
      total: { count: 1, isExact: true },
    });
  });

  it('counts an application as late from the closing moment on', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const round = await createTestRound(db, organisationId, { closesOn: '2026-11-30' });
    await createTestApplication(db, organisationId, 'submitted', {
      round_id: round.id,
      received_at: round.closesAt,
    });
    expect((await readList(cookie)).items[0]?.isLate).toBe(true);
  });

  it('never shows another organisation, not even when asked for its round', async () => {
    const { cookie } = await signInNewUser(db, app, 'officer');
    const stranger = await createTestUser(db);
    const { roundId } = await createTestApplication(db, stranger.organisationId);

    const nothing = { items: [], nextCursor: null, total: { count: 0, isExact: true } };
    expect(await readList(cookie)).toEqual(nothing);
    expect(await readList(cookie, { round: roundId })).toEqual(nothing);
  });

  it('is empty for people who may not see every application', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'reviewer');
    await createTestApplication(db, organisationId, 'in_review');
    expect(await readList(cookie)).toMatchObject({ items: [], total: { count: 0 } });
  });

  it('needs a signed-in user', async () => {
    expect((await getList('')).status).toBe(401);
  });
});

describe('filters', () => {
  it('can be used alone and together', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const health = await createTestApplication(db, organisationId, 'submitted', {
      programme: 'health',
    });
    const education = await createTestApplication(db, organisationId, 'eligibility', {
      programme: 'education',
      round_id: health.roundId,
    });
    const other = await createTestApplication(db, organisationId, 'eligibility', {
      programme: 'health',
    });

    const read = (query: Record<string, string | number>) =>
      readIds(cookie, { direction: 'asc', ...query });

    expect(await read({ round: health.roundId })).toEqual([health.id, education.id]);
    expect(await read({ state: 'eligibility' })).toEqual([education.id, other.id]);
    expect(await read({ programme: 'health' })).toEqual([health.id, other.id]);
    expect(await read({ round: health.roundId, state: 'eligibility' })).toEqual([education.id]);
    expect(await read({ state: 'eligibility', programme: 'health' })).toEqual([other.id]);
  });

  it('finds what someone reviews or has reviewed, but not a review that became void', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const reviewer = await createTestUser(db, 'reviewer', organisationId);
    const other = await createTestUser(db, 'reviewer', organisationId);
    const pending = await createTestApplication(db, organisationId, 'in_review');
    const submitted = await createTestApplication(db, organisationId, 'scored');
    const lost = await createTestApplication(db, organisationId, 'in_review');
    await createTestApplication(db, organisationId, 'in_review');
    await createTestReview(db, pending, reviewer.id);
    await createTestReview(db, submitted, reviewer.id, { scores: SAMPLE_SCORES });
    await createTestReview(db, lost, reviewer.id, { voidReason: 'moved' });
    await createTestReview(db, lost, other.id);

    const query = { reviewer: reviewer.id, direction: 'asc' };
    expect((await readList(cookie, query)).total).toEqual({ count: 2, isExact: true });
    expect(await readIds(cookie, query)).toEqual([pending.id, submitted.id]);
    expect(await readIds(cookie, { ...query, state: 'scored' })).toEqual([submitted.id]);
    expect(await readIds(cookie, { ...query, round: pending.roundId })).toEqual([pending.id]);
    // The one without a score comes last, on a page of its own.
    expect(await readAllIds(cookie, { ...query, sort: 'score', limit: 1 })).toEqual([
      submitted.id,
      pending.id,
    ]);
  });

  it('finds nothing for a reviewer of another organisation', async () => {
    const { cookie } = await signInNewUser(db, app, 'officer');
    const stranger = await createTestUser(db, 'reviewer');
    const application = await createTestApplication(db, stranger.organisationId, 'in_review');
    await createTestReview(db, application, stranger.id);
    expect(await readIds(cookie, { reviewer: stranger.id })).toEqual([]);
  });

  it('takes the dates as whole days in the timezone of the user', async () => {
    const { id: userId, organisationId, cookie } = await signInNewUser(db, app, 'officer');
    await db
      .updateTable('users')
      .set({ timezone: 'America/New_York' })
      .where('id', '=', userId)
      .execute();
    // In winter, a day in New York starts at 05:00 UTC.
    const [, first, last] = await insertReceivedAt(organisationId, [
      '2026-12-10T04:59:59.999Z',
      '2026-12-10T05:00:00.000Z',
      '2026-12-11T04:59:59.999Z',
      '2026-12-11T05:00:00.000Z',
    ]);

    const day = { receivedFrom: '2026-12-10', receivedTo: '2026-12-10', direction: 'asc' };
    expect(await readIds(cookie, day)).toEqual([first, last]);
  });

  it('refuses what is not a filter value', async () => {
    const { cookie } = await signInNewUser(db, app, 'officer');
    const response = await getList(cookie, { state: 'lost', receivedFrom: '2026-02-30' });
    expect(response.status).toBe(422);
    expect(Object.keys(fieldsOf(response) ?? {}).sort()).toEqual(['receivedFrom', 'state']);
  });

  it.each(['0000-01-01', '1999-12-31', '2101-01-01', '9999-12-31'])(
    'refuses the day %s, which can only be a typing mistake',
    async (day) => {
      const { cookie } = await signInNewUser(db, app, 'officer');
      const response = await getList(cookie, { receivedFrom: day, receivedTo: day });
      expect(response.status).toBe(422);
      const message = 'Enter a date between the years 2000 and 2100';
      expect(fieldsOf(response)).toEqual({ receivedFrom: message, receivedTo: message });
    },
  );
});

describe('the filter options', () => {
  function getOptions(cookie: string) {
    return request(app).get('/api/applications/filter-options').set('Cookie', cookie);
  }

  it('are the rounds, and everyone who can give reviews or has given one, by name', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const spring = await createTestRound(db, organisationId, { name: 'Spring' });
    const autumn = await createTestRound(db, organisationId, { name: 'Autumn' });
    const add = async (role: Role, name: string, deactivated_at: Date | null = null) => {
      const { id } = await createTestUser(db, role, organisationId);
      await db.updateTable('users').set({ name, deactivated_at }).where('id', '=', id).execute();
      return { id, name };
    };
    const rita = await add('reviewer', 'Rita');
    const adam = await add('admin', 'Adam');
    const left = await add('reviewer', 'Lena, who left', new Date());
    const promoted = await add('officer', 'Omar, once a reviewer');
    const neverDid = await add('reviewer', 'Nina, who left without a review', new Date());
    const application = await createTestApplication(db, organisationId, 'scored', {
      round_id: spring.id,
    });
    await createTestReview(db, application, left.id, { scores: SAMPLE_SCORES });
    await createTestReview(db, application, promoted.id, { scores: SAMPLE_SCORES });
    await createTestReview(db, application, neverDid.id, { voidReason: 'reviewer_removed' });
    await createTestUser(db, 'reviewer');

    const response = await getOptions(cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      rounds: [
        { id: autumn.id, name: 'Autumn' },
        { id: spring.id, name: 'Spring' },
      ],
      reviewers: [adam, left, promoted, rita],
    } satisfies ApplicationFilterOptions);
  });

  it('are only for people who see every application', async () => {
    const { cookie } = await signInNewUser(db, app, 'reviewer');
    expect((await getOptions(cookie)).status).toBe(403);
  });
});

describe('sorting and paging', () => {
  it('shows the newest first unless asked otherwise', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const [older, newer] = await insertReceivedAt(organisationId, [
      '2026-12-01T10:00:00.000Z',
      '2026-12-02T10:00:00.000Z',
    ]);
    expect(await readIds(cookie, {})).toEqual([newer, older]);
  });

  it('puts applications without a score or amount last, in both directions', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const add = async (state: 'submitted' | 'scored', amount: number | null, score?: string) =>
      (
        await createTestApplication(db, organisationId, state, {
          amount_requested_minor: amount,
          final_score: score,
        })
      ).id;
    const low = await add('scored', 300, '2.50');
    const none = await add('submitted', null);
    const high = await add('scored', 100, '10.00');
    const alsoNone = await add('submitted', null);
    // The same score as another one. The id decides, so that no page repeats or skips a row.
    const alsoHigh = await add('scored', 200, '10.00');

    // Every place where a page can end is tried, also right before and among those without a value.
    for (const limit of [1, 2, 3, 4, 5]) {
      const read = (sort: string, direction: string) =>
        readAllIds(cookie, { sort, direction, limit });
      expect(await read('score', 'desc')).toEqual([alsoHigh, high, low, alsoNone, none]);
      expect(await read('score', 'asc')).toEqual([low, high, alsoHigh, none, alsoNone]);
      expect(await read('amount', 'desc')).toEqual([low, alsoHigh, high, alsoNone, none]);
      expect(await read('amount', 'asc')).toEqual([high, alsoHigh, low, none, alsoNone]);
    }
  });

  it('pages through dates that are the same to the millisecond', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const moment = '2026-12-01T10:00:00.123Z';
    const ids = await insertReceivedAt(organisationId, [moment, moment, moment]);
    await db
      .updateTable('applications')
      .set({ updated_at: new Date(moment) })
      .where('org_id', '=', organisationId)
      .execute();

    for (const sort of ['received', 'updated']) {
      expect(await readAllIds(cookie, { sort, direction: 'asc', limit: 1 })).toEqual(ids);
      expect(await readAllIds(cookie, { sort, direction: 'desc', limit: 1 })).toEqual(
        ids.toReversed(),
      );
    }
  });

  it('refuses a cursor that belongs to another sort order', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    await createTestApplication(db, organisationId, 'scored');
    await createTestApplication(db, organisationId, 'scored');
    const sorts = ['received', 'score', 'amount'];

    for (const from of sorts) {
      const { nextCursor } = await readList(cookie, { sort: from, limit: 1 });
      for (const to of sorts.filter((sort) => sort !== from)) {
        const response = await getList(cookie, { sort: to, cursor: nextCursor ?? '' });
        expect(response.status).toBe(422);
        expect(fieldsOf(response)).toHaveProperty('cursor');
      }
    }
  });
});

describe('the total', () => {
  it('counts what matches the filters, not only what is on the page', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    await createTestApplication(db, organisationId, 'submitted');
    await createTestApplication(db, organisationId, 'submitted');
    await createTestApplication(db, organisationId, 'eligibility');

    const list = await readList(cookie, { state: 'submitted', limit: 1 });

    expect(list.items).toHaveLength(1);
    expect(list.total).toEqual({ count: 2, isExact: true });
  });

  it('stops counting at 10,000', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const { id: roundId } = await createTestRound(db, organisationId);
    const row = { org_id: organisationId, round_id: roundId };
    const insertMany = (count: number) =>
      db.insertInto('applications').values(Array<typeof row>(count).fill(row)).execute();

    await insertMany(10_000);
    expect((await readList(cookie)).total).toEqual({ count: 10_000, isExact: true });
    await insertMany(1);
    expect((await readList(cookie)).total).toEqual({ count: 10_000, isExact: false });
  });
});

/** Adds one application for each moment, and returns their ids in that order. */
async function insertReceivedAt(organisationId: number, moments: string[]): Promise<number[]> {
  const ids: number[] = [];
  for (const moment of moments) {
    const { id } = await createTestApplication(db, organisationId, 'submitted', {
      received_at: new Date(moment),
    });
    ids.push(id);
  }
  return ids;
}
