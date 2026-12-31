/**
 * Which applications fit the conditions of a rule, so that an Admin can try it before saving it.
 *
 * This says in SQL what match-rule.ts says in TypeScript, because no page can load 200,000
 * applications to check them one by one. A test compares the two on every kind of condition.
 */
import type {
  ApplicationState,
  PreviewRuleInput,
  RuleCondition,
  RuleField,
  RulePreview,
} from '@heron/shared';
import { expressionBuilder, sql, type Expression, type SqlBool } from 'kysely';
import type { Database } from '../../infrastructure/database.js';
import type { Tables } from '../../infrastructure/database-tables.js';
import { readInOrder } from '../../infrastructure/query-hints.js';
import { isVisibleTo } from '../applications/application-access.js';
import {
  countMatching,
  toListItem,
  withListColumns,
} from '../applications/application-list.repository.js';
import type { Actor } from '../auth/permissions.js';

/** Enough to see whether the rule finds what someone had in mind. */
const EXAMPLES = 10;

/** Before a rule has been asked. Later ones keep a copy of the rule that decided. */
const UNDECIDED_STATES: readonly ApplicationState[] = ['submitted', 'eligibility'];

/** Counts the applications that fit, and loads the newest of them. */
export async function previewRule(
  db: Database,
  actor: Actor,
  rule: PreviewRuleInput,
): Promise<RulePreview> {
  const matching = db
    .selectFrom('applications')
    .modifyFront(readInOrder('JOIN_PREFIX(applications)'))
    .where(isVisibleTo(actor))
    .where(fits(actor.organisationId, rule));
  const undecided = matching.where('applications.state', 'in', UNDECIDED_STATES);
  const newest = matching
    .orderBy('applications.received_at', 'desc')
    .orderBy('applications.id', 'desc')
    .limit(EXAMPLES);

  const [total, undecidedTotal, examples] = await Promise.all([
    countMatching(db, matching),
    countMatching(db, undecided),
    withListColumns(newest).execute(),
  ]);
  return { total, undecided: undecidedTotal, examples: examples.map(toListItem) };
}

const eb = expressionBuilder<Tables, 'applications'>();

/** Whether the rule applies: all its conditions hold, or any one of them. */
function fits(
  organisationId: number,
  { matchMode, conditions }: PreviewRuleInput,
): Expression<SqlBool> {
  const holding = conditions.map((condition) => holds(organisationId, condition));
  return matchMode === 'all' ? eb.and(holding) : eb.or(holding);
}

const SQL_OPERATORS = {
  equals: '=',
  not_equals: '!=',
  greater_than: '>',
  less_than: '<',
  is_one_of: 'in',
} as const satisfies Record<RuleCondition['operator'], string>;

/**
 * Whether one condition holds. A value that isn't there yet makes a comparison NULL in SQL, which
 * counts as not true, also for "is not".
 */
function holds(
  organisationId: number,
  { field, operator, value }: RuleCondition,
): Expression<SqlBool> {
  const comparison = SQL_OPERATORS[operator];
  if (field !== 'applicant_type') return eb(COLUMNS[field], comparison, value as never);

  // The applicants of that type are looked up once. Asking for the type of each application's
  // applicant instead took seconds with 200,000 applications and a few such conditions.
  const applicants = eb
    .selectFrom('applicants')
    .modifyFront(sql`/*+ SUBQUERY(MATERIALIZATION) */`)
    .select('applicants.id')
    .where('applicants.org_id', '=', organisationId)
    .where('applicants.type', comparison, value as never);
  return eb('applications.applicant_id', 'in', applicants);
}

/** Where an application has what a condition looks at. */
const COLUMNS = {
  amount: 'applications.amount_requested_minor',
  programme: 'applications.programme',
  applicant: 'applications.applicant_id',
} as const satisfies Record<Exclude<RuleField, 'applicant_type'>, string>;
