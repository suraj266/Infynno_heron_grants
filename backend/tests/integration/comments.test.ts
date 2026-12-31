import type { ApplicationComments, ApplicationHistory } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { createTestApplication, insertTestApplicant } from './support/application-factories.js';
import { createTestUser, deactivateTestUser } from './support/factories.js';
import { openDatabase } from './support/resources.js';
import { fieldsOf, refusalOf } from './support/responses.js';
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

interface SignedIn {
  cookie: string;
}

function getComments({ cookie }: SignedIn, applicationId: number) {
  return request(app).get(`/api/applications/${applicationId}/comments`).set('Cookie', cookie);
}

function postComment({ cookie }: SignedIn, applicationId: number, body: object) {
  return request(app)
    .post(`/api/applications/${applicationId}/comments`)
    .set('Cookie', cookie)
    .send(body);
}

async function readComments(user: SignedIn, applicationId: number): Promise<ApplicationComments> {
  const response = await getComments(user, applicationId);
  expect(response.status).toBe(200);
  return response.body as ApplicationComments;
}

async function comment(user: SignedIn, applicationId: number, body: string): Promise<void> {
  expect((await postComment(user, applicationId, { body })).status).toBe(201);
}

const textsOf = ({ comments }: ApplicationComments) => comments.map(({ body }) => body);
const idsOf = ({ mentionable }: ApplicationComments) => mentionable.map(({ id }) => id).toSorted();

/** An Officer, an Admin, and an application that nobody reviews yet. */
async function createScene() {
  const officer = await signInNewUser(db, app, 'officer');
  const { organisationId } = officer;
  const admin = await signInNewUser(db, app, 'admin', organisationId);
  const application = await createTestApplication(db, organisationId, 'eligibility', {
    assigned_officer_id: officer.id,
  });
  return { officer, admin, organisationId, application };
}

describe('a comment', () => {
  it('is saved with its author and whom it mentions, oldest first', async () => {
    const { officer, admin, application } = await createScene();
    await comment(officer, application.id, '  Is the budget right?\r\nIt looks high.  ');
    const response = await postComment(officer, application.id, {
      body: `@${admin.name} can you check?`,
      mentionedUserIds: [admin.id, admin.id],
    });

    expect(response.status).toBe(201);
    const author = { id: officer.id, name: officer.name };
    expect(response.body).toMatchObject({
      comments: [
        { author, body: 'Is the budget right?\nIt looks high.', mentions: [] },
        {
          author,
          body: `@${admin.name} can you check?`,
          mentions: [{ id: admin.id, name: admin.name }],
        },
      ],
      areOthersHidden: false,
      mentionable: [{ id: admin.id, name: admin.name }],
    });
    expect((await readComments(admin, application.id)).comments).toHaveLength(2);
  });

  it('is in the history without its text', async () => {
    const { officer, admin, application } = await createScene();
    await comment(officer, application.id, 'Between us');

    const response = await request(app)
      .get(`/api/applications/${application.id}/history`)
      .set('Cookie', admin.cookie);
    expect((response.body as ApplicationHistory).entries).toMatchObject([
      { action: 'comment.added', actor: { name: officer.name }, changes: {} },
    ]);
    expect(response.text).not.toContain('Between us');
  });

  it.each([
    ['nothing but spaces', { body: ' \n ' }, 'body'],
    ['too much text', { body: 'a'.repeat(2001) }, 'body'],
    ['characters nobody can see', { body: 'a\u0000b' }, 'body'],
    ['too many mentions', { body: 'a', mentionedUserIds: Array(51).fill(1) }, 'mentionedUserIds'],
  ])('is refused with %s', async (_what, body, field) => {
    const { officer, application } = await createScene();
    const response = await postComment(officer, application.id, body);
    expect(refusalOf(response)).toBe('422 validation_failed');
    expect(fieldsOf(response)).toHaveProperty(field);
    expect(textsOf(await readComments(officer, application.id))).toEqual([]);
  });

  it('can have 2,000 characters, also of the kind that take the most room', async () => {
    const { officer, application } = await createScene();
    const body = '\u{1F426}'.repeat(1000);
    await comment(officer, application.id, body);
    expect(textsOf(await readComments(officer, application.id))).toEqual([body]);
  });
});

describe('who can take part', () => {
  it('is nobody who may not see the application', async () => {
    const { officer, organisationId, application } = await createScene();
    const applicantId = await insertTestApplicant(db, organisationId);
    await db
      .updateTable('applications')
      .set({ applicant_id: applicantId })
      .where('id', '=', application.id)
      .execute();
    await comment(officer, application.id, 'For us');

    const reviewer = await signInNewUser(db, app, 'reviewer', organisationId);
    const stranger = await signInNewUser(db, app, 'admin');
    const conflicted = await signInNewUser(db, app, 'admin', organisationId);
    await createTestConflict(db, organisationId, { userId: conflicted.id, applicantId });
    for (const user of [reviewer, stranger, conflicted]) {
      expect(refusalOf(await getComments(user, application.id))).toBe('404 not_found');
      const refused = await postComment(user, application.id, { body: 'Me too' });
      expect(refusalOf(refused)).toBe('404 not_found');
    }
    expect(textsOf(await readComments(officer, application.id))).toEqual(['For us']);
  });

  it('needs a session', async () => {
    const { application } = await createScene();
    const response = await request(app).get(`/api/applications/${application.id}/comments`);
    expect(response.status).toBe(401);
  });

  it('leaves out the comments of others for someone who could still give a review', async () => {
    const { officer, organisationId } = await createScene();
    const waiting = await signInNewUser(db, app, 'reviewer', organisationId);
    const done = await signInNewUser(db, app, 'reviewer', organisationId);
    const application = await createWaitingApplication(db, organisationId, {
      sent_to_review_by: officer.id,
      active_reviews: 1,
    });
    await createTestReview(db, application, done.id, { scores: SAMPLE_SCORES });
    await comment(done, application.id, 'I gave it an 8');
    await comment(waiting, application.id, 'Looking at it');

    const hidden = await readComments(waiting, application.id);
    expect(hidden.areOthersHidden).toBe(true);
    expect(textsOf(hidden)).toEqual(['Looking at it']);
    for (const user of [officer, done]) {
      const all = await readComments(user, application.id);
      expect(all.areOthersHidden).toBe(false);
      expect(textsOf(all)).toEqual(['I gave it an 8', 'Looking at it']);
    }

    // Their own review opens the comments for them.
    await createTestReview(db, application, waiting.id, { scores: SAMPLE_SCORES });
    expect(textsOf(await readComments(waiting, application.id))).toHaveLength(2);
  });
});

describe('whom a comment can mention', () => {
  it('is everyone else who can read all the comments', async () => {
    const { officer, admin, organisationId } = await createScene();
    const applicantId = await insertTestApplicant(db, organisationId);
    const application = await createWaitingApplication(db, organisationId, {
      sent_to_review_by: officer.id,
      active_reviews: 1,
      applicant_id: applicantId,
      assigned_officer_id: officer.id,
    });
    const done = await createTestUser(db, 'reviewer', organisationId);
    await createTestReview(db, application, done.id, { scores: SAMPLE_SCORES });
    const left = await createTestUser(db, 'officer', organisationId);
    await deactivateTestUser(db, left.id);
    const conflicted = await createTestUser(db, 'admin', organisationId);
    await createTestConflict(db, organisationId, { userId: conflicted.id, applicantId });
    const waiting = await createTestUser(db, 'reviewer', organisationId);
    const stranger = await createTestUser(db, 'admin');

    expect(idsOf(await readComments(officer, application.id))).toEqual(
      [admin.id, done.id].toSorted(),
    );
    for (const { id } of [officer, left, conflicted, waiting, stranger]) {
      const response = await postComment(officer, application.id, {
        body: 'Look',
        mentionedUserIds: [admin.id, id],
      });
      expect(refusalOf(response)).toBe('422 validation_failed');
      expect(fieldsOf(response)).toEqual({
        mentionedUserIds: "You mentioned someone who can't read the comments here",
      });
    }
    expect(textsOf(await readComments(officer, application.id))).toEqual([]);
  });
});
