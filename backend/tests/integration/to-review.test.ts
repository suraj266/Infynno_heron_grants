import type { ApplicationList, Priority, ToReviewList } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { createTestApplication, insertTestApplicant } from './support/application-factories.js';
import { createTestUser } from './support/factories.js';
import { openDatabase } from './support/resources.js';
import { fieldsOf } from './support/responses.js';
import {
  createTestConflict,
  createTestReview,
  createWaitingApplication,
  nameTestReviewers,
  SAMPLE_SCORES,
} from './support/review-factories.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
});

function getToReview(cookie: string, query: Record<string, string | number> = {}) {
  return request(app).get('/api/applications/to-review').query(query).set('Cookie', cookie);
}

async function readToReview(
  cookie: string,
  query: Record<string, string | number> = {},
): Promise<ToReviewList> {
  const response = await getToReview(cookie, query);
  expect(response.status).toBe(200);
  return response.body as ToReviewList;
}

/** Reads the list to its end, page by page. */
async function readAllIds(cookie: string, limit: number): Promise<number[]> {
  const ids: number[] = [];
  let cursor: string | null = null;
  do {
    const page = await readToReview(cookie, { limit, ...(cursor && { cursor }) });
    ids.push(...page.items.map(({ id }) => id));
    cursor = page.nextCursor;
  } while (cursor !== null);
  return ids;
}

describe('the applications to review', () => {
  it('start with the most urgent, and then the oldest, on pages of any size', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'reviewer');
    const add = async (priority: Priority, day: string) =>
      (
        await createWaitingApplication(db, organisationId, {
          priority,
          received_at: new Date(`2026-12-${day}T10:00:00.123Z`),
        })
      ).id;
    const low = await add('low', '01');
    const newNormal = await add('normal', '05');
    const oldNormal = await add('normal', '02');
    const urgent = await add('urgent', '09');
    // The same moment as another one. The id decides, so that no page repeats or skips a row.
    const high = await add('high', '03');
    const alsoHigh = await add('high', '03');

    for (const limit of [1, 2, 3, 4, 5, 6]) {
      expect(await readAllIds(cookie, limit)).toEqual([
        urgent,
        high,
        alsoHigh,
        oldNormal,
        newNormal,
        low,
      ]);
    }
  });

  it('show whether the person has a place, and how many are open', async () => {
    const { id: userId, organisationId, cookie } = await signInNewUser(db, app, 'reviewer');
    const taken = await createWaitingApplication(db, organisationId, {
      priority: 'high',
      active_reviews: 2,
    });
    await createTestReview(db, taken, userId);
    const open = await createWaitingApplication(db, organisationId, {
      priority: 'low',
      required_reviews: 3,
      active_reviews: 1,
    });

    expect(await readToReview(cookie, { limit: 1 })).toMatchObject({
      items: [{ id: taken.id, priority: 'high', hasPlace: true, openPlaces: 0 }],
      total: { count: 2, isExact: true },
    });
    expect((await readToReview(cookie)).items[1]).toMatchObject({
      id: open.id,
      state: 'in_review',
      hasPlace: false,
      openPlaces: 2,
    });
  });

  it('are only those that a Reviewer can still give a review on', async () => {
    const { id: userId, organisationId, cookie } = await signInNewUser(db, app, 'reviewer');
    const stranger = await createTestUser(db);
    const applicantId = await insertTestApplicant(db, organisationId);
    await createTestConflict(db, organisationId, { userId, applicantId });

    const open = await createWaitingApplication(db, organisationId);
    const named = await createWaitingApplication(db, organisationId, { review_group: 'users' });
    await nameTestReviewers(db, named, [userId]);

    // None of these is for them: no place left, another group, a conflict, already submitted,
    // a conflict in the past, scored already, and another organisation.
    await createWaitingApplication(db, organisationId, { active_reviews: 2 });
    await createWaitingApplication(db, organisationId, { review_group: 'admins' });
    await createWaitingApplication(db, organisationId, { review_group: 'users' });
    await createWaitingApplication(db, organisationId, { applicant_id: applicantId });
    const submitted = await createWaitingApplication(db, organisationId, { active_reviews: 1 });
    await createTestReview(db, submitted, userId, { scores: SAMPLE_SCORES });
    const hadConflict = await createWaitingApplication(db, organisationId);
    await createTestReview(db, hadConflict, userId, { voidReason: 'conflict' });
    await createTestApplication(db, organisationId, 'scored');
    await createWaitingApplication(db, stranger.organisationId);

    const { items, total } = await readToReview(cookie);
    expect(items.map(({ id }) => id).sort()).toEqual([open.id, named.id].sort());
    expect(total).toEqual({ count: 2, isExact: true });
  });

  it('leave out what an Admin can see but not review', async () => {
    const { id: userId, organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const { id } = await createWaitingApplication(db, organisationId, { review_group: 'admins' });
    await createWaitingApplication(db, organisationId, {
      review_group: 'admins',
      sent_to_review_by: userId,
    });
    await createWaitingApplication(db, organisationId, { review_group: 'reviewers' });

    expect((await readToReview(cookie)).items.map((item) => item.id)).toEqual([id]);
  });

  it('refuse the cursor of another list', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    await createWaitingApplication(db, organisationId);
    await createWaitingApplication(db, organisationId);
    const mainList = await request(app)
      .get('/api/applications')
      .query({ limit: 1 })
      .set('Cookie', cookie);

    const response = await getToReview(cookie, {
      cursor: (mainList.body as ApplicationList).nextCursor ?? '',
    });

    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toHaveProperty('cursor');
  });

  it('are not for people who give no reviews', async () => {
    const { cookie } = await signInNewUser(db, app, 'officer');
    expect((await getToReview(cookie)).status).toBe(403);
  });
});
