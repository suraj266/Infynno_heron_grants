/** Deciding whether a review rule matches an application. Without a database, so easy to test. */
import type { ApplicantType, MatchMode, Programme, RuleCondition, RuleField } from '@heron/shared';

/** What the conditions of a rule can look at. */
export interface RuleFacts {
  amountMinor: number;
  programme: Programme;
  applicantType: ApplicantType;
  applicantId: number;
}

/** Whether the rule applies: all its conditions hold, or any one of them. */
export function matchesRule(
  { matchMode, conditions }: { matchMode: MatchMode; conditions: readonly RuleCondition[] },
  facts: RuleFacts,
): boolean {
  const holds = (condition: RuleCondition) => matchesCondition(condition, facts);
  return matchMode === 'all' ? conditions.every(holds) : conditions.some(holds);
}

function matchesCondition({ field, operator, value }: RuleCondition, facts: RuleFacts): boolean {
  const actual = factFor(field, facts);
  switch (operator) {
    case 'equals':
      return actual === value;
    case 'not_equals':
      return actual !== value;
    // Only amounts can be compared like this, which the schema of the rules makes sure of.
    case 'greater_than':
      return typeof actual === 'number' && actual > value;
    case 'less_than':
      return typeof actual === 'number' && actual < value;
    case 'is_one_of':
      return (value as readonly unknown[]).includes(actual);
  }
}

function factFor(field: RuleField, facts: RuleFacts): number | string {
  const values: Record<RuleField, number | string> = {
    amount: facts.amountMinor,
    programme: facts.programme,
    applicant_type: facts.applicantType,
    applicant: facts.applicantId,
  };
  return values[field];
}
