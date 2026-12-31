import { isDeepStrictEqual } from 'node:util';
import {
  canGiveReviews,
  describeConditions,
  describeOutcome,
  type CreateRuleInput,
  type OrderRulesInput,
  type PreviewRuleInput,
  type ReviewRule,
  type RuleOutcome,
  type RulePreview,
  type UpdateRuleInput,
} from '@heron/shared';
import { invalidFields, recordNotFound, staleVersion } from '../../errors.js';
import type { Database } from '../../infrastructure/database.js';
import { readDatabaseTime } from '../../infrastructure/database-time.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { findApplicantNames } from '../applicants/applicants.repository.js';
import { changesBetween, recordAudit, type AuditChanges } from '../audit/record-audit.js';
import type { Actor } from '../auth/permissions.js';
import { lockOrganisation } from '../organisations/organisations.repository.js';
import { findUsers } from '../users/users.repository.js';
import { previewRule } from './preview-rule.js';
import { applicantIdsIn, namedUserIdsIn } from './rule-parts.js';
import {
  findRule,
  getRule,
  insertRule,
  listRules,
  markRuleDeleted,
  saveRuleOrder,
  updateRule,
} from './rules.repository.js';

/**
 * The organisation's review rules (docs/decisions/013-review-rules.md). Changing them never changes
 * an application that is already in review, because that keeps a copy of the rule that decided.
 */
export interface RulesService {
  /** Every rule, in the order in which they are checked. */
  list(actor: Actor): Promise<ReviewRule[]>;
  /** Adds a rule, which is checked last. */
  create(actor: Actor, input: CreateRuleInput, requestId: string): Promise<ReviewRule>;
  /** Which applications would fit these conditions, among those that this person may see. */
  preview(actor: Actor, input: PreviewRuleInput): Promise<RulePreview>;
  /** Changes the given values. An outcome or a list of conditions is replaced as a whole. */
  update(
    actor: Actor,
    ruleId: number,
    input: UpdateRuleInput,
    requestId: string,
  ): Promise<ReviewRule>;
  /** Puts the rules in another order. Refused unless it names exactly those that exist now. */
  reorder(actor: Actor, input: OrderRulesInput, requestId: string): Promise<ReviewRule[]>;
  /** Deletes a rule for everything that is sent to review from now on. */
  remove(actor: Actor, ruleId: number, requestId: string): Promise<void>;
}

/**
 * Creates the rules service.
 *
 * Every change locks the organisation alone. So the rules stay the same while an application is
 * sent to review, and the people in a rule can't be deactivated while it is saved.
 */
export function createRulesService(db: Database): RulesService {
  return {
    list({ organisationId }) {
      return listRules(db, organisationId);
    },

    create(actor, input, requestId) {
      const { organisationId } = actor;
      return withTransaction(db, async (tx) => {
        const { currency } = await lockOrganisation(tx, organisationId);
        await requireUsable(tx, organisationId, input);

        const id = await insertRule(tx, organisationId, input);
        const rule = await getRule(tx, organisationId, id);
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'rule.created',
          entityType: 'rule',
          entityId: id,
          changes: asNewValues(inWords(rule, currency)),
        });
        return rule;
      });
    },

    async preview(actor, input) {
      await requireUsable(db, actor.organisationId, input);
      return previewRule(db, actor, input);
    },

    update(actor, ruleId, { version, ...values }, requestId) {
      const { organisationId } = actor;
      return withTransaction(db, async (tx) => {
        const { currency } = await lockOrganisation(tx, organisationId);
        const before = await findRule(tx, organisationId, ruleId);
        if (!before) throw recordNotFound('rule');
        if (before.version !== version) throw staleVersion();
        await requireUsable(tx, organisationId, values);
        if (!hasChanges(before, values)) return before;

        await updateRule(tx, organisationId, ruleId, values);
        const after = await getRule(tx, organisationId, ruleId);
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'rule.updated',
          entityType: 'rule',
          entityId: ruleId,
          // Without any if it reads the same, such as after choosing a person with the same name.
          changes: changesBetween(inWords(before, currency), inWords(after, currency)),
        });
        return after;
      });
    },

    reorder(actor, { ruleIds }, requestId) {
      const { organisationId } = actor;
      return withTransaction(db, async (tx) => {
        await lockOrganisation(tx, organisationId);
        const before = await listRules(tx, organisationId);
        const currentIds = before.map(({ id }) => id);
        // Someone has added or deleted a rule since, whose place this person hasn't decided about.
        if (!isDeepStrictEqual(sorted(ruleIds), sorted(currentIds))) throw staleVersion();
        if (isDeepStrictEqual(ruleIds, currentIds)) return before;

        await saveRuleOrder(tx, organisationId, ruleIds);
        for (const id of movedIds(currentIds, ruleIds)) {
          await recordAudit(tx, {
            actor,
            requestId,
            action: 'rule.moved',
            entityType: 'rule',
            entityId: id,
            changes: {
              position: { from: currentIds.indexOf(id) + 1, to: ruleIds.indexOf(id) + 1 },
            },
          });
        }
        return listRules(tx, organisationId);
      });
    },

    remove(actor, ruleId, requestId) {
      const { organisationId } = actor;
      return withTransaction(db, async (tx) => {
        await lockOrganisation(tx, organisationId);
        // Nothing is left to do. nginx also sends a DELETE again when the answer got lost.
        if (!(await findRule(tx, organisationId, ruleId))) return;
        await markRuleDeleted(tx, organisationId, ruleId, await readDatabaseTime(tx));
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'rule.deleted',
          entityType: 'rule',
          entityId: ruleId,
        });
      });
    },
  };
}

/**
 * Checks what the schema can't: that the applicants in the conditions exist, and that everyone
 * named can give reviews. The schema has already asked for as many people as reviews.
 */
async function requireUsable(
  db: Database,
  organisationId: number,
  { conditions = [], outcome }: Partial<CreateRuleInput>,
): Promise<void> {
  const fields: Record<string, string> = {};

  const applicants = await findApplicantNames(db, organisationId, applicantIdsIn(conditions));
  conditions.forEach((condition, index) => {
    if (applicantIdsIn([condition]).some((id) => !applicants.has(id))) {
      fields[`conditions.${index}.value`] = 'Choose an applicant from the list';
    }
  });

  const userIds = outcome ? namedUserIdsIn(outcome) : [];
  const reviewers = (await findUsers(db, organisationId, userIds)).filter(canGiveReviews);
  if (reviewers.length < userIds.length) {
    fields['outcome.userIds'] = 'Choose only active users who may give reviews';
  }

  if (Object.keys(fields).length > 0) throw invalidFields(fields);
}

/** Whether any of these values is another one than the rule has now. */
function hasChanges(rule: ReviewRule, values: Partial<CreateRuleInput>): boolean {
  const isNew = (value: unknown, current: unknown) =>
    value !== undefined && !isDeepStrictEqual(value, current);
  return (
    (['name', 'enabled', 'matchMode', 'conditions'] as const).some((field) =>
      isNew(values[field], rule[field]),
    ) || isNew(values.outcome && withSortedPeople(values.outcome), asEntered(rule.outcome))
  );
}

/** An outcome in the form in which people send it: with the ids of its people. */
function asEntered(outcome: RuleOutcome) {
  if (outcome.type === 'decline') return withSortedPeople(outcome);
  const { people, ...rest } = outcome;
  return withSortedPeople({ ...rest, userIds: people.map(({ id }) => id) });
}

/** The order in which people were chosen, or choosing someone twice, makes no difference. */
function withSortedPeople(outcome: CreateRuleInput['outcome']) {
  return { ...outcome, userIds: sorted(namedUserIdsIn(outcome)) };
}

function sorted(ids: readonly number[]): number[] {
  return [...ids].sort((a, b) => a - b);
}

/** What the history says about a rule. It stays readable when the rule is changed or gone. */
function inWords(rule: ReviewRule, currency: string) {
  return {
    name: rule.name,
    enabled: rule.enabled,
    conditions: describeConditions(rule, { applicants: rule.applicants, currency }),
    outcome: describeOutcome(rule.outcome),
  };
}

function asNewValues(values: Record<string, unknown>): AuditChanges {
  return Object.fromEntries(
    Object.entries(values).map(([field, to]) => [field, { from: null, to }]),
  );
}

/**
 * The rules that someone moved. Moving one also shifts those that it passes, and an entry for each
 * of them would hide what was done. So if moving a single rule explains the new order, it is only
 * that one. Otherwise it is every rule with another position.
 */
function movedIds(before: readonly number[], after: readonly number[]): number[] {
  const shifted = after.filter((id, index) => id !== before[index]);
  const explainsAll = (moved: number) =>
    isDeepStrictEqual(
      before.filter((id) => id !== moved),
      after.filter((id) => id !== moved),
    );
  const moved = shifted.find(explainsAll);
  return moved === undefined ? shifted : [moved];
}
