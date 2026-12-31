import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, expect, it } from 'vitest';
import { createExtractionHandler } from '../../src/features/extraction/extraction.service.js';
import type { Database, Transaction } from '../../src/infrastructure/database.js';
import { createMemoryStorage, type MemoryStorage } from '../support/memory-storage.js';
import { createTextPdf } from '../support/pdf.js';
import {
  createTestApplication,
  insertTestApplicant,
  SAMPLE_PDF,
} from './support/application-factories.js';
import { waitUntilOrganisationLockIsWanted } from './support/blocked-queries.js';
import { createTestUser } from './support/factories.js';
import { openDatabase } from './support/resources.js';
import {
  createTestConflict,
  createTestReview,
  nameTestReviewers,
  SAMPLE_SCORES,
} from './support/review-factories.js';
import { createTestRound } from './support/round-factories.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

let db: Database;
let app: Express;
let storage: MemoryStorage;

beforeAll(async () => {
  db = openDatabase();
  storage = createMemoryStorage();
  ({ app } = await createTestApp({ storage }));
});

/** An Admin, and everything in their organisation that the changes below are about. */
async function createScene() {
  const admin = await signInNewUser(db, app, 'admin');
  const { organisationId } = admin;
  const submitted = await createTestApplication(db, organisationId, 'submitted');
  const inEligibility = await createTestApplication(db, organisationId, 'eligibility');
  const storageKey = `applications/${organisationId}/unread.pdf`;
  await storage.save(storageKey, await createTextPdf(['Applicant: Riverside']), 'application/pdf');
  const unread = await createTestApplication(db, organisationId, 'submitted', {
    processing_status: 'queued',
    document: { storage_key: storageKey },
  });
  const applicantId = await insertTestApplicant(db, organisationId);
  const { id: closedRound } = await createTestRound(db, organisationId, { closesOn: '2026-11-30' });
  const late = await createTestApplication(db, organisationId, 'eligibility', {
    round_id: closedRound,
  });
  const ready = await createTestApplication(db, organisationId, 'eligibility', {
    applicant_id: applicantId,
  });
  const scored = await createTestApplication(db, organisationId, 'scored');
  const awarded = await createTestApplication(db, organisationId, 'awarded');
  return {
    admin,
    organisationId,
    submitted,
    inEligibility,
    unread,
    applicantId,
    late,
    ready,
    scored,
    awarded,
    reviews: await createReviews(organisationId, admin.id),
  };
}
type Scene = Awaited<ReturnType<typeof createScene>>;

/** Applications that wait for reviews by named users, one with a review by this Admin. */
async function createReviews(organisationId: number, adminId: number) {
  const [current, next, newcomer] = await Promise.all([
    createTestUser(db, 'reviewer', organisationId),
    createTestUser(db, 'reviewer', organisationId),
    createTestUser(db, 'reviewer', organisationId),
  ]);
  const details = { review_group: 'users', required_reviews: 3, active_reviews: 1 } as const;
  const waiting = await createTestApplication(db, organisationId, 'in_review', details);
  await nameTestReviewers(db, waiting, [adminId, current.id, next.id]);
  const own = await createTestApplication(db, organisationId, 'in_review', details);
  return {
    waitingId: waiting.id,
    nextReviewerId: next.id,
    newcomerId: newcomer.id,
    pendingReviewId: await createTestReview(db, waiting, current.id),
    ownReviewId: await createTestReview(db, own, adminId),
  };
}

type Method = 'post' | 'patch' | 'put';

/** Sends a change that must succeed. */
async function send({ admin }: Scene, method: Method, path: string, body: object): Promise<void> {
  const response = await request(app)[method](path).set('Cookie', admin.cookie).send(body);
  expect(response.status).toBe(200);
}

/** Reads the PDF of a new application, as the worker does. */
async function readPdf({ organisationId, unread }: Scene): Promise<void> {
  const handler = createExtractionHandler({ db, storage, clock: () => new Date() });
  const job = {
    id: 1,
    queue: 'extraction',
    payload: { organisationId, applicationId: unread.id },
    attempt: 1,
    maxAttempts: 5,
    workerId: 'test',
  } as const;
  await handler.run(job, new AbortController().signal);
}

const CHANGES: readonly (readonly [string, (scene: Scene) => Promise<void>])[] = [
  [
    'picking up an application',
    (scene) =>
      send(scene, 'post', `/api/applications/${scene.submitted.id}/pick-up`, { version: 1 }),
  ],
  [
    'assigning an application',
    (scene) =>
      send(scene, 'post', `/api/applications/${scene.inEligibility.id}/assign`, {
        version: 1,
        officerId: scene.admin.id,
      }),
  ],
  [
    'correcting an application',
    (scene) =>
      send(scene, 'patch', `/api/applications/${scene.inEligibility.id}`, {
        version: 1,
        projectTitle: 'Another title',
      }),
  ],
  [
    'accepting a late application',
    (scene) =>
      send(scene, 'post', `/api/applications/${scene.late.id}/accept-late`, {
        version: 1,
        reason: 'The post was late',
      }),
  ],
  [
    'sending an application to review',
    (scene) =>
      send(scene, 'post', `/api/applications/${scene.ready.id}/send-to-review`, { version: 1 }),
  ],
  [
    'declining an application',
    (scene) =>
      send(scene, 'post', `/api/applications/${scene.inEligibility.id}/decline`, {
        version: 1,
        reason: 'Outside our area',
      }),
  ],
  [
    'awarding a grant',
    (scene) =>
      send(scene, 'post', `/api/applications/${scene.scored.id}/award`, {
        version: 1,
        amountMinor: 100,
      }),
  ],
  [
    'viewing a bank account',
    (scene) => send(scene, 'post', `/api/applications/${scene.awarded.id}/bank-account/view`, {}),
  ],
  [
    'recording a payment',
    (scene) =>
      send(scene, 'post', `/api/applications/${scene.awarded.id}/payment`, {
        version: 1,
        reference: 'PAY-1042',
        bankAccountVersion: null,
      }),
  ],
  [
    'uploading an application',
    async ({ admin, submitted }) => {
      const response = await request(app)
        .post('/api/applications')
        .set('Cookie', admin.cookie)
        .field('roundId', String(submitted.roundId))
        .attach('file', SAMPLE_PDF, 'application.pdf');
      expect(response.status).toBe(201);
    },
  ],
  ['reading an application', readPdf],
  [
    'changing an applicant',
    (scene) =>
      send(scene, 'patch', `/api/applicants/${scene.applicantId}`, { version: 1, name: 'Renamed' }),
  ],
  [
    'saving a bank account',
    (scene) =>
      send(scene, 'put', `/api/applicants/${scene.applicantId}/bank-account`, {
        iban: 'GB29NWBK60161331926819',
      }),
  ],
  [
    'taking a place',
    async ({ admin, reviews }) => {
      const response = await request(app)
        .post(`/api/applications/${reviews.waitingId}/reviews`)
        .set('Cookie', admin.cookie);
      expect(response.status).toBe(201);
    },
  ],
  [
    'submitting a review',
    (scene) => send(scene, 'put', `/api/reviews/${scene.reviews.ownReviewId}`, SAMPLE_SCORES),
  ],
  [
    'moving a review',
    (scene) =>
      send(scene, 'post', `/api/reviews/${scene.reviews.pendingReviewId}/move`, {
        reviewerId: scene.reviews.nextReviewerId,
      }),
  ],
  [
    'adding a reviewer',
    (scene) =>
      send(scene, 'post', `/api/applications/${scene.reviews.waitingId}/reviewers`, {
        userId: scene.reviews.newcomerId,
      }),
  ],
  [
    'adding a round',
    async ({ admin }) => {
      const response = await request(app)
        .post('/api/rounds')
        .set('Cookie', admin.cookie)
        .send({ name: 'Spring', budgetMinor: 1_000_000, closesOn: '2099-04-30' });
      expect(response.status).toBe(201);
    },
  ],
  [
    'changing a round',
    (scene) =>
      send(scene, 'patch', `/api/rounds/${scene.submitted.roundId}`, {
        version: 1,
        name: 'Renamed',
      }),
  ],
  [
    'changing the own timezone',
    (scene) => send(scene, 'patch', '/api/me', { timezone: 'Asia/Kolkata' }),
  ],
  [
    'declaring a conflict of interest',
    async ({ admin, applicantId }) => {
      const response = await request(app)
        .post('/api/conflicts')
        .set('Cookie', admin.cookie)
        .send({ applicantId });
      expect(response.status).toBe(201);
    },
  ],
  [
    'removing a conflict of interest',
    async ({ admin, organisationId, applicantId }) => {
      await createTestConflict(db, organisationId, { userId: admin.id, applicantId });
      const response = await request(app)
        .delete(`/api/conflicts/${applicantId}`)
        .set('Cookie', admin.cookie);
      expect(response.status).toBe(204);
    },
  ],
  [
    'adding a webhook',
    async ({ admin }) => {
      const response = await request(app)
        .post('/api/webhooks')
        .set('Cookie', admin.cookie)
        .send({ url: 'https://partner.example/hook', events: ['application.awarded'] });
      expect(response.status).toBe(201);
    },
  ],
];

/** Locks every row that these changes lock too, and fails if one of them is already locked. */
async function lockEverythingElse(tx: Transaction, organisationId: number): Promise<void> {
  for (const table of ['users', 'applicants', 'applications', 'funding_rounds'] as const) {
    await tx
      .selectFrom(table)
      .select('id')
      .where('org_id', '=', organisationId)
      .forUpdate()
      .noWait()
      .execute();
  }
}

/**
 * Whatever writes to the history locks the organisation at the end, through a foreign key. A change
 * that locked anything else before it would get into a deadlock with renaming a user or changing
 * the timezone, which go the other way (docs/decisions/007-concurrency.md).
 */
it.each(CHANGES)('%s locks the organisation before anything else', async (_name, change) => {
  const scene = await createScene();

  const { changing } = await db.transaction().execute(async (tx) => {
    await tx
      .selectFrom('organisations')
      .select('id')
      .where('id', '=', scene.organisationId)
      .forUpdate()
      .execute();
    const changing = change(scene);
    await waitUntilOrganisationLockIsWanted(db, scene.organisationId);
    await lockEverythingElse(tx, scene.organisationId);
    return { changing };
  });

  await changing;
});
