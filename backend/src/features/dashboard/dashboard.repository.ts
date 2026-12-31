/** SQL for the numbers on the dashboard. */
import type { ApplicationState, Programme, ReviewNumbers } from '@heron/shared';
import { expressionBuilder, type Expression, type SqlBool } from 'kysely';
import type { Database } from '../../infrastructure/database.js';
import type { Tables } from '../../infrastructure/database-tables.js';
import type { Month } from '../../infrastructure/local-time.js';
import type { UserActor } from '../auth/permissions.js';
import { hasConflict, personWith } from '../reviews/review-eligibility.js';

/** How many there are of each kind. Kinds without any may be missing. */
export type Counts<Kind extends string> = ReadonlyMap<Kind, number>;

interface CountRow<Kind extends string> {
  /** Null if it isn't known yet, as the programme before the PDF has been read. */
  kind: Kind | null;
  count: number;
}

/** The applications in each state that this person can see. */
export function countByState(db: Database, actor: UserActor): Promise<Counts<ApplicationState>> {
  return countVisible(actor, (condition) =>
    db
      .selectFrom('applications')
      .select((eb) => ['state as kind', eb.fn.countAll<number>().as('count')])
      .where(condition)
      .groupBy('state')
      .execute(),
  );
}

/** The applications for each programme that this person can see. */
export function countByProgramme(db: Database, actor: UserActor): Promise<Counts<Programme>> {
  return countVisible(actor, (condition) =>
    db
      .selectFrom('applications')
      .select((eb) => ['programme as kind', eb.fn.countAll<number>().as('count')])
      .where(condition)
      .groupBy('programme')
      .execute(),
  );
}

/** The applications received in each of these months that this person can see, by its name. */
export function countReceived(
  db: Database,
  actor: UserActor,
  months: readonly Month[],
): Promise<Counts<string>> {
  return countVisible(actor, async (condition) => {
    // One short range of the index for each month, all in one query.
    const row = await db
      .selectNoFrom((eb) =>
        months.map(({ name, from, before }) =>
          eb
            .selectFrom('applications')
            .select((applications) => applications.fn.countAll<number>().as('count'))
            .where(condition)
            .where('received_at', '>=', from)
            .where('received_at', '<', before)
            .$asScalar()
            .$notNull()
            .as(name),
        ),
      )
      .executeTakeFirstOrThrow();
    return Object.entries(row).map(([kind, count]) => ({ kind, count }));
  });
}

/** The reviews of this person that count, by whether the scores are still missing. */
export async function countOwnReviews(
  db: Database,
  { organisationId, userId }: UserActor,
): Promise<ReviewNumbers> {
  const rows = await db
    .selectFrom('reviews')
    .select((eb) => ['status', eb.fn.countAll<number>().as('count')])
    .where('org_id', '=', organisationId)
    .where('reviewer_id', '=', userId)
    .where('status', 'in', ['pending', 'submitted'])
    .groupBy('status')
    .execute();
  const countOf = (wanted: keyof ReviewNumbers) =>
    rows.find(({ status }) => status === wanted)?.count ?? 0;
  return { pending: countOf('pending'), submitted: countOf('submitted') };
}

/**
 * Runs a count twice, for all applications and for those that a conflict of interest hides from
 * this person, and takes the second away from the first. An index alone can answer the first, and
 * the second is about few applications. With `isVisibleTo` in one query, MySQL had to look up the
 * applicant of every application, which took ten times as long with 200,000 of them.
 */
async function countVisible<Kind extends string>(
  actor: UserActor,
  count: (condition: Expression<SqlBool>) => Promise<CountRow<Kind>[]>,
): Promise<Counts<Kind>> {
  const eb = expressionBuilder<Tables, 'applications'>();
  const isOwn = eb('applications.org_id', '=', actor.organisationId);
  const [all, hidden] = await Promise.all([
    count(isOwn),
    count(eb.and([isOwn, hasConflict(personWith(actor))])),
  ]);

  const counts = new Map<Kind, number>();
  for (const row of all) if (row.kind !== null) counts.set(row.kind, row.count);
  for (const row of hidden) {
    if (row.kind !== null) counts.set(row.kind, (counts.get(row.kind) ?? 0) - row.count);
  }
  return counts;
}
