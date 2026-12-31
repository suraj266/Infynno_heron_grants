import {
  canGiveReviews,
  type CreateRuleInput,
  type NamedRecord,
  type ReviewRule,
  type RuleOutcome,
} from '@heron/shared';
import { sql, type Selectable } from 'kysely';
import { insertedId, type Database, type Transaction } from '../../infrastructure/database.js';
import type { Tables } from '../../infrastructure/database-tables.js';
import { findApplicantNames } from '../applicants/applicants.repository.js';
import { applicantIdsIn, namedUserIdsIn } from './rule-parts.js';

/** The rules that aren't deleted, in the order in which they are checked. */
export async function listRules(db: Database, organisationId: number): Promise<ReviewRule[]> {
  const rows = await selectRules(db, organisationId).orderBy('position').orderBy('id').execute();
  return toRules(db, organisationId, rows);
}

/** One rule. Undefined if it is deleted, doesn't exist or belongs to another organisation. */
export async function findRule(
  db: Database,
  organisationId: number,
  ruleId: number,
): Promise<ReviewRule | undefined> {
  const rows = await selectRules(db, organisationId).where('id', '=', ruleId).execute();
  const [rule] = await toRules(db, organisationId, rows);
  return rule;
}

/** One rule that is known to exist, such as one that this transaction has just changed. */
export async function getRule(
  db: Database,
  organisationId: number,
  ruleId: number,
): Promise<ReviewRule> {
  const rule = await findRule(db, organisationId, ruleId);
  if (!rule) throw new Error(`Rule ${ruleId} doesn't exist`);
  return rule;
}

/** Adds a rule after all others and returns its id. */
export async function insertRule(
  tx: Transaction,
  organisationId: number,
  { name, enabled, matchMode, conditions, outcome }: CreateRuleInput,
): Promise<number> {
  const { last } = await tx
    .selectFrom('review_rules')
    .select((eb) => eb.fn.coalesce(eb.fn.max('position'), eb.lit(0)).as('last'))
    .where('org_id', '=', organisationId)
    .executeTakeFirstOrThrow();
  const result = await tx
    .insertInto('review_rules')
    .values({
      org_id: organisationId,
      name,
      position: last + 1,
      enabled,
      match_mode: matchMode,
      conditions: JSON.stringify(conditions),
      ...toOutcomeColumns(outcome),
    })
    .executeTakeFirstOrThrow();
  const id = insertedId(result);
  await insertPeople(tx, organisationId, id, outcome);
  return id;
}

/** Changes the given values of a rule, leaves the others as they are, and counts a version. */
export async function updateRule(
  tx: Transaction,
  organisationId: number,
  ruleId: number,
  { name, enabled, matchMode, conditions, outcome }: Partial<CreateRuleInput>,
): Promise<void> {
  await tx
    .updateTable('review_rules')
    .set((eb) => ({
      name,
      enabled,
      match_mode: matchMode,
      conditions: conditions && JSON.stringify(conditions),
      ...(outcome && toOutcomeColumns(outcome)),
      version: eb('version', '+', 1),
    }))
    .where('org_id', '=', organisationId)
    .where('id', '=', ruleId)
    .execute();
  if (!outcome) return;

  await tx
    .deleteFrom('review_rule_users')
    .where('org_id', '=', organisationId)
    .where('rule_id', '=', ruleId)
    .execute();
  await insertPeople(tx, organisationId, ruleId, outcome);
}

/**
 * Puts these rules in this order. It doesn't count a version, because nothing in the rules
 * themselves changes, and someone may be editing one of them.
 */
export async function saveRuleOrder(
  tx: Transaction,
  organisationId: number,
  ruleIds: readonly number[],
): Promise<void> {
  await tx
    .updateTable('review_rules')
    // MySQL's FIELD gives the place of the id in the list, where the first is 1.
    .set({ position: sql<number>`FIELD(id, ${sql.join(ruleIds)})` })
    .where('org_id', '=', organisationId)
    .where('id', 'in', ruleIds)
    .execute();
}

/** Takes a rule out of use. Its row stays, because applications and the history refer to it. */
export async function markRuleDeleted(
  tx: Transaction,
  organisationId: number,
  ruleId: number,
  deletedAt: Date,
): Promise<void> {
  await tx
    .updateTable('review_rules')
    .set({ deleted_at: deletedAt })
    .where('org_id', '=', organisationId)
    .where('id', '=', ruleId)
    .execute();
}

function selectRules(db: Database, organisationId: number) {
  return db
    .selectFrom('review_rules')
    .selectAll()
    .where('org_id', '=', organisationId)
    .where('deleted_at', 'is', null);
}

type RuleRow = Selectable<Tables['review_rules']>;
type OutcomeInput = CreateRuleInput['outcome'];

/** The columns of an outcome. Those of the other kind are emptied, which the table checks. */
function toOutcomeColumns(outcome: OutcomeInput) {
  if (outcome.type === 'decline') {
    return {
      outcome: outcome.type,
      decline_reason: outcome.reason,
      required_reviews: null,
      review_group: null,
      priority: null,
    };
  }
  return {
    outcome: outcome.type,
    decline_reason: null,
    required_reviews: outcome.reviews,
    review_group: outcome.group,
    priority: outcome.priority,
  };
}

async function insertPeople(
  tx: Transaction,
  organisationId: number,
  ruleId: number,
  outcome: OutcomeInput,
): Promise<void> {
  const userIds = namedUserIdsIn(outcome);
  if (userIds.length === 0) return;
  await tx
    .insertInto('review_rule_users')
    .values(userIds.map((userId) => ({ org_id: organisationId, rule_id: ruleId, user_id: userId })))
    .execute();
}

/** Adds the names of people and applicants to the rows of rules, and keeps their order. */
async function toRules(
  db: Database,
  organisationId: number,
  rows: readonly RuleRow[],
): Promise<ReviewRule[]> {
  if (rows.length === 0) return [];
  const mentioned = applicantIdsIn(rows.flatMap(({ conditions }) => conditions));
  const [people, applicants] = await Promise.all([
    loadPeople(db, organisationId, rows),
    findApplicantNames(db, organisationId, mentioned),
  ]);
  return rows.map((row) => toRule(row, people.get(row.id) ?? [], applicants));
}

/** A named user of a rule, and whether they can still give reviews. */
interface RulePerson extends NamedRecord {
  isAvailable: boolean;
}

/** The named users of each rule, by the rule's id and sorted by name. */
async function loadPeople(
  db: Database,
  organisationId: number,
  rules: readonly RuleRow[],
): Promise<Map<number, RulePerson[]>> {
  const rows = await db
    .selectFrom('review_rule_users as named')
    .innerJoin('users', (join) =>
      join.onRef('users.org_id', '=', 'named.org_id').onRef('users.id', '=', 'named.user_id'),
    )
    .innerJoin('roles', (join) =>
      join.onRef('roles.org_id', '=', 'users.org_id').onRef('roles.id', '=', 'users.role_id'),
    )
    .select(['named.rule_id', 'users.id', 'users.name', 'users.deactivated_at', 'roles.code'])
    .where('named.org_id', '=', organisationId)
    .where(
      'named.rule_id',
      'in',
      rules.map(({ id }) => id),
    )
    .orderBy('users.name')
    .orderBy('users.id')
    .execute();

  const people = new Map<number, RulePerson[]>();
  for (const { rule_id, id, name, deactivated_at, code } of rows) {
    const isAvailable = canGiveReviews({
      role: code,
      deactivatedAt: deactivated_at?.toISOString() ?? null,
    });
    people.set(rule_id, [...(people.get(rule_id) ?? []), { id, name, isAvailable }]);
  }
  return people;
}

function toRule(
  row: RuleRow,
  people: readonly RulePerson[],
  applicants: ReadonlyMap<number, NamedRecord>,
): ReviewRule {
  return {
    id: row.id,
    name: row.name,
    enabled: row.enabled,
    matchMode: row.match_mode,
    conditions: row.conditions,
    applicants: applicantIdsIn(row.conditions).flatMap((id) => applicants.get(id) ?? []),
    outcome: toOutcome(row, people),
    unavailableUserIds: people.filter(({ isAvailable }) => !isAvailable).map(({ id }) => id),
    version: row.version,
  };
}

function toOutcome(row: RuleRow, people: readonly RulePerson[]): RuleOutcome {
  const { outcome, decline_reason, required_reviews, review_group, priority } = row;
  if (outcome === 'decline' && decline_reason !== null) {
    return { type: 'decline', reason: decline_reason };
  }
  if (required_reviews !== null && review_group !== null && priority !== null) {
    return {
      type: 'require_reviews',
      reviews: required_reviews,
      group: review_group,
      people: people.map(({ id, name }) => ({ id, name })),
      priority,
    };
  }
  // The table has a CHECK that makes sure of one or the other.
  throw new Error(`Rule ${row.id} has no complete outcome`);
}
