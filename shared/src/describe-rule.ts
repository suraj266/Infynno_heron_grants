/**
 * Review rules in words. The pages show them like this, and the history keeps them like this, so
 * that an entry still reads the same when the rule has changed or is gone.
 */
import type { MatchMode } from './enums.js';
import {
  APPLICANT_TYPE_LABELS,
  PRIORITY_LABELS,
  PROGRAMME_LABELS,
  REVIEW_GROUP_LABELS,
} from './labels.js';
import { formatMoney } from './money.js';
import type { NamedRecord } from './schemas/common.js';
import type { RuleCondition, RuleField, RuleOperator, RuleOutcome } from './schemas/rules.js';

/** What each field of a condition is called on screen. */
export const RULE_FIELD_LABELS: Readonly<Record<RuleField, string>> = {
  amount: 'Amount requested',
  programme: 'Programme',
  applicant_type: 'Applicant type',
  applicant: 'Applicant',
};

/** What each operator is called on screen, in the brief's own words. */
export const RULE_OPERATOR_LABELS: Readonly<Record<RuleOperator, string>> = {
  equals: 'equals',
  not_equals: 'does not equal',
  greater_than: 'greater than',
  less_than: 'less than',
  is_one_of: 'is one of',
};

/** The word between two conditions. */
export const MATCH_MODE_WORDS: Readonly<Record<MatchMode, string>> = { all: 'AND', any: 'OR' };

/** What a description needs besides the rule itself. */
interface DescriptionContext {
  /** The names of the applicants that the conditions mention. */
  applicants: readonly NamedRecord[];
  /** Of the organisation. Rules compare amounts as they are, whatever a round's currency. */
  currency: string;
}

/** One condition, such as "Amount requested greater than £20,000.00". */
export function describeCondition(condition: RuleCondition, context: DescriptionContext): string {
  const field = RULE_FIELD_LABELS[condition.field];
  const operator = RULE_OPERATOR_LABELS[condition.operator];
  return `${field} ${operator} ${describeValues(condition, context).join(', ')}`;
}

/** All conditions in one sentence, joined by AND or OR. */
export function describeConditions(
  { conditions, matchMode }: { conditions: readonly RuleCondition[]; matchMode: MatchMode },
  context: DescriptionContext,
): string {
  return conditions
    .map((condition) => describeCondition(condition, context))
    .join(` ${MATCH_MODE_WORDS[matchMode]} `);
}

/** What a rule leads to, such as "2 reviews, All Reviewers, High priority". */
export function describeOutcome(outcome: RuleOutcome): string {
  if (outcome.type === 'decline') return `Decline: ${outcome.reason}`;
  const { reviews, group, people, priority } = outcome;
  const who =
    group === 'users' ? people.map(({ name }) => name).join(', ') : REVIEW_GROUP_LABELS[group];
  return `${reviews === 1 ? '1 review' : `${reviews} reviews`}, ${who}, ${PRIORITY_LABELS[priority]} priority`;
}

function describeValues(
  condition: RuleCondition,
  { applicants, currency }: DescriptionContext,
): string[] {
  switch (condition.field) {
    case 'amount':
      return asList(condition.value).map((amount) => formatMoney(amount, currency));
    case 'programme':
      return asList(condition.value).map((programme) => PROGRAMME_LABELS[programme]);
    case 'applicant_type':
      return asList(condition.value).map((type) => APPLICANT_TYPE_LABELS[type]);
    case 'applicant':
      return asList(condition.value).map(
        (id) => applicants.find((applicant) => applicant.id === id)?.name ?? `Applicant ${id}`,
      );
  }
}

/** The operator "is one of" has several values, and every other operator has one. */
function asList<Value>(value: Value | Value[]): Value[] {
  return Array.isArray(value) ? value : [value];
}
