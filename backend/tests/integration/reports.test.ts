import type {
  BudgetReport,
  DecisionTimeReport,
  PendingReviewsReport,
  Ranking,
  Round,
} from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  couldStillReview,
  meetsCondition,
  personWith,
} from '../../src/features/reviews/review-eligibility.js';
import type { Database } from '../../src/infrastructure/database.js';
import {
  createTestApplication,
  insertTestApplicant,
  type TestApplication,
} from './support/application-factories.js';
import { createTestUser } from './support/factories.js';
import { openDatabase } from './support/resources.js';
import { fieldsOf, refusalOf } from './support/responses.js';
import {
  createTestConflict,
  createTestReview,
  createWaitingApplication,
  SAMPLE_SCORES,
} from './support/review-factories.js';
import { createTestRound } from './support/round-factories.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
});

type Query = Record<string, string | number>;

function getReport(cookie: string, name: string, query: Query = {}) {
  return request(app).get(`/api/reports/${name}`).query(query).set('Cookie', cookie);
}

async function readReport<Report>(cookie: string, name: string, query: Query = {}) {
  const response = await getReport(cookie, name, query);
  expect(response.status).toBe(200);
  return response.body as Report;
}

/** Adds applications to one new round, each with one of these final scores. */
async function createScoredRound(organisationId: number, scores: readonly string[]) {
  const { id: roundId } = await createTestRound(db, organisationId, { name: 'Spring 2027' });
  const applications: TestApplication[] = [];
  for (const final_score of scores) {
    const chosen = { round_id: roundId, final_score };
    applications.push(await createTestApplication(db, organisationId, 'scored', chosen));
  }
  return { roundId, applications };
}

describe('the ranking of a round', () => {
  it('gives equal scores the same rank, also when they are on different pages', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const scores = ['6.00', '8.00', '10.00', '8.00', '8.00', '7.50'];
    const { roundId } = await createScoredRound(organisationId, scores);

    const ranked: string[] = [];
    let cursor: string | null = null;
    do {
      const query: Query = { round: roundId, limit: 2, ...(cursor && { cursor }) };
      const page: Ranking = await readReport<Ranking>(cookie, 'ranking', query);
      expect(page).toMatchObject({ total: 6, leftOut: 0, round: { name: 'Spring 2027' } });
      ranked.push(...page.items.map(({ rank, finalScore }) => `${rank}: ${finalScore}`));
      cursor = page.nextCursor;
    } while (cursor !== null);

    expect(ranked).toEqual(['1: 10.00', '2: 8.00', '2: 8.00', '2: 8.00', '5: 7.50', '6: 6.00']);
  });

  it('keeps applications that have been decided since, with what they were awarded', async () => {
    const { organisationId, id: reviewerId, cookie } = await signInNewUser(db, app, 'admin');
    const { roundId } = await createScoredRound(organisationId, ['9.00']);
    const awarded = await createTestApplication(db, organisationId, 'disbursed', {
      round_id: roundId,
      final_score: '8.00',
      applicant_name: 'Riverside Trust',
      project_title: 'Clean water',
      programme: 'environment',
      amount_requested_minor: 125_050,
      awarded_minor: 100_000,
    });
    await createTestReview(db, awarded, reviewerId, { scores: SAMPLE_SCORES });
    await createTestApplication(db, organisationId, 'declined', {
      round_id: roundId,
      final_score: '2.00',
    });

    const { items } = await readReport<Ranking>(cookie, 'ranking', { round: roundId });

    expect(items.map(({ state }) => state)).toEqual(['scored', 'disbursed', 'declined']);
    expect(items[1]).toEqual({
      rank: 2,
      id: awarded.id,
      applicantName: 'Riverside Trust',
      projectTitle: 'Clean water',
      programme: 'environment',
      state: 'disbursed',
      finalScore: '8.00',
      reviews: 1,
      amountRequestedMinor: 125_050,
      awardedMinor: 100_000,
    });
  });

  it('leaves out what an Admin has a conflict with, but counts it for the ranks', async () => {
    const { organisationId, id: userId, cookie } = await signInNewUser(db, app, 'admin');
    const colleague = await signInNewUser(db, app, 'admin', organisationId);
    const { roundId } = await createScoredRound(organisationId, ['7.00', '5.00']);
    const applicantId = await insertTestApplicant(db, organisationId);
    for (const final_score of ['9.00', '8.00', '6.00']) {
      await createTestApplication(db, organisationId, 'scored', {
        round_id: roundId,
        applicant_id: applicantId,
        final_score,
      });
    }
    await createTestConflict(db, organisationId, { userId, applicantId });

    const query = { round: roundId, limit: 1 };
    const first = await readReport<Ranking>(cookie, 'ranking', query);
    expect(first).toMatchObject({ items: [{ rank: 3, finalScore: '7.00' }], total: 5, leftOut: 3 });
    const second = await readReport<Ranking>(cookie, 'ranking', {
      ...query,
      cursor: first.nextCursor ?? '',
    });
    expect(second).toMatchObject({ items: [{ rank: 5, finalScore: '5.00' }], nextCursor: null });

    const all = await readReport<Ranking>(colleague.cookie, 'ranking', { round: roundId });
    expect(all.items.map(({ rank }) => rank)).toEqual([1, 2, 3, 4, 5]);
    expect(all.leftOut).toBe(0);
  });

  it('never shows the score of an application that this Admin could still review', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const { id: reviewerId } = await createTestUser(db, 'admin', organisationId);
    const { roundId, applications } = await createScoredRound(organisationId, ['7.00']);
    const chosen = { round_id: roundId, review_group: 'admins', active_reviews: 1 } as const;
    const waiting = await createWaitingApplication(db, organisationId, chosen);
    await createTestReview(db, waiting, reviewerId, { scores: SAMPLE_SCORES });
    const condition = couldStillReview(personWith({ userId: admin.id, role: 'admin' }));
    expect(await meetsCondition(db, organisationId, waiting.id, condition)).toBe(true);

    const { items } = await readReport<Ranking>(admin.cookie, 'ranking', { round: roundId });

    expect(items.map(({ id }) => id)).toEqual(applications.map(({ id }) => id));
    for (const { id } of items) {
      expect(await meetsCondition(db, organisationId, id, condition)).toBe(false);
    }
  });

  it("covers applications received on days by the organisation's clock", async () => {
    const { organisationId, id: userId, cookie } = await signInNewUser(db, app, 'admin');
    // Their own clock must not matter: two Admins would see different reports.
    await db
      .updateTable('users')
      .set({ timezone: 'Asia/Tokyo' })
      .where('id', '=', userId)
      .execute();
    const { roundId } = await createScoredRound(organisationId, []);
    // In London, 1 July 2026 starts at 23:00 UTC on the day before.
    const moments = {
      '1.00': '2026-06-30T22:59:59.999Z',
      '2.00': '2026-06-30T23:00:00.000Z',
      '3.00': '2026-07-02T22:59:59.999Z',
      '4.00': '2026-07-02T23:00:00.000Z',
    };
    for (const [final_score, receivedAt] of Object.entries(moments)) {
      await createTestApplication(db, organisationId, 'scored', {
        round_id: roundId,
        final_score,
        received_at: new Date(receivedAt),
      });
    }

    const { items, total } = await readReport<Ranking>(cookie, 'ranking', {
      round: roundId,
      from: '2026-07-01',
      to: '2026-07-02',
    });

    expect(items.map(({ finalScore }) => finalScore)).toEqual(['3.00', '2.00']);
    expect(total).toBe(2);
  });

  it('needs a round of the own organisation, and a cursor of its own', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const stranger = await createTestUser(db);
    const theirs = await createScoredRound(stranger.organisationId, ['9.00']);
    const { roundId } = await createScoredRound(organisationId, ['9.00']);

    expect(refusalOf(await getReport(cookie, 'ranking', { round: theirs.roundId }))).toBe(
      '404 not_found',
    );
    expect(fieldsOf(await getReport(cookie, 'ranking'))).toEqual({ round: 'Choose a round' });
    const cursor = Buffer.from('{"value":"7.50","id":1}').toString('base64url');
    expect(fieldsOf(await getReport(cookie, 'ranking', { round: roundId, cursor }))).toHaveProperty(
      'cursor',
    );
  });
});

describe('the budget report', () => {
  it('adds up to what each round says it has awarded', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const spring = await createTestRound(db, organisationId, {
      name: 'Spring',
      budgetMinor: 900_000,
      closesOn: '2099-03-01',
    });
    await createTestRound(db, organisationId, { name: 'Winter', closesOn: '2099-01-01' });
    const award = (state: 'awarded' | 'disbursed', programme: 'health' | 'education') =>
      createTestApplication(db, organisationId, state, {
        round_id: spring.id,
        programme,
        amount_requested_minor: 100_000,
      });
    await award('awarded', 'health');
    await award('disbursed', 'health');
    await award('disbursed', 'education');
    await createTestApplication(db, organisationId, 'scored', { round_id: spring.id });

    const report = await readReport<BudgetReport>(cookie, 'budget');

    expect(report).toEqual([
      {
        round: { id: spring.id, name: 'Spring', currency: 'GBP' },
        budgetMinor: 900_000,
        awardedMinor: 300_000,
        disbursedMinor: 200_000,
        programmes: [
          { programme: 'education', awardedMinor: 100_000, disbursedMinor: 100_000 },
          { programme: 'health', awardedMinor: 200_000, disbursedMinor: 100_000 },
        ],
      },
      expect.objectContaining({ awardedMinor: 0, disbursedMinor: 0, programmes: [] }),
    ]);
    const rounds = (await request(app).get('/api/rounds').set('Cookie', cookie)).body as Round[];
    expect(report.map(({ awardedMinor }) => awardedMinor)).toEqual(
      rounds.map(({ awardedMinor }) => awardedMinor),
    );
  });

  it('counts awards by the day they were made', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    for (const decidedAt of ['2026-11-30T23:59:59.999Z', '2026-12-01T00:00:00.000Z']) {
      await createTestApplication(db, organisationId, 'awarded', {
        decided_at: new Date(decidedAt),
        received_at: new Date('2026-11-01T10:00:00.000Z'),
      });
    }

    const awarded = async (period: Query) => {
      const report = await readReport<BudgetReport>(cookie, 'budget', period);
      return report.reduce((sum, { awardedMinor }) => sum + awardedMinor, 0);
    };

    expect(await awarded({})).toBe(1_000_000);
    expect(await awarded({ from: '2026-12-01' })).toBe(500_000);
    expect(await awarded({ to: '2026-11-29' })).toBe(0);
  });
});

describe('the time and workload reports', () => {
  it('measures the days from received to awarded or declined', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const decide = (state: 'awarded' | 'declined', receivedAt: string, decidedAt: string) =>
      createTestApplication(db, organisationId, state, {
        received_at: new Date(receivedAt),
        decided_at: new Date(decidedAt),
      });
    await decide('awarded', '2026-12-01T00:00:00.000Z', '2026-12-04T00:00:00.000Z');
    await decide('declined', '2026-12-01T00:00:00.000Z', '2026-12-02T12:00:00.000Z');
    await createTestApplication(db, organisationId, 'scored');

    const read = (period?: Query) =>
      readReport<DecisionTimeReport>(cookie, 'decision-time', period);

    expect(await read()).toEqual({ decided: 2, averageDays: 2.25 });
    expect(await read({ from: '2026-12-03' })).toEqual({ decided: 1, averageDays: 3 });
    expect(await read({ from: '2026-12-05' })).toEqual({ decided: 0, averageDays: null });
  });

  it('counts the pending reviews of each reviewer, the most first', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const first = await createTestUser(db, 'reviewer', organisationId);
    const second = await createTestUser(db, 'reviewer', organisationId);
    const third = await createTestUser(db, 'reviewer', organisationId);
    const waiting = await createWaitingApplication(db, organisationId, { active_reviews: 2 });
    const other = await createWaitingApplication(db, organisationId, { active_reviews: 1 });
    await createTestReview(db, waiting, first.id);
    await createTestReview(db, waiting, second.id);
    const old = await createTestReview(db, other, second.id);
    await createTestReview(db, other, third.id, { scores: SAMPLE_SCORES });
    await createTestReview(db, other, first.id, { voidReason: 'moved' });
    await db
      .updateTable('reviews')
      .set({ created_at: new Date('2026-12-01T10:00:00.000Z') })
      .where('id', '=', old)
      .execute();

    const read = async (period?: Query) =>
      (await readReport<PendingReviewsReport>(cookie, 'pending-reviews', period)).map(
        ({ reviewer, pending }) => [reviewer.id, pending],
      );

    expect(await read()).toEqual([
      [second.id, 2],
      [first.id, 1],
    ]);
    expect(await read({ to: '2026-12-01' })).toEqual([[second.id, 1]]);
  });
});

describe('who sees reports', () => {
  const REPORTS = ['ranking', 'budget', 'decision-time', 'pending-reviews'];

  it.each(['officer', 'reviewer'] as const)('refuses the role %s', async (role) => {
    const { cookie } = await signInNewUser(db, app, role);
    for (const report of REPORTS) {
      expect(refusalOf(await getReport(cookie, report, { round: 1 }))).toBe('403 not_allowed');
    }
  });

  it('never counts anything of another organisation', async () => {
    const { cookie } = await signInNewUser(db, app, 'admin');
    const stranger = await createTestUser(db, 'reviewer');
    await createTestApplication(db, stranger.organisationId, 'awarded');
    const theirs = await createWaitingApplication(db, stranger.organisationId);
    await createTestReview(db, theirs, stranger.id);

    expect(await readReport(cookie, 'budget')).toEqual([]);
    expect(await readReport(cookie, 'decision-time')).toEqual({ decided: 0, averageDays: null });
    expect(await readReport(cookie, 'pending-reviews')).toEqual([]);
  });
});
