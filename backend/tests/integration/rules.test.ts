import type {
  CreateRuleInput,
  OrderRulesInput,
  ReviewRule,
  RuleCondition,
  UpdateRuleInput,
} from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { insertTestApplicant } from './support/application-factories.js';
import { createTestUser, deactivateTestUser, type TestUser } from './support/factories.js';
import { historyOfOrganisation } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { errorOf, fieldsOf } from './support/responses.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

/** The second rule of the example in docs/04-workflow-and-rules.md. */
const NEW_RULE: CreateRuleInput = {
  name: 'Large education projects',
  enabled: true,
  matchMode: 'all',
  conditions: [
    { field: 'programme', operator: 'equals', value: 'education' },
    { field: 'amount', operator: 'greater_than', value: 2_000_000 },
  ],
  outcome: {
    type: 'require_reviews',
    reviews: 3,
    group: 'reviewers',
    userIds: [],
    priority: 'high',
  },
};

const DECLINE = { type: 'decline', reason: 'Schools apply through a separate scheme' } as const;

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
});

function getRules(cookie: string) {
  return request(app).get('/api/rules').set('Cookie', cookie);
}

function postRule(cookie: string, input: Partial<CreateRuleInput> = {}) {
  return request(app)
    .post('/api/rules')
    .set('Cookie', cookie)
    .send({ ...NEW_RULE, ...input });
}

function patchRule(cookie: string, id: number, input: UpdateRuleInput) {
  return request(app).patch(`/api/rules/${id}`).set('Cookie', cookie).send(input);
}

function putOrder(cookie: string, ruleIds: OrderRulesInput['ruleIds']) {
  return request(app).put('/api/rules/order').set('Cookie', cookie).send({ ruleIds });
}

function deleteRule(cookie: string, id: number) {
  return request(app).delete(`/api/rules/${id}`).set('Cookie', cookie);
}

/** Adds a rule that the test needs to exist already. */
async function addRule(cookie: string, input: Partial<CreateRuleInput> = {}): Promise<ReviewRule> {
  const response = await postRule(cookie, input);
  expect(response.status).toBe(201);
  return response.body as ReviewRule;
}

/** What the history says about the rules, without what adding them wrote. */
async function changesTo({ organisationId }: Pick<TestUser, 'organisationId'>) {
  const entries = await historyOfOrganisation(db, organisationId);
  return entries
    .filter(({ action }) => action !== 'rule.created')
    .map(({ action, entity_id, changes }) => ({ action, entity_id, changes }));
}

/** An outcome that asks named people for reviews. */
function reviewsBy(userIds: number[], reviews = userIds.length): CreateRuleInput['outcome'] {
  return { type: 'require_reviews', reviews, group: 'users', userIds, priority: 'normal' };
}

describe('adding a rule', () => {
  it('puts it last, and writes it to the history in words', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const first = await addRule(cookie, { name: 'First', outcome: DECLINE });

    const response = await postRule(cookie);

    expect(response.status).toBe(201);
    const rule = response.body as ReviewRule;
    expect(rule).toEqual({
      id: expect.any(Number) as number,
      name: NEW_RULE.name,
      enabled: true,
      matchMode: 'all',
      conditions: NEW_RULE.conditions,
      applicants: [],
      outcome: {
        type: 'require_reviews',
        reviews: 3,
        group: 'reviewers',
        people: [],
        priority: 'high',
      },
      unavailableUserIds: [],
      version: 1,
    });
    expect((await getRules(cookie)).body).toEqual([first, rule]);
    expect((await historyOfOrganisation(db, admin.organisationId))[1]).toMatchObject({
      action: 'rule.created',
      actor_user_id: admin.id,
      entity_type: 'rule',
      entity_id: rule.id,
      changes: {
        name: { from: null, to: 'Large education projects' },
        enabled: { from: null, to: true },
        conditions: {
          from: null,
          to: 'Programme equals Education AND Amount requested greater than £20,000.00',
        },
        outcome: { from: null, to: '3 reviews, All Reviewers, High priority' },
      },
    });
  });

  it('shows the names of its people and applicants, and who can no longer review', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const reviewer = await createTestUser(db, 'reviewer', admin.organisationId);
    const applicantId = await insertTestApplicant(db, admin.organisationId, { name: 'Riverside' });
    const condition: RuleCondition = {
      field: 'applicant',
      operator: 'is_one_of',
      value: [applicantId],
    };

    // Naming someone twice doesn't make them two people.
    const outcome = reviewsBy([reviewer.id, admin.id, reviewer.id], 2);
    const rule = await addRule(cookie, { conditions: [condition], outcome });

    expect(rule).toMatchObject({
      applicants: [{ id: applicantId, name: 'Riverside' }],
      outcome: {
        people: [
          { id: admin.id, name: 'Test admin' },
          { id: reviewer.id, name: 'Test reviewer' },
        ],
      },
      unavailableUserIds: [],
    });

    await deactivateTestUser(db, reviewer.id);
    expect((await getRules(cookie)).body).toMatchObject([{ unavailableUserIds: [reviewer.id] }]);
  });
});

describe('a rule that could never work is refused', () => {
  it('without conditions, or with an operator or value that does not fit', async () => {
    const { cookie } = await signInNewUser(db, app, 'admin');
    expect(fieldsOf(await postRule(cookie, { conditions: [] }))).toEqual({
      conditions: 'Add at least one condition',
    });
    const response = await postRule(cookie, {
      conditions: [
        { field: 'amount', operator: 'greater_than', value: 0 },
        { field: 'programme', operator: 'greater_than', value: 'education' },
      ] as unknown as RuleCondition[],
    });
    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual({
      'conditions.0.value': 'Enter an amount above 0',
      'conditions.1.operator': expect.any(String) as string,
    });
  });

  it('with fewer people than reviews', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const response = await postRule(cookie, { outcome: reviewsBy([admin.id, admin.id]) });
    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual({
      'outcome.userIds': 'Choose at least as many people as reviews',
    });
  });

  it('with people who cannot give reviews, or applicants that do not exist', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const officer = await createTestUser(db, 'officer', organisationId);
    const former = await createTestUser(db, 'reviewer', organisationId);
    await deactivateTestUser(db, former.id);
    const stranger = await createTestUser(db, 'reviewer');
    const strangeApplicant = await insertTestApplicant(db, stranger.organisationId);

    for (const { id } of [officer, former, stranger]) {
      const response = await postRule(cookie, { outcome: reviewsBy([admin.id, id]) });
      expect(response.status).toBe(422);
      expect(fieldsOf(response)).toEqual({
        'outcome.userIds': 'Choose only active users who may give reviews',
      });
    }
    const response = await postRule(cookie, {
      conditions: [
        { field: 'programme', operator: 'equals', value: 'health' },
        { field: 'applicant', operator: 'equals', value: strangeApplicant },
      ],
    });
    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual({
      'conditions.1.value': 'Choose an applicant from the list',
    });
    expect((await getRules(cookie)).body).toEqual([]);
    expect(await historyOfOrganisation(db, organisationId)).toEqual([]);
  });
});

describe('changing a rule', () => {
  it('changes only what is sent, and writes only that to the history', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const rule = await addRule(cookie);

    const response = await patchRule(cookie, rule.id, {
      version: 1,
      enabled: false,
      matchMode: 'any',
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ...rule, enabled: false, matchMode: 'any', version: 2 });
    expect(await changesTo(admin)).toEqual([
      {
        action: 'rule.updated',
        entity_id: rule.id,
        changes: {
          enabled: { from: true, to: false },
          conditions: {
            from: 'Programme equals Education AND Amount requested greater than £20,000.00',
            to: 'Programme equals Education OR Amount requested greater than £20,000.00',
          },
        },
      },
    ]);
  });

  it('replaces the people, and leaves none behind when the rule declines instead', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const reviewer = await createTestUser(db, 'reviewer', admin.organisationId);
    const { id } = await addRule(cookie, { outcome: reviewsBy([admin.id]) });

    const replaced = await patchRule(cookie, id, { version: 1, outcome: reviewsBy([reviewer.id]) });
    expect(replaced.body).toMatchObject({
      outcome: { people: [{ id: reviewer.id, name: 'Test reviewer' }] },
    });
    const declining = await patchRule(cookie, id, { version: 2, outcome: DECLINE });
    expect(declining.body).toMatchObject({ outcome: DECLINE, unavailableUserIds: [], version: 3 });

    const named = await db
      .selectFrom('review_rule_users')
      .select('user_id')
      .where('rule_id', '=', id)
      .execute();
    expect(named).toEqual([]);
    expect(await changesTo(admin)).toMatchObject([
      {
        changes: {
          outcome: {
            from: '1 review, Test admin, Normal priority',
            to: '1 review, Test reviewer, Normal priority',
          },
        },
      },
      {
        changes: {
          outcome: {
            from: '1 review, Test reviewer, Normal priority',
            to: 'Decline: Schools apply through a separate scheme',
          },
        },
      },
    ]);
  });

  it('counts no version and writes no history when everything stays the same', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const reviewer = await createTestUser(db, 'reviewer', admin.organisationId);
    const values = { ...NEW_RULE, outcome: reviewsBy([admin.id, reviewer.id]) };
    const rule = await addRule(cookie, values);

    const response = await patchRule(cookie, rule.id, {
      ...values,
      version: 1,
      outcome: reviewsBy([reviewer.id, admin.id]),
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual(rule);
    expect(await changesTo(admin)).toEqual([]);
  });

  it('is saved when it reads the same, but means another applicant', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const applicantId = await insertTestApplicant(db, admin.organisationId);
    const namesake = await insertTestApplicant(db, admin.organisationId);
    const isApplicant = (value: number): RuleCondition[] => [
      { field: 'applicant', operator: 'equals', value },
    ];
    const { id } = await addRule(cookie, { conditions: isApplicant(applicantId) });

    const response = await patchRule(cookie, id, { version: 1, conditions: isApplicant(namesake) });

    expect(response.body).toMatchObject({ conditions: isApplicant(namesake), version: 2 });
    expect(await changesTo(admin)).toEqual([
      { action: 'rule.updated', entity_id: id, changes: null },
    ]);
  });

  it('can turn off a rule whose people have left, but not save them again', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const reviewer = await createTestUser(db, 'reviewer', admin.organisationId);
    const outcome = reviewsBy([reviewer.id]);
    const { id } = await addRule(cookie, { outcome });
    await deactivateTestUser(db, reviewer.id);

    expect((await patchRule(cookie, id, { version: 1, enabled: false })).status).toBe(200);
    const refused = await patchRule(cookie, id, { version: 2, outcome });
    expect(refused.status).toBe(422);
    expect(fieldsOf(refused)).toHaveProperty(['outcome.userIds']);
  });

  it('is refused if someone else has changed it since', async () => {
    const { cookie } = await signInNewUser(db, app, 'admin');
    const { id } = await addRule(cookie);
    expect((await patchRule(cookie, id, { version: 1, name: 'Mine' })).status).toBe(200);

    const refused = await patchRule(cookie, id, { version: 1, name: 'Theirs' });

    expect(refused.status).toBe(409);
    expect(errorOf(refused).code).toBe('stale_version');
    expect((await getRules(cookie)).body).toMatchObject([{ name: 'Mine', version: 2 }]);
  });
});

describe('the order of the rules', () => {
  /** An Admin with rules A, B, C and D, in that order. */
  async function createOrderedRules() {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const ids: number[] = [];
    for (const name of ['A', 'B', 'C', 'D']) ids.push((await addRule(cookie, { name })).id);
    const [a, b, c, d] = ids as [number, number, number, number];
    return { cookie, admin, a, b, c, d };
  }

  it('can be changed by moving one rule, which is the only one in the history', async () => {
    const { cookie, admin, a, b, c, d } = await createOrderedRules();

    const response = await putOrder(cookie, [d, a, b, c]);

    expect(response.status).toBe(200);
    // Whoever has one of them open can still save it.
    expect(response.body).toMatchObject([
      { name: 'D', version: 1 },
      { name: 'A', version: 1 },
      { name: 'B', version: 1 },
      { name: 'C', version: 1 },
    ]);
    expect((await getRules(cookie)).body).toEqual(response.body);
    expect(await changesTo(admin)).toEqual([
      { action: 'rule.moved', entity_id: d, changes: { position: { from: 4, to: 1 } } },
    ]);
    // A new rule still comes last.
    const { id } = await addRule(cookie, { name: 'E' });
    const rules = (await getRules(cookie)).body as ReviewRule[];
    expect(rules.map((rule) => rule.id)).toEqual([d, a, b, c, id]);
  });

  it('writes down every rule with another place when several were moved', async () => {
    const { cookie, admin, a, b, c, d } = await createOrderedRules();
    expect((await putOrder(cookie, [d, b, c, a])).status).toBe(200);
    expect(await changesTo(admin)).toEqual([
      { action: 'rule.moved', entity_id: d, changes: { position: { from: 4, to: 1 } } },
      { action: 'rule.moved', entity_id: a, changes: { position: { from: 1, to: 4 } } },
    ]);
  });

  it('is only saved for exactly the rules that exist now', async () => {
    const { cookie, admin, a, b, c, d } = await createOrderedRules();
    const { cookie: strangerCookie } = await signInNewUser(db, app, 'admin');
    const strange = await addRule(strangerCookie);

    for (const ruleIds of [[b, a, c], [b, a, c, c], [b, a, c, d, d], [b, a, c, strange.id], []]) {
      const response = await putOrder(cookie, ruleIds);
      expect(response.status).toBe(409);
      expect(errorOf(response).code).toBe('stale_version');
    }

    expect(await changesTo(admin)).toEqual([]);
    // The same order again is fine, and changes nothing.
    expect((await putOrder(cookie, [a, b, c, d])).status).toBe(200);
    expect(await changesTo(admin)).toEqual([]);
  });
});

describe('deleting a rule', () => {
  it('hides it but keeps its row, for the applications it decided and the history', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const { id } = await addRule(cookie);
    const kept = await addRule(cookie, { name: 'Kept' });

    expect((await deleteRule(cookie, id)).status).toBe(204);

    expect((await getRules(cookie)).body).toEqual([kept]);
    const row = await db
      .selectFrom('review_rules')
      .select(['name', 'deleted_at'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ name: NEW_RULE.name, deleted_at: expect.any(Date) as Date });
    expect(await changesTo(admin)).toEqual([
      { action: 'rule.deleted', entity_id: id, changes: null },
    ]);

    expect((await patchRule(cookie, id, { version: 1, name: 'Back' })).status).toBe(404);
    expect((await putOrder(cookie, [id, kept.id])).status).toBe(409);
  });

  it('twice is fine, because then nothing is left to do', async () => {
    const { cookie, ...admin } = await signInNewUser(db, app, 'admin');
    const { id } = await addRule(cookie);
    await deleteRule(cookie, id);
    expect((await deleteRule(cookie, id)).status).toBe(204);
    expect(await changesTo(admin)).toHaveLength(1);
  });
});

describe('access', () => {
  it('to a rule of another organisation is as if it did not exist, and changes nothing', async () => {
    const { cookie } = await signInNewUser(db, app, 'admin');
    const { cookie: strangerCookie, ...stranger } = await signInNewUser(db, app, 'admin');
    const strange = await addRule(strangerCookie);

    expect((await getRules(cookie)).body).toEqual([]);
    const answers = [
      await patchRule(cookie, strange.id, { version: 1, enabled: false }),
      await deleteRule(cookie, strange.id),
    ];

    expect(answers.map(({ status }) => status)).toEqual([404, 204]);
    expect((await getRules(strangerCookie)).body).toEqual([strange]);
    expect(await changesTo(stranger)).toEqual([]);
  });

  it.each(['officer', 'reviewer'] as const)('is refused for the role %s', async (role) => {
    const { cookie } = await signInNewUser(db, app, role);
    const answers = [
      await getRules(cookie),
      await postRule(cookie),
      await patchRule(cookie, 1, { version: 1, enabled: false }),
      await putOrder(cookie, []),
      await deleteRule(cookie, 1),
    ];
    expect(answers.map(({ status }) => status)).toEqual([403, 403, 403, 403, 403]);
  });
});
