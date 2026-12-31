/**
 * SQL for the reports. MySQL chose a slower index for some of these queries, so they name the one
 * that holds every column they need (docs/03-database-design.md).
 */
import type {
  AwardTotals,
  PendingReviewsReport,
  Programme,
  RankedApplication,
} from '@heron/shared';
import { sql, type Expression, type ExpressionBuilder, type NotNull, type SqlBool } from 'kysely';
import type { Database } from '../../infrastructure/database.js';
import type { Tables } from '../../infrastructure/database-tables.js';
import { isAfter } from '../../infrastructure/keyset.js';
import { isVisibleTo } from '../applications/application-access.js';
import type { Actor } from '../auth/permissions.js';

/** A stretch of time. An end that is left out is open. */
export interface TimeSpan {
  from?: Date;
  /** Not included itself. */
  before?: Date;
}

/** The applications of one ranking. */
export interface RankingSlice {
  roundId: number;
  received: TimeSpan;
}

/** An application before its rank is known. */
export interface ScoredApplication extends Omit<RankedApplication, 'rank'> {
  /** False if this person has a conflict of interest with the applicant. */
  isVisible: boolean;
}

/** Applications of a round with a final score, the best first, also those that are not visible. */
export async function listScored(
  db: Database,
  actor: Actor,
  slice: RankingSlice,
  { after, limit }: { after?: { score: string; id: number }; limit: number },
): Promise<ScoredApplication[]> {
  let query = selectScored(db, actor, slice);
  if (after) {
    const columns = { column: 'applications.final_score', id: 'applications.id' } as const;
    const position = { value: after.score, id: after.id };
    query = query.where((eb) => isAfter(eb, columns, position, 'desc'));
  }
  const rows = await query
    .select((eb) => [
      'applications.id',
      'applications.applicant_name as applicantName',
      'applications.project_title as projectTitle',
      'applications.programme',
      'applications.state',
      'applications.final_score as finalScore',
      'applications.amount_requested_minor as amountRequestedMinor',
      'applications.awarded_minor as awardedMinor',
      eb
        .selectFrom('reviews')
        .select((reviews) => reviews.fn.countAll<number>().as('count'))
        .whereRef('reviews.org_id', '=', 'applications.org_id')
        .whereRef('reviews.application_id', '=', 'applications.id')
        .where('reviews.status', '=', 'submitted')
        .$asScalar()
        .$notNull()
        .as('reviews'),
      eb.and([isVisibleTo(actor)]).as('isVisible'),
    ])
    .$narrowType<{ finalScore: NotNull }>()
    .orderBy('applications.final_score', 'desc')
    .orderBy('applications.id', 'desc')
    .limit(limit)
    .execute();
  // MySQL has no booleans of its own, and answers 0 or 1.
  return rows.map((row) => ({ ...row, isVisible: Boolean(row.isVisible) }));
}

/** How long the ranking is, and how many of its applications are not visible to this person. */
export async function countScored(
  db: Database,
  actor: Actor,
  slice: RankingSlice,
): Promise<{ total: number; leftOut: number }> {
  const { total, visible } = await selectScored(db, actor, slice)
    .select((eb) => [
      eb.fn.countAll<number>().as('total'),
      eb.fn.count<number>(eb.case().when(isVisibleTo(actor)).then(1).end()).as('visible'),
    ])
    .executeTakeFirstOrThrow();
  return { total, leftOut: total - visible };
}

function selectScored(
  db: Database,
  { organisationId }: Actor,
  { roundId, received }: RankingSlice,
) {
  return db
    .selectFrom('applications')
    .modifyFront(sql`/*+ INDEX(applications ix_applications_round_score) */`)
    .where('applications.org_id', '=', organisationId)
    .where('applications.round_id', '=', roundId)
    .where('applications.final_score', 'is not', null)
    .where((eb) => isWithin(eb, 'applications.received_at', received));
}

/** What was awarded in this time, for each round and programme that has an award in it. */
export async function sumAwards(
  db: Database,
  organisationId: number,
  awarded: TimeSpan,
): Promise<(AwardTotals & { roundId: number; programme: Programme })[]> {
  const rows = await db
    .selectFrom('applications')
    .modifyFront(sql`/*+ INDEX(applications ix_applications_budget) */`)
    .select((eb) => [
      'round_id as roundId',
      'programme',
      eb.fn.sum<string>('awarded_minor').as('awarded'),
      eb.fn
        .sum<string>(
          eb.case().when('state', '=', 'disbursed').then(eb.ref('awarded_minor')).else(0).end(),
        )
        .as('disbursed'),
    ])
    .where('org_id', '=', organisationId)
    .where('state', 'in', ['awarded', 'disbursed'])
    .where((eb) => isWithin(eb, 'decided_at', awarded))
    .groupBy(['round_id', 'programme'])
    .orderBy('round_id')
    .orderBy('programme')
    // Nothing goes to review without a programme, and so nothing is awarded without one.
    .$narrowType<{ programme: NotNull }>()
    .execute();
  return rows.map(({ roundId, programme, awarded: awardedSum, disbursed }) => ({
    roundId,
    programme,
    // MySQL adds up whole numbers exactly, and sends the sum as text.
    awardedMinor: Number(awardedSum),
    disbursedMinor: Number(disbursed),
  }));
}

/** How many applications were decided in this time, and how long that took on average. */
export async function measureDecisions(
  db: Database,
  organisationId: number,
  decided: TimeSpan,
): Promise<{ count: number; averageSeconds: number | null }> {
  const { count, averageSeconds } = await db
    .selectFrom('applications')
    .modifyFront(sql`/*+ INDEX(applications ix_applications_decided) */`)
    .select((eb) => [
      eb.fn.countAll<number>().as('count'),
      sql<string | null>`AVG(TIMESTAMPDIFF(SECOND, received_at, decided_at))`.as('averageSeconds'),
    ])
    .where('org_id', '=', organisationId)
    .where('decided_at', 'is not', null)
    .where((eb) => isWithin(eb, 'decided_at', decided))
    .executeTakeFirstOrThrow();
  return { count, averageSeconds: averageSeconds === null ? null : Number(averageSeconds) };
}

/** Who still has to give scores for places that they took in this time, and for how many. */
export async function countPendingReviews(
  db: Database,
  organisationId: number,
  taken: TimeSpan,
): Promise<PendingReviewsReport> {
  const rows = await db
    .selectFrom('reviews')
    // Goes from person to person in the index of their reviews, and only to those that are pending.
    // Without the hint, MySQL read every review of the organisation.
    .modifyFront(sql`/*+ JOIN_PREFIX(users, reviews) INDEX(reviews ix_reviews_reviewer) */`)
    .innerJoin('users', (join) =>
      join
        .onRef('users.org_id', '=', 'reviews.org_id')
        .onRef('users.id', '=', 'reviews.reviewer_id'),
    )
    .select((eb) => ['users.id', 'users.name', eb.fn.countAll<number>().as('pending')])
    .where('reviews.org_id', '=', organisationId)
    .where('reviews.status', '=', 'pending')
    .where((eb) => isWithin(eb, 'reviews.created_at', taken))
    .groupBy(['users.id', 'users.name'])
    .orderBy('pending', 'desc')
    .orderBy('users.name')
    .orderBy('users.id')
    .execute();
  return rows.map(({ id, name, pending }) => ({ reviewer: { id, name }, pending }));
}

type MomentColumn =
  'received_at' | 'decided_at' | 'applications.received_at' | 'reviews.created_at';

/** The condition for moments in a stretch of time. */
function isWithin<TB extends keyof Tables>(
  eb: ExpressionBuilder<Tables, TB>,
  column: MomentColumn,
  { from, before }: TimeSpan,
): Expression<SqlBool> {
  const moment = sql.ref<Date>(column);
  return eb.and([
    ...(from ? [eb(moment, '>=', from)] : []),
    ...(before ? [eb(moment, '<', before)] : []),
  ]);
}
