/** What can be read from a rule without a database: whom it mentions, and the part to keep. */
import type { CreateRuleInput, DecidingRule, ReviewRule, RuleCondition } from '@heron/shared';

/** The part of a rule that an application keeps when the rule decides about it. */
export function toDecidingRule(rule: ReviewRule): DecidingRule {
  const { id, name, matchMode, conditions, applicants, outcome } = rule;
  return { id, name, matchMode, conditions, applicants, outcome };
}

/** The applicants that these conditions mention, each once. */
export function applicantIdsIn(conditions: readonly RuleCondition[]): number[] {
  const ids = conditions.flatMap((condition) =>
    condition.field === 'applicant' ? condition.value : [],
  );
  return [...new Set(ids)];
}

/** The people that an outcome names, each once. Only the group of named users has any. */
export function namedUserIdsIn(outcome: CreateRuleInput['outcome']): number[] {
  if (outcome.type === 'decline' || outcome.group !== 'users') return [];
  return [...new Set(outcome.userIds)];
}
