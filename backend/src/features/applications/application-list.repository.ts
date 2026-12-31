/** SQL for the application list (docs/decisions/016-lists-and-paging.md). */
import type {
  ApplicationFilterOptions,
  ApplicationList,
  ApplicationListItem,
  ApplicationSort,
  ApplicationState,
  NamedRecord,
  Programme,
} from '@heron/shared';
import {
  expressionBuilder,
  sql,
  type Expression,
  type InferResult,
  type RawBuilder,
  type SelectQueryBuilder,
  type SqlBool,
} from 'kysely';
import type { Database } from '../../infrastructure/database.js';
import type { Tables } from '../../infrastructure/database-tables.js';
import { isAfter, type SortDirection } from '../../infrastructure/keyset.js';
import { readInOrder } from '../../infrastructure/query-hints.js';
import type { Actor } from '../auth/permissions.js';
import { COUNTING_STATUSES } from '../reviews/reviews.repository.js';
import { REVIEWING_ROLES } from '../users/review-groups.js';
import { isVisibleTo } from './application-access.js';
import { isLate } from './lateness.js';

/** Which applications to list. What is left out doesn't matter. */
export interface ApplicationFilter {
  round?: number;
  state?: ApplicationState;
  programme?: Programme;
  /** Only those that this user has reviewed, or took a place on. */
  reviewer?: number;
  receivedFrom?: Date;
  /** Not included itself. */
  receivedBefore?: Date;
}

/** One stretch of a sorted list. */
export interface ListRange {
  sort: ApplicationSort;
  direction: SortDirection;
  /** Continue after this row. */
  after?: { value: Date | number | null; id: number };
  limit: number;
}

/** Each has an index that starts with `org_id` and ends with `id`. */
const SORT_COLUMNS = {
  received: 'applications.received_at',
  updated: 'applications.updated_at',
  score: 'applications.final_score',
  amount: 'applications.amount_requested_minor',
} as const satisfies Record<ApplicationSort, string>;

/** What an application may not have yet. Those without it come last, in both directions. */
const OPTIONAL_SORTS: readonly ApplicationSort[] = ['score', 'amount'];

/** The applications that this actor may see and that match the filter, in order. */
export async function listApplications(
  db: Database,
  actor: Actor,
  filter: ApplicationFilter,
  range: ListRange,
): Promise<ApplicationListItem[]> {
  const rows = await listApplicationRows(db, actor, filter, range, withListColumns);
  return rows.map(toListItem);
}

/** Chooses what to load of the applications that a query finds. */
type AddColumns<Row> = (applications: MatchingQuery) => { execute(): Promise<Row[]> };

/**
 * The same applications, with the columns of your choice.
 *
 * In an index, rows without a value come before all others. To show them last in a list from low
 * to high, MySQL would have to sort every row. So rows with a value and rows without one are two
 * queries, and each reads only the rows it needs, in the order of the index.
 */
export async function listApplicationRows<Row>(
  db: Database,
  actor: Actor,
  filter: ApplicationFilter,
  range: ListRange,
  addColumns: AddColumns<Row>,
): Promise<Row[]> {
  const matching = selectMatching(db, actor, filter);
  const { sort, after, limit } = range;

  const rows =
    after?.value === null ? [] : await addColumns(selectWithValue(matching, range)).execute();
  if (rows.length < limit && OPTIONAL_SORTS.includes(sort)) {
    const rest = { ...range, limit: limit - rows.length };
    rows.push(...(await addColumns(selectWithoutValue(matching, rest)).execute()));
  }
  return rows;
}

function selectWithValue(matching: MatchingQuery, { sort, direction, after, limit }: ListRange) {
  const column = SORT_COLUMNS[sort];
  let query = matching.where(column, 'is not', null);
  if (after && after.value !== null) {
    const position = { value: after.value, id: after.id };
    query = query.where((eb) =>
      isAfter(eb, { column, id: 'applications.id' }, position, direction),
    );
  }
  return query.orderBy(column, direction).orderBy('applications.id', direction).limit(limit);
}

function selectWithoutValue(matching: MatchingQuery, { sort, direction, after, limit }: ListRange) {
  let query = matching.where(SORT_COLUMNS[sort], 'is', null);
  if (after?.value === null) {
    query = query.where('applications.id', direction === 'asc' ? '>' : '<', after.id);
  }
  return query.orderBy('applications.id', direction).limit(limit);
}

/** How many applications match, for the total above the list. */
export function countApplications(
  db: Database,
  actor: Actor,
  filter: ApplicationFilter,
): Promise<ApplicationList['total']> {
  return countMatching(db, selectMatching(db, actor, filter));
}

/** Counting further could mean reading 200,000 rows. The page then shows "10,000+". */
const MAX_COUNTED = 10_000;

/** Counts the applications that a query finds, up to a limit. */
export async function countMatching<Selected>(
  db: Database,
  matching: SelectQueryBuilder<Tables, 'applications', Selected>,
): Promise<ApplicationList['total']> {
  const { count } = await db
    .selectFrom(
      matching
        .select('applications.id')
        .limit(MAX_COUNTED + 1)
        .as('matching'),
    )
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .executeTakeFirstOrThrow();
  return { count: Math.min(count, MAX_COUNTED), isExact: count <= MAX_COUNTED };
}

function selectMatching(
  db: Database,
  actor: Actor,
  { round, state, programme, reviewer, receivedFrom, receivedBefore }: ApplicationFilter,
) {
  let query = db
    .selectFrom('applications')
    .modifyFront(planHint({ round, state, reviewer }))
    .where(isVisibleTo(actor));
  if (round !== undefined) query = query.where('applications.round_id', '=', round);
  if (state) query = query.where('applications.state', '=', state);
  if (programme) query = query.where('applications.programme', '=', programme);
  if (reviewer !== undefined) query = query.where(isReviewedBy(reviewer));
  if (receivedFrom) query = query.where('applications.received_at', '>=', receivedFrom);
  if (receivedBefore) query = query.where('applications.received_at', '<', receivedBefore);
  return query;
}

type MatchingQuery = ReturnType<typeof selectMatching>;

/** They took a place, or gave their scores. `planHint` relies on the name of this subquery. */
function isReviewedBy(reviewerId: number): Expression<SqlBool> {
  const eb = expressionBuilder<Tables, 'applications'>();
  return eb(
    'applications.id',
    'in',
    eb
      .selectFrom('reviews')
      .modifyFront(sql`/*+ QB_NAME(reviewed) */`)
      .select('reviews.application_id')
      .whereRef('reviews.org_id', '=', 'applications.org_id')
      .where('reviews.reviewer_id', '=', reviewerId)
      .where('reviews.status', 'in', COUNTING_STATUSES),
  );
}

/** States that applications leave again, so at any time only fairly new ones are in them. */
const PASSING_STATES: readonly ApplicationState[] = [
  'submitted',
  'eligibility',
  'in_review',
  'scored',
];

/** Whether so few applications are in this state that all of them can be read and sorted. */
export function isPassing(state: ApplicationState): boolean {
  return PASSING_STATES.includes(state);
}

/**
 * Tells MySQL how to find the matches, where its own plan took seconds with 200,000 applications.
 *
 * It must start at the applications. Starting at the few rounds, it joined and sorted every match.
 *
 * For a short list, it also likes to go through the index of the sort order until it has enough
 * matches. That works if they are spread evenly. But the applications of one round arrive
 * together, and those in a passing state are new and mostly without a score. So it could pass
 * every row before the first match. For these, it must use an index of the filter.
 *
 * The filter by reviewer is the exception to the first rule: it starts at the reviews of that one
 * person. Starting at the applications, someone with few reviews also meant passing every row.
 */
function planHint({
  round,
  state,
  reviewer,
}: Pick<ApplicationFilter, 'round' | 'state' | 'reviewer'>): RawBuilder<unknown> {
  if (reviewer !== undefined) {
    return readInOrder(
      'JOIN_PREFIX(reviews@reviewed, applications)',
      'INDEX(reviews@reviewed ix_reviews_reviewer)',
    );
  }
  if (round !== undefined) {
    return readInOrder(
      'JOIN_PREFIX(applications)',
      'INDEX(applications ix_applications_round_state, ix_applications_round_received, ix_applications_round_score)',
    );
  }
  if (state && isPassing(state)) {
    return readInOrder('JOIN_PREFIX(applications)', 'INDEX(applications ix_applications_state)');
  }
  return readInOrder('JOIN_PREFIX(applications)');
}

/** Adds what a row of the list shows, including the round and the assigned Officer. */
export function withListColumns<Selected>(
  applications: SelectQueryBuilder<Tables, 'applications', Selected>,
) {
  return applications
    .innerJoin('funding_rounds as round', (join) =>
      join
        .onRef('round.org_id', '=', 'applications.org_id')
        .onRef('round.id', '=', 'applications.round_id'),
    )
    .leftJoin('users as officer', (join) =>
      join
        .onRef('officer.org_id', '=', 'applications.org_id')
        .onRef('officer.id', '=', 'applications.assigned_officer_id'),
    )
    .select([
      'applications.id',
      'applications.state',
      'applications.processing_status',
      'applications.received_at',
      'applications.applicant_name',
      'applications.project_title',
      'applications.amount_requested_minor',
      'applications.programme',
      'applications.priority',
      'applications.final_score',
      'applications.updated_at',
      'round.id as round_id',
      'round.name as round_name',
      'round.currency as round_currency',
      'round.closes_at as round_closes_at',
      'officer.id as officer_id',
      'officer.name as officer_name',
    ]);
}

type ListRow = InferResult<ReturnType<typeof withListColumns>>[number];

/** Turns a row with the columns of `withListColumns` into what the API answers. */
export function toListItem(row: ListRow): ApplicationListItem {
  return {
    id: row.id,
    round: { id: row.round_id, name: row.round_name, currency: row.round_currency },
    state: row.state,
    processingStatus: row.processing_status,
    receivedAt: row.received_at.toISOString(),
    isLate: isLate(row.received_at, row.round_closes_at),
    assignedOfficer:
      row.officer_id !== null && row.officer_name !== null
        ? { id: row.officer_id, name: row.officer_name }
        : null,
    applicantName: row.applicant_name,
    projectTitle: row.project_title,
    amountRequestedMinor: row.amount_requested_minor,
    programme: row.programme,
    priority: row.priority,
    finalScore: row.final_score,
    updatedAt: row.updated_at.toISOString(),
  };
}

/** What the list can be filtered by, sorted by name. */
export async function getFilterOptions(
  db: Database,
  organisationId: number,
): Promise<ApplicationFilterOptions> {
  const [rounds, reviewers] = await Promise.all([
    db
      .selectFrom('funding_rounds')
      .select(['id', 'name'])
      .where('org_id', '=', organisationId)
      .orderBy('name')
      .orderBy('id')
      .execute(),
    listReviewers(db, organisationId),
  ]);
  return { rounds, reviewers };
}

/** Everyone who can give reviews now, and whoever gave one before they left or changed role. */
function listReviewers(db: Database, organisationId: number): Promise<NamedRecord[]> {
  return db
    .selectFrom('users')
    .innerJoin('roles', (join) =>
      join.onRef('roles.org_id', '=', 'users.org_id').onRef('roles.id', '=', 'users.role_id'),
    )
    .select(['users.id', 'users.name'])
    .where('users.org_id', '=', organisationId)
    .where((eb) =>
      eb.or([
        eb.and([eb('users.deactivated_at', 'is', null), eb('roles.code', 'in', REVIEWING_ROLES)]),
        eb.exists(
          eb
            .selectFrom('reviews')
            .select('reviews.id')
            .whereRef('reviews.org_id', '=', 'users.org_id')
            .whereRef('reviews.reviewer_id', '=', 'users.id')
            .where('reviews.status', 'in', COUNTING_STATUSES),
        ),
      ]),
    )
    .orderBy('users.name')
    .orderBy('users.id')
    .execute();
}
