import { z } from 'zod';
import {
  APPLICANT_TYPES,
  MATCH_MODES,
  PRIORITIES,
  PROGRAMMES,
  REVIEW_GROUPS,
  type MatchMode,
  type Priority,
  type ReviewGroup,
} from '../enums.js';
import type { ApplicationList, ApplicationListItem } from './applications.js';
import {
  amountSchema,
  idSchema,
  nameSchema,
  reasonSchema,
  versionSchema,
  type NamedRecord,
} from './common.js';

const MAX_CONDITIONS = 20;
const MAX_LISTED_VALUES = 50;

/** The most reviews that a rule can ask for. */
export const MAX_REVIEWS = 4;

/** What a condition can look at. */
export const RULE_FIELDS = ['amount', 'programme', 'applicant_type', 'applicant'] as const;
export type RuleField = (typeof RULE_FIELDS)[number];

/** How a condition compares the application with its value. */
export const RULE_OPERATORS = [
  'equals',
  'not_equals',
  'greater_than',
  'less_than',
  'is_one_of',
] as const;
export type RuleOperator = (typeof RULE_OPERATORS)[number];

/** Only amounts have an order, so only they can be greater or less than something. */
const SAME_OR_NOT = ['equals', 'not_equals', 'is_one_of'] as const;
export const OPERATORS_OF_FIELD = {
  amount: RULE_OPERATORS,
  programme: SAME_OR_NOT,
  applicant_type: SAME_OR_NOT,
  applicant: SAME_OR_NOT,
} as const satisfies Record<RuleField, readonly RuleOperator[]>;

function listOf<Value extends z.ZodType>(value: Value) {
  return z
    .array(value)
    .min(1, 'Choose at least one')
    .max(MAX_LISTED_VALUES, `Choose at most ${MAX_LISTED_VALUES}`);
}

/** Conditions on a field whose values have no order. */
function sameOrNot<Field extends RuleField, Value extends z.ZodType>(field: Field, value: Value) {
  return z.discriminatedUnion('operator', [
    z.object({
      field: z.literal(field),
      operator: z.enum(['equals', 'not_equals']),
      value,
    }),
    z.object({ field: z.literal(field), operator: z.literal('is_one_of'), value: listOf(value) }),
  ]);
}

/** One condition of a rule. Which operators and values fit depends on the field. */
export const ruleConditionSchema = z.discriminatedUnion('field', [
  z.discriminatedUnion('operator', [
    z.object({
      field: z.literal('amount'),
      operator: z.enum(['equals', 'not_equals', 'greater_than', 'less_than']),
      /** In minor units. Compared with the amount as it is, whatever the round's currency. */
      value: amountSchema,
    }),
    z.object({
      field: z.literal('amount'),
      operator: z.literal('is_one_of'),
      value: listOf(amountSchema),
    }),
  ]),
  sameOrNot('programme', z.enum(PROGRAMMES, 'Choose a programme')),
  sameOrNot('applicant_type', z.enum(APPLICANT_TYPES, 'Choose a type')),
  sameOrNot('applicant', z.number('Choose an applicant').int().positive()),
]);
export type RuleCondition = z.infer<typeof ruleConditionSchema>;

const outcomeSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('require_reviews'),
      reviews: z
        .number('Choose how many reviews')
        .int('Choose how many reviews')
        .min(1, 'Ask for at least 1 review')
        .max(MAX_REVIEWS, `Ask for at most ${MAX_REVIEWS} reviews`),
      group: z.enum(REVIEW_GROUPS, 'Choose who reviews'),
      /** The people of a group of named users. Other groups don't have any. */
      userIds: z.array(idSchema).max(MAX_LISTED_VALUES).default([]),
      priority: z.enum(PRIORITIES, 'Choose a priority'),
    })
    // With fewer people than reviews, no application could ever be completed.
    .refine(
      ({ group, userIds, reviews }) => group !== 'users' || new Set(userIds).size >= reviews,
      { path: ['userIds'], message: 'Choose at least as many people as reviews' },
    ),
  z.object({ type: z.literal('decline'), reason: reasonSchema }),
]);

/** What a rule leads to, with the names of its people. */
export type RuleOutcome =
  | {
      type: 'require_reviews';
      reviews: number;
      group: ReviewGroup;
      people: NamedRecord[];
      priority: Priority;
    }
  | { type: 'decline'; reason: string };

/** A review rule, from `GET /api/rules`. They come in the order in which they are checked. */
export interface ReviewRule {
  id: number;
  name: string;
  enabled: boolean;
  matchMode: MatchMode;
  conditions: RuleCondition[];
  /** The applicants that the conditions mention, for showing their names. */
  applicants: NamedRecord[];
  outcome: RuleOutcome;
  /** Which of its people can't review any more: deactivated since, or in another role. */
  unavailableUserIds: number[];
  version: number;
}

/**
 * A rule as it was when it decided about an application. It stays the same when the rule is edited
 * or deleted later (docs/decisions/013-review-rules.md).
 */
export type DecidingRule = Omit<ReviewRule, 'enabled' | 'unavailableUserIds' | 'version'>;

/** What decides when no rule matches. */
export const DEFAULT_REVIEW_PLAN = {
  reviews: 2,
  group: 'reviewers',
  priority: 'normal',
} as const satisfies { reviews: number; group: ReviewGroup; priority: Priority };

/** What the history and the pages call that plan, where the name of a rule would be. */
export const DEFAULT_RULE_NAME = 'Default rule';

const conditionsSchema = z
  .array(ruleConditionSchema)
  .min(1, 'Add at least one condition')
  .max(MAX_CONDITIONS, `Use at most ${MAX_CONDITIONS} conditions`);

/** Body of `POST /api/rules`. The new rule is checked last, until someone moves it. */
export const createRuleSchema = z.object({
  name: nameSchema,
  enabled: z.boolean().default(true),
  matchMode: z.enum(MATCH_MODES),
  conditions: conditionsSchema,
  outcome: outcomeSchema,
});
export type CreateRuleInput = z.infer<typeof createRuleSchema>;

/**
 * Body of `POST /api/rules/preview`: the part of a rule that says when it matches. The rule doesn't
 * have to be saved, or even have a name.
 */
export const previewRuleSchema = createRuleSchema.pick({ matchMode: true, conditions: true });
export type PreviewRuleInput = z.infer<typeof previewRuleSchema>;

/**
 * Which of today's applications fit the conditions. A condition on a value that an application
 * doesn't have yet, such as its applicant, counts as not true.
 */
export interface RulePreview {
  /** All that fit, whatever their state. */
  total: ApplicationList['total'];
  /** Those that rules will still decide about, because nobody has sent them to review yet. */
  undecided: ApplicationList['total'];
  /** Some of them, the newest first. */
  examples: ApplicationListItem[];
}

/** Body of `PATCH /api/rules/{id}`. Only what is sent is changed. */
export const updateRuleSchema = z.object({
  version: versionSchema,
  name: nameSchema.optional(),
  enabled: z.boolean().optional(),
  matchMode: z.enum(MATCH_MODES).optional(),
  conditions: conditionsSchema.optional(),
  outcome: outcomeSchema.optional(),
});
export type UpdateRuleInput = z.infer<typeof updateRuleSchema>;

/** Body of `PUT /api/rules/order`: every rule once, in the new order. */
export const orderRulesSchema = z.object({ ruleIds: z.array(idSchema).max(1000) });
export type OrderRulesInput = z.infer<typeof orderRulesSchema>;
