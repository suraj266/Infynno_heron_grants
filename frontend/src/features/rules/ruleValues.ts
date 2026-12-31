/** Turns a rule into the text of form fields, and that text into a request body. */
import {
  DEFAULT_REVIEW_PLAN,
  MATCH_MODES,
  OPERATORS_OF_FIELD,
  parseAmount,
  RULE_FIELDS,
  RULE_OPERATORS,
  toAmountText,
  type MatchMode,
  type ReviewRule,
  type RuleCondition,
  type RuleField,
  type RuleOperator,
  type RuleOutcome,
} from '@heron/shared';
import { joinList, splitList } from '../../lib/valueList';

/** One condition while someone is still working on it. */
export interface ConditionDraft {
  field: RuleField;
  operator: RuleOperator;
  /** What is typed or chosen. "Is one of" has several values, see `splitList`. */
  value: string;
}

type ConditionName = `conditions.${number}.${keyof ConditionDraft}`;
type OutcomeName = `outcome.${'type' | 'reviews' | 'group' | 'userIds' | 'priority' | 'reason'}`;

/** What the fields of a rule hold, named after the values in the request body. */
export type RuleValues = Record<'name' | 'matchMode' | OutcomeName | ConditionName, string>;

/** What happens when no rule matches, in the same shape as the outcome of a rule. */
export const DEFAULT_OUTCOME = {
  type: 'require_reviews',
  people: [],
  ...DEFAULT_REVIEW_PLAN,
} satisfies RuleOutcome;

/** What a condition starts with. Most rules are about the amount. */
export const NEW_CONDITION: ConditionDraft = {
  field: 'amount',
  operator: 'greater_than',
  value: '',
};

/** What the fields hold for a rule that doesn't exist yet. */
export const NEW_RULE_VALUES: RuleValues = {
  name: '',
  matchMode: 'all',
  ...toOutcomeValues(DEFAULT_OUTCOME),
  ...toConditionValues([NEW_CONDITION]),
};

/** What the fields show for a rule. */
export function toRuleValues({ name, matchMode, conditions, outcome }: ReviewRule): RuleValues {
  return {
    name,
    matchMode,
    ...toOutcomeValues(outcome),
    ...toConditionValues(conditions.map(toDraft)),
  };
}

/** The request body for what is in the fields. The shared schema still has to check it. */
export function toRuleBody(values: RuleValues) {
  const group = values['outcome.group'];
  return {
    name: values.name,
    matchMode: values.matchMode,
    conditions: conditionsIn(values).map(toCondition),
    outcome:
      values['outcome.type'] === 'decline'
        ? { type: 'decline', reason: values['outcome.reason'] }
        : {
            type: 'require_reviews',
            reviews: Number(values['outcome.reviews']),
            group,
            // People who were chosen before the group was changed stay in the form, but only there.
            userIds: group === 'users' ? splitList(values['outcome.userIds']).map(Number) : [],
            priority: values['outcome.priority'],
          },
  };
}

/** The conditions in the fields, in order. */
export function conditionsIn(values: RuleValues): ConditionDraft[] {
  const conditions: ConditionDraft[] = [];
  for (let index = 0; ; index++) {
    const field = values[`conditions.${index}.field`];
    if (field === undefined) return conditions;
    conditions.push({
      field: oneOf(RULE_FIELDS, field),
      operator: oneOf(RULE_OPERATORS, values[`conditions.${index}.operator`]),
      value: values[`conditions.${index}.value`] ?? '',
    });
  }
}

/** The same values with other conditions. Their number can differ. */
export function withConditions(
  values: RuleValues,
  conditions: readonly ConditionDraft[],
): RuleValues {
  const others = { ...values };
  for (const name of Object.keys(others)) if (isConditionName(name)) delete others[name];
  return { ...others, ...toConditionValues(conditions) };
}

/** A condition about something else. Its value goes, because it can't fit the new field. */
export function withField({ operator }: ConditionDraft, field: RuleField): ConditionDraft {
  return { field, operator: oneOf(OPERATORS_OF_FIELD[field], operator), value: '' };
}

/** A condition that compares in another way. Only "is one of" can keep more than one value. */
export function withOperator(condition: ConditionDraft, operator: RuleOperator): ConditionDraft {
  const [firstValue = ''] = splitList(condition.value);
  return {
    ...condition,
    operator,
    value: operator === 'is_one_of' ? condition.value : firstValue,
  };
}

/** How the conditions in the fields are combined. */
export function matchModeIn({ matchMode }: RuleValues): MatchMode {
  return oneOf(MATCH_MODES, matchMode);
}

function toOutcomeValues(outcome: RuleOutcome): Record<OutcomeName, string> {
  const isDecline = outcome.type === 'decline';
  const { reviews, group, people, priority } = isDecline ? DEFAULT_OUTCOME : outcome;
  return {
    'outcome.type': outcome.type,
    'outcome.reviews': String(reviews),
    'outcome.group': group,
    'outcome.userIds': joinList(people.map(({ id }) => id)),
    'outcome.priority': priority,
    'outcome.reason': isDecline ? outcome.reason : '',
  };
}

function toConditionValues(conditions: readonly ConditionDraft[]): Record<ConditionName, string> {
  return Object.fromEntries(
    conditions.flatMap((condition, index) =>
      Object.entries(condition).map(([part, text]) => [`conditions.${index}.${part}`, text]),
    ),
  );
}

function isConditionName(name: string): name is ConditionName {
  return name.startsWith('conditions.');
}

function toDraft({ field, operator, value }: RuleCondition): ConditionDraft {
  const values = Array.isArray(value) ? value : [value];
  return { field, operator, value: joinList(values.map(toText)) };

  function toText(single: string | number): string {
    return field === 'amount' ? toAmountText(Number(single)) : String(single);
  }
}

function toCondition({ field, operator, value }: ConditionDraft) {
  return {
    field,
    operator,
    value:
      operator === 'is_one_of'
        ? splitList(value).map((text) => readValue(field, text))
        : readValue(field, value),
  };
}

/** Null for what isn't an amount or wasn't chosen, which the schema refuses with a message. */
function readValue(field: RuleField, text: string): string | number | null {
  switch (field) {
    case 'amount':
      return parseAmount(text) ?? null;
    case 'applicant':
      return text === '' ? null : Number(text);
    case 'programme':
    case 'applicant_type':
      return text;
  }
}

/** The item of a fixed list that a text stands for, or the first one if it isn't in the list. */
function oneOf<Item extends string>(
  list: readonly [Item, ...Item[]],
  text: string | undefined,
): Item {
  return list.find((item) => item === text) ?? list[0];
}
