import type { ApplicationNumbers, ReviewNumbers } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { actorOf } from '../../src/features/auth/permissions.js';
import { createDashboardService } from '../../src/features/dashboard/dashboard.service.js';
import type { Database } from '../../src/infrastructure/database.js';
import { createTestApplication, insertTestApplicant } from './support/application-factories.js';
import { createTestUser } from './support/factories.js';
import { openDatabase } from './support/resources.js';
import { refusalOf } from './support/responses.js';
import {
  createTestConflict,
  createTestReview,
  createWaitingApplication,
  SAMPLE_SCORES,
} from './support/review-factories.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
});

function getNumbers(cookie: string, part: 'applications' | 'reviews') {
  return request(app).get(`/api/dashboard/${part}`).set('Cookie', cookie);
}

async function readApplicationNumbers(cookie: string): Promise<ApplicationNumbers> {
  const response = await getNumbers(cookie, 'applications');
  expect(response.status).toBe(200);
  return response.body as ApplicationNumbers;
}

describe('the numbers of applications', () => {
  it('count every state and programme, also those without any', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    await createTestApplication(db, organisationId, 'submitted', { programme: null });
    await createTestApplication(db, organisationId, 'scored', { programme: 'health' });
    await createTestApplication(db, organisationId, 'scored', { programme: 'education' });
    await createTestApplication(db, organisationId, 'declined', { programme: 'health' });
    const stranger = await createTestUser(db);
    await createTestApplication(db, stranger.organisationId, 'scored', { programme: 'health' });

    const { byState, byProgramme } = await readApplicationNumbers(cookie);

    expect(byState).toEqual({
      submitted: 1,
      eligibility: 0,
      in_review: 0,
      scored: 2,
      awarded: 0,
      declined: 1,
      disbursed: 0,
    });
    expect(byProgramme).toEqual({
      education: 1,
      health: 2,
      environment: 0,
      arts_culture: 0,
      community: 0,
      other: 0,
    });
  });

  it("leave out applicants that this person has a conflict with, as the list does, but nobody else's", async () => {
    const { organisationId, id: userId, cookie } = await signInNewUser(db, app, 'admin');
    const colleague = await createTestUser(db, 'reviewer', organisationId);
    const [conflicted, other] = [
      await insertTestApplicant(db, organisationId),
      await insertTestApplicant(db, organisationId),
    ];
    await createTestConflict(db, organisationId, { userId, applicantId: conflicted });
    await createTestConflict(db, organisationId, { userId: colleague.id, applicantId: other });
    const received_at = new Date();
    for (const applicant_id of [conflicted, other, other]) {
      const chosen = { applicant_id, received_at, programme: 'health' as const };
      await createTestApplication(db, organisationId, 'scored', chosen);
    }

    const { byState, byProgramme, receivedByMonth } = await readApplicationNumbers(cookie);

    expect(byState.scored).toBe(2);
    expect(byProgramme.health).toBe(2);
    expect(receivedByMonth.reduce((sum, { count }) => sum + count, 0)).toBe(2);
    const list = await request(app).get('/api/applications?state=scored').set('Cookie', cookie);
    expect(list.body).toMatchObject({ total: { count: 2, isExact: true } });
  });

  it("go back twelve months by the organisation's clock", async () => {
    const { organisationId, id } = await createTestUser(db, 'officer');
    // In Auckland, 13 hours ahead, it is January already.
    const now = new Date('2026-12-31T23:30:00.000Z');
    for (const receivedAt of [
      '2026-01-31T10:59:59.999Z', // The last moment of January 2026, which is too long ago.
      '2026-01-31T11:00:00.000Z', // The first of February.
      '2026-12-31T10:59:59.999Z', // The last of December.
      '2026-12-31T11:00:00.000Z', // The first of January 2027.
      '2026-12-31T23:00:00.000Z',
    ]) {
      const received_at = new Date(receivedAt);
      await createTestApplication(db, organisationId, 'submitted', { received_at });
    }

    const service = createDashboardService(db, () => now);
    const actor = actorOf(organisationId, { id, role: 'officer' });
    const { receivedByMonth } = await service.countApplications(actor, 'Pacific/Auckland');

    expect(receivedByMonth).toHaveLength(12);
    expect(receivedByMonth.filter(({ count }) => count > 0)).toEqual([
      { month: '2026-02', count: 1 },
      { month: '2026-12', count: 1 },
      { month: '2027-01', count: 2 },
    ]);
  });
});

it("counts someone's own reviews, without those that don't count any more", async () => {
  const { organisationId, id, cookie } = await signInNewUser(db, app, 'reviewer');
  const colleague = await createTestUser(db, 'reviewer', organisationId);
  for (const details of [{}, { scores: SAMPLE_SCORES }, { scores: SAMPLE_SCORES }]) {
    const application = await createWaitingApplication(db, organisationId);
    await createTestReview(db, application, id, details);
    await createTestReview(db, application, colleague.id);
  }
  const moved = await createWaitingApplication(db, organisationId);
  await createTestReview(db, moved, id, { voidReason: 'moved' });

  const response = await getNumbers(cookie, 'reviews');

  expect(response.body).toEqual({ pending: 1, submitted: 2 } satisfies ReviewNumbers);
});

it('shows each role only the numbers it may see', async () => {
  const officer = await signInNewUser(db, app, 'officer');
  const reviewer = await signInNewUser(db, app, 'reviewer');

  expect(refusalOf(await getNumbers(reviewer.cookie, 'applications'))).toBe('403 not_allowed');
  expect(refusalOf(await getNumbers(officer.cookie, 'reviews'))).toBe('403 not_allowed');
});
