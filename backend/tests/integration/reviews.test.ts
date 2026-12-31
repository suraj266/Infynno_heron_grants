import type {
  ApplicationDetail,
  ReviewerChoices,
  ReviewGroup,
  ReviewScores,
  Role,
} from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { createTestApplication, insertTestApplicant } from './support/application-factories.js';
import { createTestUser, deactivateTestUser } from './support/factories.js';
import { historyOfApplication } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { fieldsOf, refusalOf } from './support/responses.js';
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

function getDetail(cookie: string, id: number) {
  return request(app).get(`/api/applications/${id}`).set('Cookie', cookie);
}

function take(cookie: string, id: number) {
  return request(app).post(`/api/applications/${id}/reviews`).set('Cookie', cookie);
}

function submit(cookie: string, reviewId: number, scores: object = SAMPLE_SCORES) {
  return request(app).put(`/api/reviews/${reviewId}`).set('Cookie', cookie).send(scores);
}

function move(cookie: string, reviewId: number, reviewerId: number) {
  return request(app)
    .post(`/api/reviews/${reviewId}/move`)
    .set('Cookie', cookie)
    .send({ reviewerId });
}

function getChoices(cookie: string, id: number) {
  return request(app).get(`/api/applications/${id}/reviewers`).set('Cookie', cookie);
}

function addReviewer(cookie: string, id: number, userId: number) {
  return request(app)
    .post(`/api/applications/${id}/reviewers`)
    .set('Cookie', cookie)
    .send({ userId });
}

describe('taking a place', () => {
  it('starts a review of their own and leaves one place less', async () => {
    const { id: userId, name, organisationId, cookie } = await signInNewUser(db, app, 'reviewer');
    const { id } = await createWaitingApplication(db, organisationId);

    const response = await take(cookie, id);

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      id,
      state: 'in_review',
      version: 2,
      reviewPlan: { required: 2, openPlaces: 1, areScoresHidden: true },
      reviews: [{ reviewer: { id: userId, name }, status: 'pending', scores: null, score: null }],
      actions: ['submit_review'],
    });
    expect(await historyOfApplication(db, id)).toEqual([
      {
        action: 'review.taken',
        actor_user_id: userId,
        changes: { reviewerId: { from: null, to: userId } },
      },
    ]);
  });

  // An Admin sees every application, so they are told why. For a Reviewer it doesn't exist.
  it.each<[Role, ReviewGroup, string]>([
    ['reviewer', 'reviewers', '201'],
    ['admin', 'admins', '201'],
    ['admin', 'reviewers', '403 cannot_review'],
    ['reviewer', 'admins', '404 not_found'],
    ['admin', 'users', '403 cannot_review'],
    ['reviewer', 'users', '404 not_found'],
    ['officer', 'reviewers', '403 not_allowed'],
  ])('by a %s, if the reviews come from the group "%s": %s', async (role, group, expected) => {
    const { organisationId, cookie } = await signInNewUser(db, app, role);
    const { id } = await createWaitingApplication(db, organisationId, { review_group: group });
    const response = await take(cookie, id);
    expect(response.status === 201 ? '201' : refusalOf(response)).toBe(expected);
  });

  it('works for named users, but not once they are deactivated', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const named = await signInNewUser(db, app, 'reviewer', organisationId);
    const deactivated = await signInNewUser(db, app, 'reviewer', organisationId);
    const application = await createWaitingApplication(db, organisationId, {
      review_group: 'users',
    });
    await nameTestReviewers(db, application, [named.id, deactivated.id]);
    await deactivateTestUser(db, deactivated.id);

    expect((await take(deactivated.cookie, application.id)).status).toBe(401);
    expect((await getChoices(admin.cookie, application.id)).body).toMatchObject({
      available: [{ id: named.id }],
    });
    expect((await take(named.cookie, application.id)).status).toBe(201);
  });

  it('is refused for whoever sent it to review', async () => {
    const { id: userId, organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const { id } = await createWaitingApplication(db, organisationId, {
      review_group: 'admins',
      sent_to_review_by: userId,
    });
    expect(refusalOf(await take(cookie, id))).toBe('403 cannot_review');
  });

  it('hides the application from someone with a conflict of interest, also from an Admin', async () => {
    const reviewer = await signInNewUser(db, app, 'reviewer');
    const { organisationId } = reviewer;
    const admin = await signInNewUser(db, app, 'admin', organisationId);
    const applicantId = await insertTestApplicant(db, organisationId);

    for (const [{ id: userId, cookie }, group] of [
      [reviewer, 'reviewers'],
      [admin, 'admins'],
    ] as const) {
      await createTestConflict(db, organisationId, { userId, applicantId });
      const { id } = await createWaitingApplication(db, organisationId, {
        applicant_id: applicantId,
        review_group: group,
      });
      expect(refusalOf(await take(cookie, id))).toBe('404 not_found');
    }
  });

  it('is refused for good if a conflict made their review void, but not if it was moved', async () => {
    const { id: userId, organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const hadConflict = await createWaitingApplication(db, organisationId, {
      review_group: 'admins',
    });
    await createTestReview(db, hadConflict, userId, { voidReason: 'conflict' });
    const wasMoved = await createWaitingApplication(db, organisationId, { review_group: 'admins' });
    await createTestReview(db, wasMoved, userId, { voidReason: 'moved' });

    expect(refusalOf(await take(cookie, hadConflict.id))).toBe('403 cannot_review');
    expect((await take(cookie, wasMoved.id)).status).toBe(201);
  });

  it('works only once for each person', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'reviewer');
    const { id } = await createWaitingApplication(db, organisationId);
    await take(cookie, id);

    expect(refusalOf(await take(cookie, id))).toBe('409 already_reviewing');
    expect((await getDetail(cookie, id)).body).toMatchObject({ reviewPlan: { openPlaces: 1 } });
  });

  it('explains to those who could have reviewed it that no place is left, and to nobody else', async () => {
    const reviewer = await signInNewUser(db, app, 'reviewer');
    const { organisationId } = reviewer;
    const withConflict = await signInNewUser(db, app, 'reviewer', organisationId);
    const { applicant_id: applicantId, id } = await createFull(organisationId);
    await createTestConflict(db, organisationId, { userId: withConflict.id, applicantId });
    const ofAdmins = await createFull(organisationId, 'admins');

    expect(refusalOf(await take(reviewer.cookie, id))).toBe('409 no_place_left');
    expect(refusalOf(await take(withConflict.cookie, id))).toBe('404 not_found');
    expect(refusalOf(await take(reviewer.cookie, ofAdmins.id))).toBe('404 not_found');
  });

  it('is only possible while the application is in review', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const { id } = await createTestApplication(db, organisationId, 'eligibility');
    expect(refusalOf(await take(cookie, id))).toBe('409 wrong_state');
  });

  it('never works in another organisation', async () => {
    const { organisationId } = await createTestUser(db);
    const { id } = await createWaitingApplication(db, organisationId);
    const stranger = await signInNewUser(db, app, 'reviewer');
    expect(refusalOf(await take(stranger.cookie, id))).toBe('404 not_found');
  });

  /** Adds an application in review without an open place. */
  async function createFull(organisationId: number, review_group: ReviewGroup = 'reviewers') {
    const applicant_id = await insertTestApplicant(db, organisationId);
    const { id } = await createWaitingApplication(db, organisationId, {
      applicant_id,
      review_group,
      active_reviews: 2,
    });
    return { id, applicant_id };
  }
});

describe('submitting a review', () => {
  it('saves the scores, and from then on shows those of the others', async () => {
    const { id: userId, organisationId, cookie } = await signInNewUser(db, app, 'reviewer');
    const other = await createTestUser(db, 'reviewer', organisationId);
    const application = await createWaitingApplication(db, organisationId, {
      required_reviews: 3,
      active_reviews: 2,
    });
    await createTestReview(db, application, other.id, { scores: SAMPLE_SCORES });
    const reviewId = await createTestReview(db, application, userId);

    const response = await submit(cookie, reviewId, {
      impact: 10,
      feasibility: 0,
      valueForMoney: 1,
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      state: 'in_review',
      finalScore: null,
      reviewPlan: { areScoresHidden: false },
      reviews: [
        { reviewer: { id: other.id }, status: 'submitted', scores: SAMPLE_SCORES, score: '7.5' },
        {
          id: reviewId,
          status: 'submitted',
          scores: { impact: 10, feasibility: 0, valueForMoney: 1 },
          score: '5.2',
          submittedAt: expect.any(String) as string,
        },
      ],
      actions: [],
    });
    expect((await getDetail(cookie, application.id)).status).toBe(200);
    expect(await historyOfApplication(db, application.id)).toEqual([
      {
        action: 'review.submitted',
        actor_user_id: userId,
        changes: {
          impact: { from: null, to: 10 },
          feasibility: { from: null, to: 0 },
          valueForMoney: { from: null, to: 1 },
        },
      },
    ]);
  });

  const worth71: ReviewScores = { impact: 7, feasibility: 8, valueForMoney: 6 };
  const worth72: ReviewScores = { impact: 8, feasibility: 8, valueForMoney: 4 };

  it.each([
    ['10.00', [{ impact: 10, feasibility: 10, valueForMoney: 10 }]],
    ['7.15', [worth71, worth72]],
    ['7.13', [worth71, worth71, worth72]],
    ['7.13', [worth71, worth71, worth71, worth72]],
  ])('gives the final score %s after the last of the reviews %j', async (finalScore, all) => {
    const { id: userId, organisationId, cookie } = await signInNewUser(db, app, 'reviewer');
    const application = await createWaitingApplication(db, organisationId, {
      required_reviews: all.length,
      active_reviews: all.length,
    });
    const [last, ...earlier] = all.toReversed();
    for (const scores of earlier) {
      const reviewer = await createTestUser(db, 'reviewer', organisationId);
      await createTestReview(db, application, reviewer.id, { scores });
    }
    // One that a conflict made void has scores too, but they don't count.
    const { id: formerId } = await createTestUser(db, 'reviewer', organisationId);
    await createTestReview(db, application, formerId, { scores: worth71, voidReason: 'conflict' });
    const reviewId = await createTestReview(db, application, userId);

    const response = await submit(cookie, reviewId, last);

    expect(response.body).toMatchObject({ state: 'scored', finalScore });
    // The system makes this move, not the last reviewer.
    expect((await historyOfApplication(db, application.id)).at(-1)).toEqual({
      action: 'application.status_changed',
      actor_user_id: null,
      changes: {
        state: { from: 'in_review', to: 'scored' },
        finalScore: { from: null, to: finalScore },
      },
    });
  });

  it.each([11, -1, 7.5, '7', null, undefined])(
    'needs whole numbers from 0 to 10, and not %j',
    async (impact) => {
      const { id: userId, organisationId, cookie } = await signInNewUser(db, app, 'reviewer');
      const application = await createWaitingApplication(db, organisationId, { active_reviews: 1 });
      const reviewId = await createTestReview(db, application, userId);

      const response = await submit(cookie, reviewId, { ...SAMPLE_SCORES, impact });

      expect(response.status).toBe(422);
      expect(Object.keys(fieldsOf(response) ?? {})).toEqual(['impact']);
    },
  );

  it('again with the same scores, as after a lost answer, gives the same answer', async () => {
    const { id: userId, organisationId, cookie } = await signInNewUser(db, app, 'reviewer');
    const application = await createWaitingApplication(db, organisationId, {
      required_reviews: 1,
      active_reviews: 1,
    });
    const reviewId = await createTestReview(db, application, userId);

    const first = await submit(cookie, reviewId);
    const second = await submit(cookie, reviewId);

    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    const history = await historyOfApplication(db, application.id);
    expect(history.map(({ action }) => action)).toEqual([
      'review.submitted',
      'application.status_changed',
    ]);
  });

  it('works only once with other scores', async () => {
    const { id: userId, organisationId, cookie } = await signInNewUser(db, app, 'reviewer');
    const application = await createWaitingApplication(db, organisationId, { active_reviews: 1 });
    const reviewId = await createTestReview(db, application, userId, { scores: SAMPLE_SCORES });

    const response = await submit(cookie, reviewId, { ...SAMPLE_SCORES, impact: 1 });

    expect(refusalOf(response)).toBe('409 already_submitted');
    expect((await getDetail(cookie, application.id)).body).toMatchObject({
      reviews: [{ scores: SAMPLE_SCORES }],
    });
  });

  it('is refused for a review that was moved to someone else meanwhile', async () => {
    const { id: userId, organisationId, cookie } = await signInNewUser(db, app, 'reviewer');
    const application = await createWaitingApplication(db, organisationId, { active_reviews: 2 });
    const reviewId = await createTestReview(db, application, userId, { voidReason: 'moved' });
    expect(refusalOf(await submit(cookie, reviewId))).toBe('409 review_void');
  });

  it('finds no review of someone else, of another organisation, or behind a conflict', async () => {
    const owner = await signInNewUser(db, app, 'reviewer');
    const { organisationId } = owner;
    const colleague = await signInNewUser(db, app, 'admin', organisationId);
    const stranger = await signInNewUser(db, app, 'reviewer');
    const applicantId = await insertTestApplicant(db, organisationId);
    const application = await createWaitingApplication(db, organisationId, {
      applicant_id: applicantId,
      active_reviews: 1,
    });
    const reviewId = await createTestReview(db, application, owner.id);

    expect(refusalOf(await submit(colleague.cookie, reviewId))).toBe('404 not_found');
    expect(refusalOf(await submit(stranger.cookie, reviewId))).toBe('404 not_found');
    await createTestConflict(db, organisationId, { userId: owner.id, applicantId });
    expect(refusalOf(await submit(owner.cookie, reviewId))).toBe('404 not_found');
  });
});

describe('the reviews of others', () => {
  it('have no scores in any answer until someone has given their own', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const { organisationId } = officer;
    const reviewer = await signInNewUser(db, app, 'reviewer', organisationId);
    const admin = await signInNewUser(db, app, 'admin', organisationId);
    const other = await createTestUser(db, 'admin', organisationId);
    const application = await createWaitingApplication(db, organisationId, {
      review_group: 'users',
      required_reviews: 3,
      active_reviews: 2,
    });
    await nameTestReviewers(db, application, [reviewer.id, admin.id, other.id]);
    await createTestReview(db, application, other.id, {
      scores: { impact: 3, feasibility: 9, valueForMoney: 10 },
    });
    await createTestReview(db, application, reviewer.id);

    // One has taken a place, and the other could still take one, and then does.
    const answers = [
      await getDetail(reviewer.cookie, application.id),
      await getDetail(admin.cookie, application.id),
      await take(admin.cookie, application.id),
    ];
    for (const { body, text } of answers) {
      expect(body).toMatchObject({ reviewPlan: { submitted: 1, areScoresHidden: true } });
      expect(text).not.toMatch(/"impact"|"6\.2"/);
    }
    // A Reviewer isn't even told whose they are. An Admin needs to know that for moving them.
    const reviewersIn = answers.map(({ body }) =>
      (body as ApplicationDetail).reviews.map(({ reviewer: { id } }) => id),
    );
    expect(reviewersIn).toEqual([
      [reviewer.id],
      [other.id, reviewer.id],
      [other.id, reviewer.id, admin.id],
    ]);
    expect((await getDetail(officer.cookie, application.id)).text).toMatch(/"impact":3.*"6\.2"/);
  });
});

describe('moving a review', () => {
  it('gives it to someone else and keeps the old one in the history', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const from = await createTestUser(db, 'reviewer', organisationId);
    const to = await signInNewUser(db, app, 'reviewer', organisationId);
    const application = await createWaitingApplication(db, organisationId, { active_reviews: 2 });
    const reviewId = await createTestReview(db, application, from.id);

    const response = await move(admin.cookie, reviewId, to.id);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      reviewPlan: { openPlaces: 0 },
      reviews: [
        { id: reviewId, reviewer: { id: from.id }, status: 'void', voided: { reason: 'moved' } },
        { reviewer: { id: to.id }, status: 'pending', voided: null },
      ],
    });
    expect(await historyOfApplication(db, application.id)).toEqual([
      {
        action: 'review.moved',
        actor_user_id: admin.id,
        changes: { reviewerId: { from: from.id, to: to.id } },
      },
    ]);
    const newReviewId = (response.body as ApplicationDetail).reviews[1]?.id ?? 0;
    expect((await submit(to.cookie, newReviewId)).status).toBe(200);
  });

  it('is also possible for the own review of an Admin', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const other = await createTestUser(db, 'admin', admin.organisationId);
    const application = await createWaitingApplication(db, admin.organisationId, {
      review_group: 'admins',
      active_reviews: 1,
    });
    const reviewId = await createTestReview(db, application, admin.id);
    expect((await move(admin.cookie, reviewId, other.id)).status).toBe(200);
  });

  it('is refused to anyone who could not take the place themselves', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const newReviewer = () => createTestUser(db, 'reviewer', organisationId);
    const [current, submitted, withConflict, deactivated] = await Promise.all([
      newReviewer(),
      newReviewer(),
      newReviewer(),
      newReviewer(),
    ]);
    const stranger = await createTestUser(db, 'reviewer');
    const applicantId = await insertTestApplicant(db, organisationId);
    const application = await createWaitingApplication(db, organisationId, {
      applicant_id: applicantId,
      active_reviews: 2,
    });
    const reviewId = await createTestReview(db, application, current.id);
    await createTestReview(db, application, submitted.id, { scores: SAMPLE_SCORES });
    await createTestConflict(db, organisationId, { userId: withConflict.id, applicantId });
    await deactivateTestUser(db, deactivated.id);

    for (const { id } of [current, submitted, withConflict, deactivated, admin, stranger]) {
      const response = await move(admin.cookie, reviewId, id);
      expect(response.status).toBe(422);
      expect(fieldsOf(response)).toHaveProperty('reviewerId');
    }
    expect(await historyOfApplication(db, application.id)).toEqual([]);
  });

  it('is refused once the review is submitted or void', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const reviewer = await createTestUser(db, 'reviewer', organisationId);
    const former = await createTestUser(db, 'reviewer', organisationId);
    const next = await createTestUser(db, 'reviewer', organisationId);
    const application = await createWaitingApplication(db, organisationId, { active_reviews: 1 });
    const submitted = await createTestReview(db, application, reviewer.id, {
      scores: SAMPLE_SCORES,
    });
    const voided = await createTestReview(db, application, former.id, { voidReason: 'moved' });

    expect(refusalOf(await move(admin.cookie, submitted, next.id))).toBe('409 already_submitted');
    expect(refusalOf(await move(admin.cookie, voided, next.id))).toBe('409 review_void');
  });

  it('is only for Admins of this organisation without a conflict of interest', async () => {
    const reviewer = await signInNewUser(db, app, 'reviewer');
    const { organisationId } = reviewer;
    const stranger = await signInNewUser(db, app, 'admin');
    const withConflict = await signInNewUser(db, app, 'admin', organisationId);
    const next = await createTestUser(db, 'reviewer', organisationId);
    const applicantId = await insertTestApplicant(db, organisationId);
    await createTestConflict(db, organisationId, { userId: withConflict.id, applicantId });
    const application = await createWaitingApplication(db, organisationId, {
      applicant_id: applicantId,
      active_reviews: 1,
    });
    const reviewId = await createTestReview(db, application, reviewer.id);

    expect(refusalOf(await move(reviewer.cookie, reviewId, next.id))).toBe('403 not_allowed');
    expect(refusalOf(await move(stranger.cookie, reviewId, next.id))).toBe('404 not_found');
    expect(refusalOf(await move(withConflict.cookie, reviewId, next.id))).toBe('404 not_found');
  });
});

describe('the named users of an application', () => {
  it('can be extended by an Admin with someone who may review it', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const named = await createTestUser(db, 'reviewer', organisationId);
    const added = await signInNewUser(db, app, 'reviewer', organisationId);
    await createTestUser(db, 'officer', organisationId);
    const application = await createWaitingApplication(db, organisationId, {
      review_group: 'users',
      sent_to_review_by: admin.id,
    });
    await nameTestReviewers(db, application, [named.id]);

    expect((await getChoices(admin.cookie, application.id)).body).toEqual({
      available: [{ id: named.id, name: named.name }],
      addable: [{ id: added.id, name: added.name }],
    });
    const response = await addReviewer(admin.cookie, application.id, added.id);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      reviewPlan: { people: [{ id: named.id }, { id: added.id }], availablePeople: 2 },
    });
    expect(await historyOfApplication(db, application.id)).toEqual([
      {
        action: 'application.reviewer_added',
        actor_user_id: admin.id,
        changes: { reviewerId: { from: null, to: added.id } },
      },
    ]);
    expect((await take(added.cookie, application.id)).status).toBe(201);
  });

  it('are the only group that can be extended, and only in review', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const { id: userId } = await createTestUser(db, 'reviewer', organisationId);
    const ofReviewers = await createWaitingApplication(db, organisationId);
    const scored = await createTestApplication(db, organisationId, 'scored', {
      review_group: 'users',
    });
    for (const { id } of [ofReviewers, scored]) {
      expect(refusalOf(await addReviewer(cookie, id, userId))).toBe('409 wrong_state');
    }
  });

  it('can not include anyone twice, or someone who may not review', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const named = await createTestUser(db, 'reviewer', organisationId);
    const officer = await createTestUser(db, 'officer', organisationId);
    const stranger = await createTestUser(db, 'reviewer');
    const application = await createWaitingApplication(db, organisationId, {
      review_group: 'users',
    });
    await nameTestReviewers(db, application, [named.id]);

    for (const { id } of [named, officer, stranger]) {
      const response = await addReviewer(cookie, application.id, id);
      expect(response.status).toBe(422);
      expect(fieldsOf(response)).toHaveProperty('userId');
    }
  });

  it('can not include an Admin any more once a review was given, because they could read it', async () => {
    const { id: adminId, organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const named = await createTestUser(db, 'reviewer', organisationId);
    const newcomer = await createTestUser(db, 'reviewer', organisationId);
    const application = await createWaitingApplication(db, organisationId, {
      review_group: 'users',
      active_reviews: 1,
    });
    await nameTestReviewers(db, application, [named.id]);
    const readAddable = async () => {
      const response = await getChoices(cookie, application.id);
      return (response.body as ReviewerChoices).addable.map(({ id }) => id);
    };
    expect(await readAddable()).toEqual([adminId, newcomer.id]);

    await createTestReview(db, application, named.id, { scores: SAMPLE_SCORES });

    expect(await readAddable()).toEqual([newcomer.id]);
    const refused = await addReviewer(cookie, application.id, adminId);
    expect(refused.status).toBe(422);
    expect(fieldsOf(refused)).toHaveProperty('userId');
    expect((await addReviewer(cookie, application.id, newcomer.id)).status).toBe(200);
  });

  it('are only for Admins of this organisation without a conflict of interest', async () => {
    const reviewer = await signInNewUser(db, app, 'reviewer');
    const { organisationId } = reviewer;
    const stranger = await signInNewUser(db, app, 'admin');
    const withConflict = await signInNewUser(db, app, 'admin', organisationId);
    const applicantId = await insertTestApplicant(db, organisationId);
    await createTestConflict(db, organisationId, { userId: withConflict.id, applicantId });
    const { id } = await createWaitingApplication(db, organisationId, {
      applicant_id: applicantId,
      review_group: 'users',
    });

    for (const [{ cookie }, expected] of [
      [reviewer, '403 not_allowed'],
      [stranger, '404 not_found'],
      [withConflict, '404 not_found'],
    ] as const) {
      expect(refusalOf(await getChoices(cookie, id))).toBe(expected);
      expect(refusalOf(await addReviewer(cookie, id, reviewer.id))).toBe(expected);
    }
    expect(await historyOfApplication(db, id)).toEqual([]);
  });
});
