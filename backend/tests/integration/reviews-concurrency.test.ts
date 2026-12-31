import type { ApplicationDetail } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, expect, it, vi } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { createTestApplication, insertTestApplicant } from './support/application-factories.js';
import {
  waitUntilApplicationLockIsWanted,
  waitUntilUserLockIsWanted,
} from './support/blocked-queries.js';
import { historyOfApplication } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { refusalOf } from './support/responses.js';
import { createTestReview, SAMPLE_SCORES } from './support/review-factories.js';
import { createTwoTestApps, signInNewUser } from './support/test-app.js';

/** Each test repeats what it does, because requests could miss each other by chance. */
const ROUNDS = 5;

// Every request waits for the one before it, which adds up when the database answers slowly.
vi.setConfig({ testTimeout: 120_000 });

let db: Database;
/** Two copies of the API, as they run in production. A session works in both. */
let copies: [Express, Express];

beforeAll(async () => {
  db = openDatabase();
  const [first, second] = await createTwoTestApps();
  copies = [first.app, second.app];
});

function take(app: Express, cookie: string, id: number) {
  return request(app).post(`/api/applications/${id}/reviews`).set('Cookie', cookie);
}

function submit(app: Express, cookie: string, reviewId: number, scores = SAMPLE_SCORES) {
  return request(app).put(`/api/reviews/${reviewId}`).set('Cookie', cookie).send(scores);
}

/** The outcome of a request: its status, with the code if it was refused. */
function outcomeOf(response: { status: number; body: unknown }): string {
  return response.status < 400 ? String(response.status) : refusalOf(response);
}

async function signInReviewers(count: number) {
  const first = await signInNewUser(db, copies[0], 'reviewer');
  const others = await Promise.all(
    Array.from({ length: count - 1 }, () =>
      signInNewUser(db, copies[0], 'reviewer', first.organisationId),
    ),
  );
  return { organisationId: first.organisationId, reviewers: [first, ...others] };
}

function readApplication(id: number) {
  return db
    .selectFrom('applications')
    .select(['state', 'active_reviews', 'final_score'])
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
}

function readReviews(applicationId: number) {
  return db
    .selectFrom('reviews')
    .select(['reviewer_id', 'status'])
    .where('application_id', '=', applicationId)
    .orderBy('id')
    .execute();
}

it('gives the last place to exactly one of many who take it at once', async () => {
  const { organisationId, reviewers } = await signInReviewers(8);
  for (let round = 0; round < ROUNDS; round += 1) {
    const { id } = await createTestApplication(db, organisationId, 'in_review', {
      required_reviews: 1,
      active_reviews: 0,
    });

    const responses = await Promise.all(
      reviewers.map(({ cookie }, index) => take(copies[index % 2 === 0 ? 0 : 1], cookie, id)),
    );

    const outcomes = responses.map(outcomeOf);
    expect(outcomes.toSorted()).toEqual(['201', ...Array<string>(7).fill('409 no_place_left')]);
    const winner = reviewers[outcomes.indexOf('201')];
    expect(await readReviews(id)).toEqual([{ reviewer_id: winner?.id, status: 'pending' }]);
    expect(await readApplication(id)).toMatchObject({ active_reviews: 1 });
  }
});

it('scores an application once when its last two reviews are submitted at once', async () => {
  const { organisationId, reviewers } = await signInReviewers(2);
  for (let round = 0; round < ROUNDS; round += 1) {
    const application = await createTestApplication(db, organisationId, 'in_review', {
      required_reviews: 2,
    });
    const [first, second] = await Promise.all(
      reviewers.map(({ id }) => createTestReview(db, application, id)),
    );

    const responses = await Promise.all([
      submit(copies[0], reviewers[0]?.cookie ?? '', first ?? 0, {
        impact: 7,
        feasibility: 8,
        valueForMoney: 6,
      }),
      submit(copies[1], reviewers[1]?.cookie ?? '', second ?? 0, {
        impact: 8,
        feasibility: 8,
        valueForMoney: 4,
      }),
    ]);

    expect(responses.map(outcomeOf)).toEqual(['200', '200']);
    // Whoever was second already sees the result.
    const states = responses.map(({ body }) => (body as ApplicationDetail).state);
    expect(states.toSorted()).toEqual(['in_review', 'scored']);
    expect(await readApplication(application.id)).toMatchObject({
      state: 'scored',
      final_score: '7.15',
    });
    const actions = (await historyOfApplication(db, application.id)).map(({ action }) => action);
    expect(actions).toEqual(['review.submitted', 'review.submitted', 'application.status_changed']);
  }
});

it('either submits a review or moves it, if both happen at once', async () => {
  const { organisationId, reviewers } = await signInReviewers(2);
  const admin = await signInNewUser(db, copies[0], 'admin', organisationId);
  const [from, to] = reviewers;
  if (!from || !to) throw new Error('This test needs two reviewers');

  for (let round = 0; round < ROUNDS; round += 1) {
    const application = await createTestApplication(db, organisationId, 'in_review', {
      active_reviews: 1,
    });
    const reviewId = await createTestReview(db, application, from.id);

    const [submitted, moved] = await Promise.all([
      submit(copies[0], from.cookie, reviewId),
      request(copies[1])
        .post(`/api/reviews/${reviewId}/move`)
        .set('Cookie', admin.cookie)
        .send({ reviewerId: to.id }),
    ]);

    const outcomes = [outcomeOf(submitted), outcomeOf(moved)];
    expect([
      ['200', '409 already_submitted'],
      ['409 review_void', '200'],
    ]).toContainEqual(outcomes);
    const active = (await readReviews(application.id)).filter(({ status }) => status !== 'void');
    expect(active).toHaveLength(1);
  }
});

it('gives no place to someone who is just declaring a conflict of interest', async () => {
  const { id: userId, organisationId, cookie } = await signInNewUser(db, copies[0], 'reviewer');
  const applicantId = await insertTestApplicant(db, organisationId);
  const { id } = await createTestApplication(db, organisationId, 'in_review', {
    applicant_id: applicantId,
    active_reviews: 0,
  });

  // The conflict is written while the other request has already begun.
  const { taking } = await db.transaction().execute(async (tx) => {
    await tx.selectFrom('users').select('id').where('id', '=', userId).forUpdate().execute();
    const taking = take(copies[0], cookie, id).then(outcomeOf);
    await waitUntilUserLockIsWanted(db, userId);
    await tx
      .insertInto('reviewer_conflicts')
      .values({ org_id: organisationId, user_id: userId, applicant_id: applicantId })
      .execute();
    return { taking };
  });

  expect(await taking).toBe('404 not_found');
  expect(await readReviews(id)).toEqual([]);
});

it.each(['the last review', 'the conflict'])(
  'opens a place again if a conflict is declared during the last review, with %s first in line',
  async (first) => {
    const { organisationId, reviewers } = await signInReviewers(2);
    const [withConflict, last] = reviewers;
    if (!withConflict || !last) throw new Error('This test needs two reviewers');
    const applicantId = await insertTestApplicant(db, organisationId);
    const application = await createTestApplication(db, organisationId, 'in_review', {
      applicant_id: applicantId,
    });
    await createTestReview(db, application, withConflict.id, { scores: SAMPLE_SCORES });
    const reviewId = await createTestReview(db, application, last.id);

    const giveLastReview = () => submit(copies[0], last.cookie, reviewId).then(outcomeOf);
    const declareConflict = () =>
      request(copies[1])
        .post('/api/conflicts')
        .set('Cookie', withConflict.cookie)
        .send({ applicantId })
        .then(outcomeOf);
    const inLine =
      first === 'the conflict'
        ? [declareConflict, giveLastReview]
        : [giveLastReview, declareConflict];

    // Both have already begun when the first of them gets the application.
    const { running } = await db.transaction().execute(async (tx) => {
      await tx
        .selectFrom('applications')
        .select('id')
        .where('id', '=', application.id)
        .forUpdate()
        .execute();
      const running: Promise<string>[] = [];
      for (const send of inLine) {
        running.push(send());
        await waitUntilApplicationLockIsWanted(db, application.id, running.length);
      }
      return { running };
    });

    expect((await Promise.all(running)).toSorted()).toEqual(['200', '201']);
    expect(await readReviews(application.id)).toEqual([
      { reviewer_id: withConflict.id, status: 'void' },
      { reviewer_id: last.id, status: 'submitted' },
    ]);
    expect(await readApplication(application.id)).toEqual({
      state: 'in_review',
      active_reviews: 1,
      final_score: null,
    });
  },
);
