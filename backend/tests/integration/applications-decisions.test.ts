import type {
  ApplicationDetail,
  CreateRuleInput,
  ReviewPreparation,
  ReviewRule,
} from '@heron/shared';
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
import { historyOfApplication } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { errorOf, fieldsOf, refusalOf } from './support/responses.js';
import { createTestConflict } from './support/review-factories.js';
import { createTestRound } from './support/round-factories.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
});

function acceptLate(cookie: string, id: number, reason = 'The post was late', version = 1) {
  return post(cookie, `/api/applications/${id}/accept-late`, { version, reason });
}

function sendToReview(cookie: string, id: number, version = 1) {
  return post(cookie, `/api/applications/${id}/send-to-review`, { version });
}

function decline(cookie: string, id: number, reason = 'Outside our area', version = 1) {
  return post(cookie, `/api/applications/${id}/decline`, { version, reason });
}

function award(cookie: string, id: number, amountMinor = 500_000, version = 1) {
  return post(cookie, `/api/applications/${id}/award`, { version, amountMinor });
}

function post(cookie: string, path: string, body: object) {
  return request(app).post(path).set('Cookie', cookie).send(body);
}

async function readApplication(cookie: string, id: number): Promise<ApplicationDetail> {
  const response = await request(app).get(`/api/applications/${id}`).set('Cookie', cookie);
  return response.body as ApplicationDetail;
}

/** An application in Eligibility that has everything it needs for a review. */
async function createReadyApplication(
  organisationId: number,
  values: Parameters<typeof createTestApplication>[3] = {},
): Promise<TestApplication> {
  return createTestApplication(db, organisationId, 'eligibility', {
    applicant_id: await insertTestApplicant(db, organisationId),
    ...values,
  });
}

/** Adds a rule for every charity, unless the test chooses other conditions. */
async function createRule(
  cookie: string,
  outcome: CreateRuleInput['outcome'],
  values: Partial<CreateRuleInput> = {},
): Promise<ReviewRule> {
  const response = await post(cookie, '/api/rules', {
    name: 'Charities',
    matchMode: 'all',
    conditions: [{ field: 'applicant_type', operator: 'equals', value: 'charity' }],
    outcome,
    ...values,
  });
  expect(response.status).toBe(201);
  return response.body as ReviewRule;
}

async function awardedInRound(roundId: number): Promise<number> {
  const { awarded_minor } = await db
    .selectFrom('funding_rounds')
    .select('awarded_minor')
    .where('id', '=', roundId)
    .executeTakeFirstOrThrow();
  return awarded_minor;
}

describe('sending to review', () => {
  it('asks for 2 reviews by Reviewers if no rule matches', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const { organisationId } = officer;
    const admin = await signInNewUser(db, app, 'admin', organisationId);
    await createTestUser(db, 'reviewer', organisationId);
    await createRule(
      admin.cookie,
      { type: 'decline', reason: 'Too large' },
      { conditions: [{ field: 'amount', operator: 'greater_than', value: 500_000 }] },
    );
    const { id } = await createReadyApplication(organisationId, {
      assigned_officer_id: officer.id,
    });

    const response = await sendToReview(officer.cookie, id);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      state: 'in_review',
      version: 2,
      priority: 'normal',
      decidingRule: null,
      sentToReview: { by: { id: officer.id, name: officer.name } },
      // There aren't enough people yet, which the page warns about. It doesn't stop anyone.
      reviewPlan: { required: 2, group: 'reviewers', openPlaces: 2, availablePeople: 1 },
      actions: [],
    });
    expect(await historyOfApplication(db, id)).toEqual([
      {
        action: 'application.status_changed',
        actor_user_id: officer.id,
        changes: {
          state: { from: 'eligibility', to: 'in_review' },
          rule: { from: null, to: 'Default rule' },
          requiredReviews: { from: null, to: 2 },
          reviewGroup: { from: null, to: 'reviewers' },
          priority: { from: null, to: 'normal' },
        },
      },
    ]);
  });

  it('asks the people that a rule names', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const reviewer = await createTestUser(db, 'reviewer', organisationId);
    const admin = await createTestUser(db, 'admin', organisationId);
    await createTestUser(db, 'reviewer', organisationId);
    const rule = await createRule(cookie, {
      type: 'require_reviews',
      reviews: 1,
      group: 'users',
      userIds: [reviewer.id, admin.id],
      priority: 'urgent',
    });
    const { id } = await createReadyApplication(organisationId);

    const response = await sendToReview(cookie, id);

    const people = [
      { id: admin.id, name: admin.name },
      { id: reviewer.id, name: reviewer.name },
    ];
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      state: 'in_review',
      priority: 'urgent',
      decidingRule: { id: rule.id, name: 'Charities', outcome: { people } },
      reviewPlan: { required: 1, group: 'users', people, openPlaces: 1, availablePeople: 2 },
    });
    expect((await historyOfApplication(db, id))[0]?.changes).toMatchObject({
      rule: { from: null, to: 'Charities' },
      reviewGroup: { from: null, to: 'users' },
    });
  });

  it('asks other Admins than the sender if a rule wants reviews by Admins', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    await createTestUser(db, 'admin', organisationId);
    await createRule(cookie, {
      type: 'require_reviews',
      reviews: 3,
      group: 'admins',
      userIds: [],
      priority: 'low',
    });
    const { id } = await createReadyApplication(organisationId);

    expect((await sendToReview(cookie, id)).body).toMatchObject({
      priority: 'low',
      reviewPlan: { required: 3, group: 'admins', people: [], availablePeople: 1 },
    });
  });

  it('declines the application if a rule says so', async () => {
    const { id: adminId, organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const rule = await createRule(cookie, { type: 'decline', reason: 'Charities wait until May' });
    const { id } = await createReadyApplication(organisationId);

    const response = await sendToReview(cookie, id);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      state: 'declined',
      version: 2,
      decidingRule: { id: rule.id, name: 'Charities' },
      decision: { awardedMinor: null, declineReason: 'Charities wait until May' },
      reviewPlan: null,
      sentToReview: null,
      actions: [],
    });
    expect(await historyOfApplication(db, id)).toEqual([
      {
        action: 'application.status_changed',
        actor_user_id: adminId,
        changes: {
          state: { from: 'eligibility', to: 'declined' },
          rule: { from: null, to: 'Charities' },
          declineReason: { from: null, to: 'Charities wait until May' },
        },
      },
    ]);
  });

  it('keeps the rule as it was, whatever happens to it later', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const [first, second] = [
      await createTestUser(db, 'reviewer', organisationId),
      await createTestUser(db, 'reviewer', organisationId),
    ];
    const outcome: CreateRuleInput['outcome'] = {
      type: 'require_reviews',
      reviews: 1,
      group: 'users',
      userIds: [first.id],
      priority: 'high',
    };
    const rule = await createRule(cookie, outcome);
    const sent = await createReadyApplication(organisationId);
    await sendToReview(cookie, sent.id);
    const before = await readApplication(cookie, sent.id);

    const edit = {
      version: rule.version,
      name: 'Renamed',
      outcome: { ...outcome, userIds: [second.id], priority: 'low' },
    };
    const edited = await request(app)
      .patch(`/api/rules/${rule.id}`)
      .set('Cookie', cookie)
      .send(edit);
    expect(edited.status).toBe(200);
    const sentAfterEdit = await createReadyApplication(organisationId);
    await sendToReview(cookie, sentAfterEdit.id);
    const deleted = await request(app).delete(`/api/rules/${rule.id}`).set('Cookie', cookie);
    expect(deleted.status).toBe(204);
    const sentAfterDelete = await createReadyApplication(organisationId);
    await sendToReview(cookie, sentAfterDelete.id);

    expect(before.decidingRule).toMatchObject({ name: 'Charities' });
    expect(await readApplication(cookie, sent.id)).toEqual(before);
    expect(await readApplication(cookie, sentAfterEdit.id)).toMatchObject({
      priority: 'low',
      decidingRule: { name: 'Renamed' },
      reviewPlan: { people: [{ id: second.id }] },
    });
    expect((await readApplication(cookie, sentAfterDelete.id)).decidingRule).toBeNull();
  });

  it.each<[ReviewPreparation, object]>([
    ['link_applicant', { applicant_id: null }],
    ['enter_amount', { amount_requested_minor: null }],
    ['choose_programme', { programme: null }],
  ])('waits for someone to %s', async (missing, values) => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const { id } = await createReadyApplication(organisationId, values);

    const response = await sendToReview(cookie, id);

    expect(refusalOf(response)).toBe('409 not_ready_for_review');
    expect(errorOf(response).details).toEqual({ missing: [missing] });
    expect(await readApplication(cookie, id)).toMatchObject({ state: 'eligibility', version: 1 });
  });

  it('is up to the person responsible, or an Admin', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const { id } = await createReadyApplication(organisationId);
    expect(refusalOf(await sendToReview(cookie, id))).toBe('403 not_assigned');
  });
});

describe('a late application', () => {
  /** An application that arrived this long after its round closed. */
  async function receivedAfterClosing(organisationId: number, ms: number): Promise<number> {
    const round = await createTestRound(db, organisationId, { closesOn: '2026-11-30' });
    const { id } = await createReadyApplication(organisationId, {
      round_id: round.id,
      received_at: new Date(round.closesAt.getTime() + ms),
    });
    return id;
  }

  it('is one received at the closing moment, and not a millisecond before', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const onTime = await receivedAfterClosing(organisationId, -1);
    expect((await sendToReview(cookie, onTime)).status).toBe(200);

    for (const ms of [0, 1]) {
      const id = await receivedAfterClosing(organisationId, ms);
      const refused = await sendToReview(cookie, id);
      expect(refusalOf(refused)).toBe('409 not_ready_for_review');
      expect(errorOf(refused).details).toEqual({ missing: ['accept_late'] });

      expect((await acceptLate(cookie, id)).status).toBe(200);
      expect((await sendToReview(cookie, id, 2)).body).toMatchObject({ state: 'in_review' });
    }
  });

  it('is accepted by an Admin, with a reason', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const id = await receivedAfterClosing(admin.organisationId, 60_000);

    const response = await acceptLate(admin.cookie, id, 'Our own form was offline');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      state: 'eligibility',
      version: 2,
      isLate: true,
      lateAccepted: { reason: 'Our own form was offline' },
      beforeReview: [],
    });
    expect(await historyOfApplication(db, id)).toEqual([
      {
        action: 'application.late_accepted',
        actor_user_id: admin.id,
        changes: { reason: { from: null, to: 'Our own form was offline' } },
      },
    ]);
  });

  it('can be accepted once, and only if it is late', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const onTime = await receivedAfterClosing(organisationId, -1);
    const late = await receivedAfterClosing(organisationId, 0);
    await acceptLate(cookie, late);

    expect(refusalOf(await acceptLate(cookie, onTime))).toBe('409 wrong_state');
    expect(refusalOf(await acceptLate(cookie, late, 'Another reason', 2))).toBe('409 wrong_state');
    expect((await readApplication(cookie, late)).lateAccepted?.reason).toBe('The post was late');
  });
});

describe('declining an application', () => {
  it('during Eligibility is up to the person responsible, or an Admin', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const { organisationId } = officer;
    const admin = await signInNewUser(db, app, 'admin', organisationId);
    const own = await createTestApplication(db, organisationId, 'eligibility', {
      assigned_officer_id: officer.id,
    });
    const ofSomeoneElse = await createTestApplication(db, organisationId, 'eligibility');

    const response = await decline(officer.cookie, own.id, 'Not a charity\r\nNo answer');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      state: 'declined',
      version: 2,
      decision: { awardedMinor: null, declineReason: 'Not a charity\nNo answer' },
      decidingRule: null,
    });
    expect(await historyOfApplication(db, own.id)).toEqual([
      {
        action: 'application.status_changed',
        actor_user_id: officer.id,
        changes: {
          state: { from: 'eligibility', to: 'declined' },
          declineReason: { from: null, to: 'Not a charity\nNo answer' },
        },
      },
    ]);
    expect(refusalOf(await decline(officer.cookie, ofSomeoneElse.id))).toBe('403 not_assigned');
    expect((await decline(admin.cookie, ofSomeoneElse.id)).status).toBe(200);
  });

  it('after the reviews is up to an Admin, and keeps the score', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const { organisationId } = officer;
    const admin = await signInNewUser(db, app, 'admin', organisationId);
    const { id } = await createTestApplication(db, organisationId, 'scored', {
      assigned_officer_id: officer.id,
    });

    expect(refusalOf(await decline(officer.cookie, id))).toBe('403 not_allowed');
    expect((await decline(admin.cookie, id)).body).toMatchObject({
      state: 'declined',
      finalScore: '7.50',
      decision: { declineReason: 'Outside our area' },
    });
  });

  it('is refused in every other state', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    for (const state of ['submitted', 'in_review', 'awarded', 'declined', 'disbursed'] as const) {
      const { id } = await createTestApplication(db, organisationId, state);
      expect(refusalOf(await decline(cookie, id)), state).toBe('409 wrong_state');
    }
  });

  it('needs a reason', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const { id } = await createTestApplication(db, organisationId, 'eligibility');
    expect(fieldsOf(await decline(cookie, id, '  '))).toEqual({ reason: 'Enter a reason' });
  });
});

describe('awarding a grant', () => {
  it('may use up the amount requested and the budget exactly', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const round = await createTestRound(db, organisationId, { budgetMinor: 500_000 });
    const { id } = await createTestApplication(db, organisationId, 'scored', {
      round_id: round.id,
      amount_requested_minor: 500_000,
    });

    const response = await award(admin.cookie, id, 500_000);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      state: 'awarded',
      version: 2,
      decision: { awardedMinor: 500_000, declineReason: null },
      actions: ['record_payment'],
    });
    expect(await awardedInRound(round.id)).toBe(500_000);
    expect(await historyOfApplication(db, id)).toEqual([
      {
        action: 'application.status_changed',
        actor_user_id: admin.id,
        changes: {
          state: { from: 'scored', to: 'awarded' },
          awardedMinor: { from: null, to: 500_000 },
        },
      },
    ]);
  });

  it('is refused for more than the amount requested, or nothing', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const { id, roundId } = await createTestApplication(db, organisationId, 'scored', {
      amount_requested_minor: 500_000,
    });

    const tooMuch = await award(cookie, id, 500_001);
    const nothing = await award(cookie, id, 0);

    expect([tooMuch.status, nothing.status]).toEqual([422, 422]);
    expect(fieldsOf(tooMuch)).toEqual({
      amountMinor: "The award can't be more than the £5,000.00 requested",
    });
    expect(fieldsOf(nothing)).toEqual({ amountMinor: 'Enter an amount above 0' });
    expect(await awardedInRound(roundId)).toBe(0);
  });

  it('is refused if it would take the round over its budget, and says what is left', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const round = await createTestRound(db, organisationId, {
      budgetMinor: 900_000,
      currency: 'EUR',
    });
    await createTestApplication(db, organisationId, 'awarded', {
      round_id: round.id,
      amount_requested_minor: 400_000,
    });
    const { id } = await createTestApplication(db, organisationId, 'scored', {
      round_id: round.id,
      amount_requested_minor: 600_000,
    });

    const response = await award(cookie, id, 500_001);

    expect(response.status).toBe(409);
    expect(errorOf(response)).toMatchObject({
      code: 'budget_exceeded',
      message: 'This award would take the round over its budget. €5,000.00 is left.',
      details: { remaining_minor: 500_000 },
    });
    expect(await awardedInRound(round.id)).toBe(400_000);
    expect(await readApplication(cookie, id)).toMatchObject({ state: 'scored', version: 1 });
    expect(await historyOfApplication(db, id)).toEqual([]);
  });

  it('is possible only with a final score', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    for (const state of ['eligibility', 'in_review', 'awarded', 'declined'] as const) {
      const { id } = await createTestApplication(db, organisationId, state);
      expect(refusalOf(await award(cookie, id)), state).toBe('409 wrong_state');
    }
  });
});

describe('who may decide', () => {
  it('leaves out people without the permission', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const { organisationId } = officer;
    const reviewer = await signInNewUser(db, app, 'reviewer', organisationId);
    const { id } = await createTestApplication(db, organisationId, 'scored');

    for (const response of [
      await acceptLate(reviewer.cookie, id),
      await sendToReview(reviewer.cookie, id),
      await decline(reviewer.cookie, id),
      await award(reviewer.cookie, id),
      await acceptLate(officer.cookie, id),
      await award(officer.cookie, id),
    ]) {
      expect(refusalOf(response)).toBe('403 not_allowed');
    }
  });

  it('hides the applications of another organisation, and of an applicant with a conflict', async () => {
    const { organisationId } = await createTestUser(db);
    const stranger = await signInNewUser(db, app, 'admin');
    const partial = await signInNewUser(db, app, 'admin', organisationId);
    const applicantId = await insertTestApplicant(db, organisationId);
    await createTestConflict(db, organisationId, { userId: partial.id, applicantId });
    const { id } = await createTestApplication(db, organisationId, 'scored', {
      applicant_id: applicantId,
    });

    for (const { cookie } of [stranger, partial]) {
      for (const response of [
        await acceptLate(cookie, id),
        await sendToReview(cookie, id),
        await decline(cookie, id),
        await award(cookie, id),
      ]) {
        expect(refusalOf(response)).toBe('404 not_found');
      }
    }
    expect(await historyOfApplication(db, id)).toEqual([]);
  });

  it('leaves out whoever has not seen the last change', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const ready = await createReadyApplication(organisationId, { version: 2 });
    const scored = await createTestApplication(db, organisationId, 'scored', { version: 2 });

    for (const response of [
      await acceptLate(cookie, ready.id),
      await sendToReview(cookie, ready.id),
      await decline(cookie, ready.id),
      await award(cookie, scored.id),
    ]) {
      expect(refusalOf(response)).toBe('409 stale_version');
    }
  });
});
