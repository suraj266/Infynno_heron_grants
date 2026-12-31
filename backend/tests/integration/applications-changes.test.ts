import type { ApplicationDetail, ExtractedValues, UpdateApplicationInput } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { createTestApplication, insertTestApplicant } from './support/application-factories.js';
import { createTestUser, deactivateTestUser } from './support/factories.js';
import { historyOfApplication } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { fieldsOf, refusalOf } from './support/responses.js';
import { createTestApp, createTwoTestApps, signIn, signInNewUser } from './support/test-app.js';

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
});

function pickUp(cookie: string, id: number, version = 1, to = app) {
  return request(to)
    .post(`/api/applications/${id}/pick-up`)
    .set('Cookie', cookie)
    .send({ version });
}

function assign(cookie: string, id: number, officerId: number, version = 1) {
  return request(app)
    .post(`/api/applications/${id}/assign`)
    .set('Cookie', cookie)
    .send({ version, officerId });
}

function update(cookie: string, id: number, input: Partial<UpdateApplicationInput>) {
  return request(app)
    .patch(`/api/applications/${id}`)
    .set('Cookie', cookie)
    .send({ version: 1, ...input });
}

async function readApplication(cookie: string, id: number): Promise<ApplicationDetail> {
  const response = await request(app).get(`/api/applications/${id}`).set('Cookie', cookie);
  return response.body as ApplicationDetail;
}

describe('picking up an application', () => {
  it('moves it to Eligibility and makes the caller responsible', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const { id } = await createTestApplication(db, officer.organisationId);

    const response = await pickUp(officer.cookie, id);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      state: 'eligibility',
      assignedOfficer: { id: officer.id, name: officer.name },
      version: 2,
      actions: ['edit', 'decline'],
    });
    expect(await historyOfApplication(db, id)).toEqual([
      {
        action: 'application.status_changed',
        actor_user_id: officer.id,
        changes: {
          state: { from: 'submitted', to: 'eligibility' },
          assignedOfficerId: { from: null, to: officer.id },
        },
      },
    ]);
  });

  it('waits until reading the PDF has ended, also if that failed', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const pickUpWhen = async (processing_status: 'queued' | 'processing' | 'failed') => {
      const { id } = await createTestApplication(db, organisationId, 'submitted', {
        processing_status,
      });
      return pickUp(cookie, id);
    };

    expect(refusalOf(await pickUpWhen('queued'))).toBe('409 still_reading');
    expect(refusalOf(await pickUpWhen('processing'))).toBe('409 still_reading');
    expect((await pickUpWhen('failed')).status).toBe(200);
  });

  it('works for one of two people who do it at once in two copies of the API', async () => {
    const { organisationId, ...first } = await signInNewUser(db, app, 'officer');
    const second = await createTestUser(db, 'officer', organisationId);
    const [copy1, copy2] = await createTwoTestApps();
    const cookie1 = await signIn(copy1.app, first.email);
    const cookie2 = await signIn(copy2.app, second.email);

    // Several rounds, because the two could miss each other by chance.
    for (let round = 0; round < 5; round += 1) {
      const { id } = await createTestApplication(db, organisationId);

      const responses = await Promise.all([
        pickUp(cookie1, id, 1, copy1.app),
        pickUp(cookie2, id, 1, copy2.app),
      ]);

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      const winner = responses[0].status === 200 ? first.id : second.id;
      expect(await readApplication(first.cookie, id)).toMatchObject({
        assignedOfficer: { id: winner },
        version: 2,
      });
      expect(await historyOfApplication(db, id)).toHaveLength(1);
    }
  });

  it('is refused once someone else has', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const { id, officerId } = await createTestApplication(db, organisationId, 'eligibility');

    expect(refusalOf(await pickUp(cookie, id))).toBe('409 wrong_state');
    expect((await readApplication(cookie, id)).assignedOfficer?.id).toBe(officerId);
  });

  it('is refused if the page showed an older version', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const { id } = await createTestApplication(db, organisationId, 'submitted', { version: 2 });
    expect(refusalOf(await pickUp(cookie, id, 1))).toBe('409 stale_version');
  });
});

describe('assigning an application', () => {
  it('starts Eligibility for a Submitted one', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const officer = await createTestUser(db, 'officer', admin.organisationId);
    const { id } = await createTestApplication(db, admin.organisationId);

    const response = await assign(admin.cookie, id, officer.id);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      state: 'eligibility',
      assignedOfficer: { id: officer.id },
      version: 2,
    });
    expect(await historyOfApplication(db, id)).toMatchObject([
      { action: 'application.status_changed', actor_user_id: admin.id },
    ]);
  });

  it('hands it to someone else during Eligibility', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const officer = await createTestUser(db, 'officer', admin.organisationId);
    const { id, officerId } = await createTestApplication(db, admin.organisationId, 'eligibility');

    const response = await assign(admin.cookie, id, officer.id);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      state: 'eligibility',
      assignedOfficer: { id: officer.id },
      version: 2,
    });
    expect(await historyOfApplication(db, id)).toEqual([
      {
        action: 'application.updated',
        actor_user_id: admin.id,
        changes: { assignedOfficerId: { from: officerId, to: officer.id } },
      },
    ]);
  });

  it('needs an active user of the organisation who may process applications', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const { id, officerId } = await createTestApplication(db, organisationId, 'eligibility');
    const reviewer = await createTestUser(db, 'reviewer', organisationId);
    const stranger = await createTestUser(db, 'officer');
    const formerOfficer = await createTestUser(db, 'officer', organisationId);
    await deactivateTestUser(db, formerOfficer.id);

    for (const unsuitable of [reviewer.id, stranger.id, formerOfficer.id, 999_999_999]) {
      const response = await assign(cookie, id, unsuitable);
      expect(response.status).toBe(422);
      expect(fieldsOf(response)).toEqual({
        officerId: 'Choose an active user who may process applications',
      });
    }
    expect(await readApplication(cookie, id)).toMatchObject({
      assignedOfficer: { id: officerId },
      version: 1,
    });
  });

  it('refuses the person who is already responsible', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const { id, officerId } = await createTestApplication(db, organisationId, 'eligibility');
    const response = await assign(cookie, id, officerId ?? 0);
    expect(fieldsOf(response)).toEqual({
      officerId: 'This application is already assigned to them',
    });
  });

  it('is refused while the PDF is being read, and once it is in review', async () => {
    const { id: adminId, organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const reading = await createTestApplication(db, organisationId, 'submitted', {
      processing_status: 'processing',
    });
    const inReview = await createTestApplication(db, organisationId, 'in_review');

    expect(refusalOf(await assign(cookie, reading.id, adminId))).toBe('409 still_reading');
    expect(refusalOf(await assign(cookie, inReview.id, adminId))).toBe('409 wrong_state');
  });
});

describe('correcting an application', () => {
  it('changes only what is sent, and keeps what was read from the PDF', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const read = { value: 500_000, confidence: 0.8, sourceText: '£5,000', warning: null };
    const extracted: Partial<ExtractedValues> = { amountRequestedMinor: read };
    const { id } = await createTestApplication(db, officer.organisationId, 'eligibility', {
      assigned_officer_id: officer.id,
      document: { extracted_values: JSON.stringify(extracted) },
    });

    const response = await update(officer.cookie, id, {
      amountRequestedMinor: 650_000,
      contactEmail: null,
      // The same as before, so it doesn't belong in the history.
      programme: 'community',
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      amountRequestedMinor: 650_000,
      contactEmail: null,
      projectTitle: 'A garden for everyone',
      extracted,
      version: 2,
    });
    expect(await historyOfApplication(db, id)).toEqual([
      {
        action: 'application.updated',
        actor_user_id: officer.id,
        changes: {
          amountRequestedMinor: { from: 500_000, to: 650_000 },
          contactEmail: { from: 'hello@charity.example', to: null },
        },
      },
    ]);
  });

  it('does nothing if every value is already the same', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const { id } = await createTestApplication(db, officer.organisationId, 'eligibility', {
      assigned_officer_id: officer.id,
    });

    const response = await update(officer.cookie, id, {
      projectStartDate: '2027-04-01',
      amountRequestedMinor: 500_000,
      applicantId: null,
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ version: 1 });
    expect(await historyOfApplication(db, id)).toEqual([]);
  });

  it('links and unlinks an applicant', async () => {
    const { id: officerId, organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const applicantId = await insertTestApplicant(db, organisationId, { type: 'school' });
    const { id } = await createTestApplication(db, organisationId, 'eligibility', {
      assigned_officer_id: officerId,
    });

    const linked = await update(cookie, id, { applicantId });
    expect(linked.body).toMatchObject({
      applicant: { id: applicantId, name: 'Test charity', type: 'school' },
    });

    const unlinked = await update(cookie, id, { version: 2, applicantId: null });
    expect(unlinked.body).toMatchObject({ applicant: null, version: 3 });
  });

  it('cannot link an applicant of another organisation', async () => {
    const { id: officerId, organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const stranger = await createTestUser(db);
    const applicantOfStranger = await insertTestApplicant(db, stranger.organisationId);
    const { id } = await createTestApplication(db, organisationId, 'eligibility', {
      assigned_officer_id: officerId,
    });

    const response = await update(cookie, id, {
      applicantId: applicantOfStranger,
      projectTitle: 'Another title',
    });

    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual({ applicantId: 'Choose an applicant from the list' });
    expect(await readApplication(cookie, id)).toMatchObject({
      projectTitle: 'A garden for everyone',
      version: 1,
    });
  });

  it('is up to the person responsible, or an Admin', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const admin = await signInNewUser(db, app, 'admin', organisationId);
    const { id } = await createTestApplication(db, organisationId, 'eligibility');
    const input = { projectTitle: 'Another title' };

    expect(refusalOf(await update(cookie, id, input))).toBe('403 not_assigned');
    expect((await update(admin.cookie, id, input)).status).toBe(200);
  });

  it('is possible only during Eligibility', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    for (const state of ['submitted', 'in_review', 'awarded'] as const) {
      const { id } = await createTestApplication(db, organisationId, state);
      const response = await update(cookie, id, { projectTitle: 'Another title' });
      expect(refusalOf(response)).toBe('409 wrong_state');
    }
  });

  it('does not overwrite what someone else saved in between', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const { id } = await createTestApplication(db, organisationId, 'eligibility');
    await update(cookie, id, { projectTitle: 'Saved first' });

    const response = await update(cookie, id, { projectTitle: 'Saved second' });

    expect(refusalOf(response)).toBe('409 stale_version');
    expect((await readApplication(cookie, id)).projectTitle).toBe('Saved first');
  });

  it('refuses values that make no sense', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const { id } = await createTestApplication(db, organisationId, 'eligibility');
    const response = await update(cookie, id, { amountRequestedMinor: 0, durationMonths: -1 });
    expect(response.status).toBe(422);
    expect(Object.keys(fieldsOf(response) ?? {}).sort()).toEqual([
      'amountRequestedMinor',
      'durationMonths',
    ]);
  });

  it('refuses text and dates that the database could not store', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const { id } = await createTestApplication(db, organisationId, 'eligibility');
    const response = await update(cookie, id, {
      // Half of an emoji, which is what is left when a text is cut in the middle of it.
      projectTitle: '\ud83c garden',
      projectStartDate: '0000-01-01',
    });
    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual({
      projectTitle: "Remove the characters that can't be shown",
      projectStartDate: 'Enter a date between the years 2000 and 2100',
    });
  });
});

describe('who may change applications', () => {
  it('leaves out people without the permission', async () => {
    const { id: officerId, organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const reviewer = await signInNewUser(db, app, 'reviewer', organisationId);
    const { id } = await createTestApplication(db, organisationId);

    for (const response of [
      await pickUp(reviewer.cookie, id),
      await update(reviewer.cookie, id, { projectTitle: 'Another title' }),
      await assign(cookie, id, officerId),
    ]) {
      expect(refusalOf(response)).toBe('403 not_allowed');
    }
  });

  it('hides the applications of another organisation', async () => {
    const stranger = await signInNewUser(db, app, 'admin');
    const { organisationId } = await createTestUser(db);
    const { id } = await createTestApplication(db, organisationId);

    for (const response of [
      await pickUp(stranger.cookie, id),
      await update(stranger.cookie, id, { projectTitle: 'Another title' }),
      await assign(stranger.cookie, id, stranger.id),
    ]) {
      expect(refusalOf(response)).toBe('404 not_found');
    }
    expect(await historyOfApplication(db, id)).toEqual([]);
  });
});
