import type { ApplicationHistory, HistoryEntry, HistoryPage } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { recordAudit, type AuditEntry } from '../../src/features/audit/record-audit.js';
import { insertedId, type Database } from '../../src/infrastructure/database.js';
import { withTransaction } from '../../src/infrastructure/transaction.js';
import { createTestApiKey } from './support/api-key-factories.js';
import { createTestApplication, insertTestApplicant } from './support/application-factories.js';
import { createTestUser } from './support/factories.js';
import { openDatabase } from './support/resources.js';
import { fieldsOf } from './support/responses.js';
import { createTestConflict, createTestReview, SAMPLE_SCORES } from './support/review-factories.js';
import { createTestRound } from './support/round-factories.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
});

/** Writes entries to the history, one after the other. By the system, unless the test says who. */
async function write(
  organisationId: number,
  ...entries: (Omit<AuditEntry, 'actor' | 'requestId'> & Partial<Pick<AuditEntry, 'actor'>>)[]
): Promise<void> {
  await withTransaction(db, async (tx) => {
    for (const entry of entries) {
      await recordAudit(tx, {
        actor: { type: 'system', organisationId },
        requestId: null,
        ...entry,
      });
    }
  });
}

/** An entry about an application, or about something that belongs to it. */
function about(
  application: { id: number },
  action: AuditEntry['action'],
  changes?: AuditEntry['changes'],
) {
  return {
    action,
    entityType: 'application',
    entityId: application.id,
    applicationId: application.id,
    changes,
  } as const;
}

function aboutReview(
  application: { id: number },
  reviewId: number,
  action: AuditEntry['action'],
  changes: AuditEntry['changes'],
) {
  return {
    ...about(application, action, changes),
    entityType: 'review',
    entityId: reviewId,
  } as const;
}

function getHistory(cookie: string, applicationId: number) {
  return request(app).get(`/api/applications/${applicationId}/history`).set('Cookie', cookie);
}

async function readHistory(cookie: string, applicationId: number): Promise<ApplicationHistory> {
  const response = await getHistory(cookie, applicationId);
  expect(response.status).toBe(200);
  return response.body as ApplicationHistory;
}

function getAudit(cookie: string, query: Record<string, string | number> = {}) {
  return request(app).get('/api/audit').query(query).set('Cookie', cookie);
}

async function readAudit(cookie: string, query: Record<string, string | number> = {}) {
  const response = await getAudit(cookie, query);
  expect(response.status).toBe(200);
  return response.body as HistoryPage;
}

const actionsOf = (entries: readonly HistoryEntry[]) => entries.map(({ action }) => action);

describe('an entry', () => {
  it('has the name of the record it is about, whatever kind that is', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const reviewer = await createNamedUser('reviewer', organisationId, 'Rita Reviewer');
    const applicantId = await insertTestApplicant(db, organisationId, { name: 'Riverside Trust' });
    const { id: roundId } = await createTestRound(db, organisationId, {
      name: 'Autumn 2026',
      currency: 'EUR',
    });
    const application = await createTestApplication(db, organisationId, 'in_review', {
      round_id: roundId,
      project_title: 'Clean water',
    });
    const reviewId = await createTestReview(db, application, reviewer.id);
    const ruleId = await insertDeletedRule(organisationId, 'Large grants');
    const apiKey = await createTestApiKey(db, 'read', organisationId);
    const webhook = await db
      .insertInto('webhook_endpoints')
      .values({
        org_id: organisationId,
        url: 'https://finance.example.org/hooks/secret-part',
        secret_encrypted: Buffer.alloc(60),
        encryption_key_id: 'test',
        deleted_at: new Date(),
      })
      .executeTakeFirstOrThrow();
    const organisation = await db
      .selectFrom('organisations')
      .select('name')
      .where('id', '=', organisationId)
      .executeTakeFirstOrThrow();

    await write(
      organisationId,
      { action: 'applicant.created', entityType: 'applicant', entityId: applicantId },
      about(application, 'application.read'),
      { action: 'conflict.declared', entityType: 'conflict', entityId: reviewer.id },
      { action: 'settings.updated', entityType: 'organisation', entityId: organisationId },
      aboutReview(application, reviewId, 'review.taken', {}),
      { action: 'round.created', entityType: 'round', entityId: roundId },
      { action: 'rule.deleted', entityType: 'rule', entityId: ruleId },
      { action: 'user.deactivated', entityType: 'user', entityId: reviewer.id },
      { action: 'api_key.revoked', entityType: 'api_key', entityId: apiKey.id },
      { action: 'webhook.deleted', entityType: 'webhook', entityId: insertedId(webhook) },
    );

    const { items } = await readAudit(admin.cookie);
    const cleanWater = { id: application.id, name: 'Clean water' };
    expect(
      items
        .toReversed()
        .map(({ subject, application, currency }) => ({ subject, application, currency })),
    ).toEqual([
      {
        subject: { type: 'applicant', id: applicantId, name: 'Riverside Trust' },
        application: null,
        currency: null,
      },
      {
        subject: { type: 'application', ...cleanWater },
        application: cleanWater,
        currency: 'EUR',
      },
      {
        subject: { type: 'conflict', id: reviewer.id, name: 'Rita Reviewer' },
        application: null,
        currency: null,
      },
      {
        subject: { type: 'organisation', id: organisationId, name: organisation.name },
        application: null,
        currency: null,
      },
      {
        subject: { type: 'review', id: reviewId, name: 'Rita Reviewer' },
        application: cleanWater,
        currency: 'EUR',
      },
      {
        subject: { type: 'round', id: roundId, name: 'Autumn 2026' },
        application: null,
        currency: 'EUR',
      },
      // A rule compares amounts in the currency of the organisation.
      {
        subject: { type: 'rule', id: ruleId, name: 'Large grants' },
        application: null,
        currency: 'GBP',
      },
      {
        subject: { type: 'user', id: reviewer.id, name: 'Rita Reviewer' },
        application: null,
        currency: null,
      },
      {
        subject: { type: 'api_key', id: apiKey.id, name: apiKey.name },
        application: null,
        currency: null,
      },
      // Only the host, because the rest of the address can be secret.
      {
        subject: { type: 'webhook', id: insertedId(webhook), name: 'finance.example.org' },
        application: null,
        currency: null,
      },
    ]);
  });

  it('has names in place of the ids among its changes, and leaves other values alone', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const before = await createNamedUser('officer', organisationId, 'Olivia');
    const after = await createNamedUser('officer', organisationId, 'Omar');
    const applicantId = await insertTestApplicant(db, organisationId, { name: 'Riverside Trust' });
    const application = await createTestApplication(db, organisationId, 'eligibility');

    await write(
      organisationId,
      about(application, 'application.uploaded', {
        roundId: { from: null, to: application.roundId },
        filename: { from: null, to: 'form.pdf' },
      }),
      about(application, 'application.updated', {
        assignedOfficerId: { from: before.id, to: after.id },
        applicantId: { from: null, to: applicantId },
        durationMonths: { from: before.id, to: null },
      }),
      about(application, 'application.reviewer_added', {
        reviewerId: { from: null, to: after.id },
      }),
    );

    const { entries, leftOut } = await readHistory(cookie, application.id);
    expect(leftOut).toBe('nothing');
    expect(entries.map(({ changes }) => changes)).toEqual([
      {
        roundId: { from: null, to: { id: application.roundId, name: 'Test round' } },
        filename: { from: null, to: 'form.pdf' },
      },
      {
        assignedOfficerId: {
          from: { id: before.id, name: 'Olivia' },
          to: { id: after.id, name: 'Omar' },
        },
        applicantId: { from: null, to: { id: applicantId, name: 'Riverside Trust' } },
        durationMonths: { from: before.id, to: null },
      },
      { reviewerId: { from: null, to: { id: after.id, name: 'Omar' } } },
    ]);
  });

  it('says who did it: a person, an API key or the system', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const application = await createTestApplication(db, organisationId, 'eligibility');
    const apiKeyId = await insertApiKey(organisationId, admin.id, 'Finance system');
    const base = { organisationId, permissions: [] };

    await write(
      organisationId,
      {
        ...about(application, 'application.uploaded'),
        actor: { ...base, type: 'api_key', apiKeyId },
      },
      about(application, 'application.read'),
      {
        ...about(application, 'application.updated'),
        actor: { ...base, type: 'user', userId: admin.id, role: 'admin' },
      },
    );

    const { entries } = await readHistory(admin.cookie, application.id);
    expect(entries.map(({ actor }) => actor)).toEqual([
      { type: 'api_key', name: 'Finance system' },
      { type: 'system', name: null },
      { type: 'user', name: admin.name },
    ]);
  });

  it('calls an application without a title by its applicant, and otherwise by its file', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const unread = await createTestApplication(db, organisationId, 'submitted', {
      project_title: null,
      applicant_name: null,
      document: { original_filename: 'scan.pdf' },
    });
    const untitled = await createTestApplication(db, organisationId, 'submitted', {
      project_title: null,
      applicant_name: 'Riverside Trust',
    });
    await write(
      organisationId,
      about(unread, 'application.uploaded'),
      about(untitled, 'application.uploaded'),
    );

    const { items } = await readAudit(cookie);
    expect(items.map(({ application }) => application?.name)).toEqual([
      'Riverside Trust',
      'scan.pdf',
    ]);
  });
});

describe('without the permission to read the history', () => {
  it('people see only how an application moved, not who did it or anything else', async () => {
    const reviewer = await signInNewUser(db, app, 'reviewer');
    const officer = await signInNewUser(db, app, 'officer', reviewer.organisationId);
    const { application } = await createReviewedApplication(reviewer.organisationId, 'reviewers');

    for (const { cookie } of [reviewer, officer]) {
      const response = await getHistory(cookie, application.id);

      expect(response.body).toEqual({
        entries: [
          moveOf(application, 'application.uploaded', {}),
          moveOf(application, 'application.status_changed', {
            state: { from: 'in_review', to: 'scored' },
          }),
          moveOf(application, 'application.status_changed', {
            state: { from: 'scored', to: 'in_review' },
          }),
        ],
        leftOut: 'details',
      });
      expect(response.text).not.toMatch(/finalScore|impact|Rita|secret\.pdf/);
    }
  });

  it('nobody but an Admin reads the history of the organisation', async () => {
    for (const role of ['officer', 'reviewer'] as const) {
      const { cookie } = await signInNewUser(db, app, role);
      expect((await getAudit(cookie)).status).toBe(403);
    }
    expect((await getAudit('')).status).toBe(401);
    expect((await getHistory('', 1)).status).toBe(401);
  });

  function moveOf(
    { id }: { id: number },
    action: HistoryEntry['action'],
    changes: HistoryEntry['changes'],
  ) {
    const name = 'A garden for everyone';
    return {
      id: expect.any(Number) as number,
      at: expect.any(String) as string,
      action,
      actor: null,
      subject: { type: 'application', id, name },
      application: { id, name },
      currency: null,
      changes,
    };
  }
});

describe('an Admin who could still review an application', () => {
  it('reads nothing about its reviews or score, in either history, until they gave theirs', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { application, actions } = await createReviewedApplication(
      admin.organisationId,
      'admins',
    );
    const read = async () => {
      const own = await getHistory(admin.cookie, application.id);
      const all = await getAudit(admin.cookie);
      return {
        own: own.body as ApplicationHistory,
        all: all.body as HistoryPage,
        text: own.text + all.text,
      };
    };

    const before = await read();
    const others = actions.filter((action) => !action.startsWith('review.'));
    expect(before.own.leftOut).toBe('reviews');
    expect(actionsOf(before.own.entries)).toEqual(others);
    expect(actionsOf(before.all.items)).toEqual(others.toReversed());
    expect(before.text).not.toMatch(/review\.|finalScore|impact/);

    // A place they took changes nothing. Only their scores do.
    const pendingId = await createTestReview(db, application, admin.id);
    expect((await read()).own.leftOut).toBe('reviews');
    expect((await read()).text).toBe(before.text);
    await db
      .updateTable('reviews')
      .set({
        status: 'submitted',
        impact: 1,
        feasibility: 1,
        value_for_money: 1,
        submitted_at: new Date(),
      })
      .where('id', '=', pendingId)
      .execute();

    const after = await read();
    expect(after.own.leftOut).toBe('nothing');
    expect(actionsOf(after.own.entries)).toEqual(actions);
    expect(actionsOf(after.all.items)).toEqual(actions.toReversed());
    expect(after.own.entries.at(-1)?.changes).toEqual({
      state: { from: 'scored', to: 'in_review' },
      finalScore: { from: '7.50', to: null },
    });
  });

  it('reads nothing about them again after a conflict of interest reopened a scored one', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const applicantId = await insertTestApplicant(db, organisationId);
    const application = await createTestApplication(db, organisationId, 'in_review', {
      applicant_id: applicantId,
      review_group: 'admins',
    });
    const reviewers = [
      await signInNewUser(db, app, 'admin', organisationId),
      await signInNewUser(db, app, 'admin', organisationId),
    ] as const;
    for (const { id, cookie } of reviewers) {
      const reviewId = await createTestReview(db, application, id);
      const submitted = await request(app)
        .put(`/api/reviews/${reviewId}`)
        .set('Cookie', cookie)
        .send(SAMPLE_SCORES);
      expect(submitted.status).toBe(200);
    }
    // While it is scored, nobody can give another review. So there is nothing to hide.
    const scored = await readHistory(admin.cookie, application.id);
    expect(scored.leftOut).toBe('nothing');
    expect(actionsOf(scored.entries)).toEqual([
      'review.submitted',
      'review.submitted',
      'application.status_changed',
    ]);

    const declared = await request(app)
      .post('/api/conflicts')
      .set('Cookie', reviewers[0].cookie)
      .send({ applicantId });
    expect(declared.status).toBe(201);

    const own = await getHistory(admin.cookie, application.id);
    const all = await getAudit(admin.cookie);
    const { entries, leftOut } = own.body as ApplicationHistory;
    expect(leftOut).toBe('reviews');
    expect(entries.map(({ changes }) => changes)).toEqual([
      { state: { from: 'in_review', to: 'scored' } },
      { state: { from: 'scored', to: 'in_review' } },
    ]);
    expect(actionsOf((all.body as HistoryPage).items)).toEqual([
      'application.status_changed',
      'conflict.declared',
      'application.status_changed',
    ]);
    expect(own.text + all.text).not.toMatch(/review\.|finalScore|impact/);
  });
});

describe('a conflict of interest', () => {
  it('hides everything about the applications of that applicant, also from an Admin', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const applicantId = await insertTestApplicant(db, organisationId, { name: 'My own charity' });
    const hidden = await createTestApplication(db, organisationId, 'awarded', {
      applicant_id: applicantId,
      project_title: 'Not for me',
    });
    const reviewId = await createTestReview(db, hidden, admin.id, { voidReason: 'conflict' });
    const visible = await createTestApplication(db, organisationId, 'awarded');
    await createTestConflict(db, organisationId, { userId: admin.id, applicantId });
    await write(
      organisationId,
      about(hidden, 'application.uploaded'),
      about(visible, 'application.uploaded'),
      aboutReview(hidden, reviewId, 'review.voided', { reviewerId: { from: admin.id, to: null } }),
      about(hidden, 'application.status_changed', { state: { from: 'scored', to: 'awarded' } }),
      {
        action: 'conflict.declared',
        entityType: 'conflict',
        entityId: admin.id,
        changes: { applicantId: { from: null, to: applicantId } },
      },
    );

    expect((await getHistory(admin.cookie, hidden.id)).status).toBe(404);
    const response = await getAudit(admin.cookie);
    const { items } = response.body as HistoryPage;
    expect(items.map(({ action, application }) => [action, application?.id])).toEqual([
      ['conflict.declared', undefined],
      ['application.uploaded', visible.id],
    ]);
    expect(items[0]?.changes).toEqual({
      applicantId: { from: null, to: { id: applicantId, name: 'My own charity' } },
    });
    expect(response.text).not.toContain('Not for me');
  });
});

describe('the history of the organisation', () => {
  it('pages through everything once, also where entries are left out', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const { application, actions } = await createReviewedApplication(organisationId, 'admins');
    await write(organisationId, about(application, 'application.updated'));
    const expected = [
      'application.updated',
      ...actions.filter((action) => !action.startsWith('review.')).toReversed(),
    ];

    for (const limit of [1, 2, 3, expected.length]) {
      const pages = await readAllPages(admin.cookie, { limit });
      expect(actionsOf(pages.flat())).toEqual(expected);
      // What is left out makes no page shorter than it was asked to be.
      expect(pages.slice(0, -1).every((page) => page.length === limit)).toBe(true);
      expect(pages).toHaveLength(Math.ceil(expected.length / limit));
    }
  });

  it('can be filtered by the kind of record, on every page', async () => {
    const { id, organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const round = await createTestRound(db, organisationId);
    const onRound = { entityType: 'round', entityId: round.id } as const;
    const onUser = { entityType: 'user', entityId: id } as const;
    await write(
      organisationId,
      { ...onRound, action: 'round.created' },
      { ...onUser, action: 'user.updated' },
      { ...onRound, action: 'round.updated' },
      { ...onUser, action: 'user.password_changed' },
    );

    const rounds = await readAllPages(cookie, { entityType: 'round', limit: 1 });
    expect(rounds.map(actionsOf)).toEqual([['round.updated'], ['round.created']]);
    expect((await readAudit(cookie, { entityType: 'rule' })).items).toEqual([]);
  });

  it('refuses a kind of record or a page that does not exist', async () => {
    const { cookie } = await signInNewUser(db, app, 'admin');
    const response = await getAudit(cookie, { entityType: 'payment' });
    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toHaveProperty('entityType');
    expect((await getAudit(cookie, { cursor: 'nonsense' })).status).toBe(422);
  });

  it('never shows another organisation', async () => {
    const { cookie } = await signInNewUser(db, app, 'admin');
    const stranger = await createTestUser(db);
    const application = await createTestApplication(db, stranger.organisationId);
    await write(stranger.organisationId, about(application, 'application.uploaded'), {
      action: 'user.created',
      entityType: 'user',
      entityId: stranger.id,
    });

    expect(await readAudit(cookie)).toEqual({ items: [], nextCursor: null });
    expect((await getHistory(cookie, application.id)).status).toBe(404);
  });

  async function readAllPages(cookie: string, query: Record<string, string | number>) {
    const pages: HistoryEntry[][] = [];
    let cursor: string | null = null;
    do {
      const page: HistoryPage = await readAudit(cookie, { ...query, ...(cursor && { cursor }) });
      pages.push(page.items);
      cursor = page.nextCursor;
    } while (cursor !== null);
    return pages;
  }
});

/**
 * An application that waits for a review again: it was scored, and then one of its two reviews was
 * lost. Its history has the scores of the other one. Returns the actions in it, the oldest first.
 */
async function createReviewedApplication(organisationId: number, group: 'reviewers' | 'admins') {
  const rita = await createNamedUser(
    group === 'admins' ? 'admin' : 'reviewer',
    organisationId,
    'Rita',
  );
  const application = await createTestApplication(db, organisationId, 'in_review', {
    review_group: group,
    active_reviews: 1,
  });
  const reviewId = await createTestReview(db, application, rita.id, { scores: SAMPLE_SCORES });
  const entries = [
    about(application, 'application.uploaded', { filename: { from: null, to: 'secret.pdf' } }),
    aboutReview(application, reviewId, 'review.taken', {
      reviewerId: { from: null, to: rita.id },
    }),
    aboutReview(application, reviewId, 'review.submitted', {
      impact: { from: null, to: SAMPLE_SCORES.impact },
    }),
    about(application, 'application.status_changed', {
      state: { from: 'in_review', to: 'scored' },
      finalScore: { from: null, to: '7.50' },
    }),
    about(application, 'application.status_changed', {
      state: { from: 'scored', to: 'in_review' },
      finalScore: { from: '7.50', to: null },
    }),
  ];
  await write(organisationId, ...entries);
  return { application, actions: entries.map(({ action }) => action) };
}

async function createNamedUser(
  role: 'officer' | 'reviewer' | 'admin',
  organisationId: number,
  name: string,
) {
  const user = await createTestUser(db, role, organisationId);
  await db.updateTable('users').set({ name }).where('id', '=', user.id).execute();
  return { ...user, name };
}

async function insertDeletedRule(organisationId: number, name: string): Promise<number> {
  const result = await db
    .insertInto('review_rules')
    .values({
      org_id: organisationId,
      name,
      position: 1,
      match_mode: 'all',
      conditions: JSON.stringify([{ field: 'amount', operator: 'greater_than', value: 100 }]),
      outcome: 'decline',
      decline_reason: 'Outside our area',
      deleted_at: new Date(),
    })
    .executeTakeFirstOrThrow();
  return insertedId(result);
}

async function insertApiKey(
  organisationId: number,
  createdBy: number,
  name: string,
): Promise<number> {
  const result = await db
    .insertInto('api_keys')
    .values({
      org_id: organisationId,
      name,
      prefix: 'hg_test',
      key_hash: Buffer.alloc(32, `${organisationId}`),
      access: 'read_write',
      created_by_user_id: createdBy,
    })
    .executeTakeFirstOrThrow();
  return insertedId(result);
}
