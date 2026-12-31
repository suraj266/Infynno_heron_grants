import type { ApplicationList, ApplicationState, Conflict, NamedRecord } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import {
  createTestApplication,
  insertTestApplicant,
  type TestApplication,
} from './support/application-factories.js';
import { createTestUser } from './support/factories.js';
import { historyOfApplication, historyOfOrganisation } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { errorOf, fieldsOf } from './support/responses.js';
import { createTestConflict, createTestReview, SAMPLE_SCORES } from './support/review-factories.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
});

function get(cookie: string, path: string) {
  return request(app).get(`/api${path}`).set('Cookie', cookie);
}

function postConflict(cookie: string, applicantId: number) {
  return request(app).post('/api/conflicts').set('Cookie', cookie).send({ applicantId });
}

function deleteConflict(cookie: string, applicantId: number) {
  return request(app).delete(`/api/conflicts/${applicantId}`).set('Cookie', cookie);
}

/** A Reviewer, and an applicant they might have a conflict with. */
async function createScene() {
  const reviewer = await signInNewUser(db, app, 'reviewer');
  const applicantId = await insertTestApplicant(db, reviewer.organisationId, {
    name: 'Riverside Trust',
  });
  return { reviewer, applicantId };
}
type Scene = Awaited<ReturnType<typeof createScene>>;

/** An application from that applicant with two submitted reviews, one of them by the Reviewer. */
async function createReviewedApplication(
  { reviewer, applicantId }: Scene,
  state: ApplicationState,
): Promise<TestApplication & { reviewId: number }> {
  const { organisationId } = reviewer;
  const application = await createTestApplication(db, organisationId, state, {
    applicant_id: applicantId,
    // While it is in review, a third place is still open.
    required_reviews: state === 'in_review' ? 3 : 2,
    active_reviews: 2,
  });
  const colleague = await createTestUser(db, 'reviewer', organisationId);
  await createTestReview(db, application, colleague.id, { scores: SAMPLE_SCORES });
  const reviewId = await createTestReview(db, application, reviewer.id, { scores: SAMPLE_SCORES });
  return { ...application, reviewId };
}

function readApplication({ id }: Pick<TestApplication, 'id'>) {
  return db
    .selectFrom('applications')
    .select(['state', 'active_reviews', 'final_score', 'version'])
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
}

function readReviews({ id }: Pick<TestApplication, 'id'>, reviewerId: number) {
  return db
    .selectFrom('reviews')
    .select(['status', 'void_reason'])
    .where('application_id', '=', id)
    .where('reviewer_id', '=', reviewerId)
    .execute();
}

describe('declaring a conflict of interest', () => {
  it('hides the applications of that applicant, and is written to the history', async () => {
    const { reviewer, applicantId } = await createScene();
    const { cookie, organisationId } = reviewer;
    const values = { active_reviews: 0 };
    const affected = await createTestApplication(db, organisationId, 'in_review', {
      ...values,
      applicant_id: applicantId,
    });
    const other = await createTestApplication(db, organisationId, 'in_review', values);
    expect((await get(cookie, `/applications/${affected.id}`)).status).toBe(200);

    const response = await postConflict(cookie, applicantId);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      applicant: { id: applicantId, name: 'Riverside Trust' },
      declaredAt: expect.any(String) as string,
    });
    expect((await get(cookie, '/conflicts')).body).toEqual([response.body]);
    expect((await get(cookie, `/applications/${affected.id}`)).status).toBe(404);
    expect((await get(cookie, `/applications/${other.id}`)).status).toBe(200);
    expect(await historyOfOrganisation(db, organisationId)).toEqual([
      expect.objectContaining({
        action: 'conflict.declared',
        actor_user_id: reviewer.id,
        entity_type: 'conflict',
        entity_id: reviewer.id,
        application_id: null,
        changes: { applicantId: { from: null, to: applicantId } },
      }),
    ]);
  });

  it('twice gives the first one again, and one line of history', async () => {
    const { reviewer, applicantId } = await createScene();
    const first = await postConflict(reviewer.cookie, applicantId);
    const second = await postConflict(reviewer.cookie, applicantId);
    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    expect(await historyOfOrganisation(db, reviewer.organisationId)).toHaveLength(1);
  });

  it('is refused for an applicant of another organisation', async () => {
    const { reviewer } = await createScene();
    const { applicantId: strangeApplicant } = await createScene();

    const response = await postConflict(reviewer.cookie, strangeApplicant);

    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual({ applicantId: 'Choose an applicant from the list' });
    expect((await get(reviewer.cookie, '/conflicts')).body).toEqual([]);
    expect(await historyOfOrganisation(db, reviewer.organisationId)).toEqual([]);
  });
});

describe('the reviews of someone who declares a conflict', () => {
  it('stop counting while they are pending, only theirs and only for that applicant', async () => {
    const { reviewer, applicantId } = await createScene();
    const { organisationId } = reviewer;
    const colleague = await createTestUser(db, 'reviewer', organisationId);
    const affected = await createTestApplication(db, organisationId, 'in_review', {
      applicant_id: applicantId,
    });
    const other = await createTestApplication(db, organisationId, 'in_review', {
      active_reviews: 1,
    });
    const reviewId = await createTestReview(db, affected, reviewer.id);
    await createTestReview(db, affected, colleague.id);
    await createTestReview(db, other, reviewer.id);

    expect((await postConflict(reviewer.cookie, applicantId)).status).toBe(201);

    expect(await readReviews(affected, reviewer.id)).toEqual([
      { status: 'void', void_reason: 'conflict' },
    ]);
    expect(await readApplication(affected)).toMatchObject({
      state: 'in_review',
      active_reviews: 1,
    });
    expect(await readReviews(affected, colleague.id)).toMatchObject([{ status: 'pending' }]);
    expect(await readReviews(other, reviewer.id)).toMatchObject([{ status: 'pending' }]);
    expect(await historyOfOrganisation(db, organisationId)).toMatchObject([
      { action: 'conflict.declared' },
      {
        action: 'review.voided',
        entity_id: reviewId,
        application_id: affected.id,
        changes: {
          reviewerId: { from: reviewer.id, to: null },
          voidReason: { from: null, to: 'conflict' },
        },
      },
    ]);
  });

  it('stop counting after they were submitted, and the place opens again', async () => {
    const scene = await createScene();
    const { reviewer, applicantId } = scene;
    const application = await createReviewedApplication(scene, 'in_review');

    expect((await postConflict(reviewer.cookie, applicantId)).status).toBe(201);

    expect(await readReviews(application, reviewer.id)).toMatchObject([{ status: 'void' }]);
    expect(await readApplication(application)).toMatchObject({
      state: 'in_review',
      active_reviews: 1,
    });
  });

  it('send a Scored application back to review, without its score', async () => {
    const scene = await createScene();
    const { reviewer, applicantId } = scene;
    const application = await createReviewedApplication(scene, 'scored');

    expect((await postConflict(reviewer.cookie, applicantId)).status).toBe(201);

    expect(await readApplication(application)).toEqual({
      state: 'in_review',
      active_reviews: 1,
      final_score: null,
      version: 2,
    });
    expect(await historyOfApplication(db, application.id)).toMatchObject([
      {
        action: 'review.voided',
        changes: { status: { from: 'submitted', to: 'void' } },
      },
      {
        action: 'application.status_changed',
        actor_user_id: reviewer.id,
        changes: {
          state: { from: 'scored', to: 'in_review' },
          finalScore: { from: '7.50', to: null },
        },
      },
    ]);
  });

  it.each(['awarded', 'declined', 'disbursed'] as const)(
    'keep counting once it is %s, but they can no longer open it',
    async (state) => {
      const scene = await createScene();
      const { reviewer, applicantId } = scene;
      const application = await createReviewedApplication(scene, state);
      const before = await readApplication(application);
      expect((await get(reviewer.cookie, `/applications/${application.id}`)).status).toBe(200);

      expect((await postConflict(reviewer.cookie, applicantId)).status).toBe(201);

      expect(await readApplication(application)).toEqual(before);
      expect(await readReviews(application, reviewer.id)).toMatchObject([{ status: 'submitted' }]);
      expect((await get(reviewer.cookie, `/applications/${application.id}`)).status).toBe(404);
    },
  );
});

it('an Admin with a conflict sees nothing of the application either', async () => {
  const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
  const applicantId = await insertTestApplicant(db, organisationId);
  const hidden = await createTestApplication(db, organisationId, 'scored', {
    applicant_id: applicantId,
  });
  const visible = await createTestApplication(db, organisationId, 'scored');

  await postConflict(cookie, applicantId);

  const answers = [
    await get(cookie, `/applications/${hidden.id}`),
    await get(cookie, `/applications/${hidden.id}/document`),
    await get(cookie, '/applications/999999999'),
  ];
  expect(answers.map(({ status }) => status)).toEqual([404, 404, 404]);
  // Nothing in the answer gives away that the application exists.
  const messages = answers.map((answer) => errorOf(answer).message);
  expect(new Set(messages).size).toBe(1);
  const list = (await get(cookie, '/applications')).body as ApplicationList;
  expect(list.items.map(({ id }) => id)).toEqual([visible.id]);
  expect(list.total.count).toBe(1);
});

describe('removing a conflict of interest', () => {
  it('shows new applications again, but not one where a review was voided', async () => {
    const { reviewer, applicantId } = await createScene();
    const { cookie, organisationId } = reviewer;
    const values = { applicant_id: applicantId };
    const reviewed = await createTestApplication(db, organisationId, 'in_review', values);
    await createTestReview(db, reviewed, reviewer.id);
    await createTestReview(db, reviewed, (await createTestUser(db, 'reviewer', organisationId)).id);
    const untouched = await createTestApplication(db, organisationId, 'in_review', {
      ...values,
      active_reviews: 0,
    });
    await postConflict(cookie, applicantId);

    expect((await deleteConflict(cookie, applicantId)).status).toBe(204);

    expect((await get(cookie, '/conflicts')).body).toEqual([]);
    expect((await get(cookie, `/applications/${untouched.id}`)).status).toBe(200);
    expect((await get(cookie, `/applications/${reviewed.id}`)).status).toBe(404);
    expect((await historyOfOrganisation(db, organisationId)).at(-1)).toMatchObject({
      action: 'conflict.removed',
      actor_user_id: reviewer.id,
      entity_type: 'conflict',
      entity_id: reviewer.id,
      changes: { applicantId: { from: applicantId, to: null } },
    });
  });

  it('changes nothing if there is none, and never touches the one of a colleague', async () => {
    const { reviewer, applicantId } = await createScene();
    const { organisationId, cookie } = reviewer;
    const colleague = await signInNewUser(db, app, 'admin', organisationId);
    await createTestConflict(db, organisationId, { userId: colleague.id, applicantId });

    expect((await deleteConflict(cookie, applicantId)).status).toBe(204);

    const conflicts = (await get(colleague.cookie, '/conflicts')).body as Conflict[];
    expect(conflicts.map(({ applicant }) => applicant.id)).toEqual([applicantId]);
    expect(await historyOfOrganisation(db, organisationId)).toEqual([]);
  });
});

describe('choosing an applicant', () => {
  async function namesFor(cookie: string, search: string): Promise<string[]> {
    const response = await get(
      cookie,
      `/conflicts/applicants?search=${encodeURIComponent(search)}`,
    );
    expect(response.status).toBe(200);
    return (response.body as NamedRecord[]).map(({ name }) => name);
  }

  it('finds part of a name, without those already declared or of others', async () => {
    const { reviewer, applicantId } = await createScene();
    const { cookie, organisationId } = reviewer;
    for (const name of ['Upper river 100%', 'Hill School', 'Éire river group']) {
      await insertTestApplicant(db, organisationId, { name });
    }
    await createScene();

    expect(await namesFor(cookie, 'RIVER')).toEqual([
      'Éire river group',
      'Riverside Trust',
      'Upper river 100%',
    ]);
    expect(await namesFor(cookie, '0%')).toEqual(['Upper river 100%']);
    await postConflict(cookie, applicantId);
    expect(await namesFor(cookie, 'river')).toEqual(['Éire river group', 'Upper river 100%']);
  });

  it('shows the first 20 by name', async () => {
    const { cookie, organisationId } = await signInNewUser(db, app, 'reviewer');
    const names = Array.from(
      { length: 21 },
      (_, index) => `Club ${String(index).padStart(2, '0')}`,
    );
    for (const name of names.toReversed()) await insertTestApplicant(db, organisationId, { name });
    expect(await namesFor(cookie, '')).toEqual(names.slice(0, 20));
  });
});

it('an Officer has no conflicts to declare, because they give no reviews', async () => {
  const { cookie } = await signInNewUser(db, app, 'officer');
  const answers = [
    await get(cookie, '/conflicts'),
    await get(cookie, '/conflicts/applicants?search='),
    await postConflict(cookie, 1),
    await deleteConflict(cookie, 1),
  ];
  expect(answers.map(({ status }) => status)).toEqual([403, 403, 403, 403]);
});
