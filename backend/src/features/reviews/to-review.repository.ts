/** SQL for the applications that wait for a review by one person. */
import { PRIORITIES, type ApplicationList, type Priority, type ToReviewItem } from '@heron/shared';
import type { Expression, ExpressionBuilder, SqlBool } from 'kysely';
import type { Database } from '../../infrastructure/database.js';
import type { Tables } from '../../infrastructure/database-tables.js';
import { isAfter } from '../../infrastructure/keyset.js';
import { readInOrder } from '../../infrastructure/query-hints.js';
import {
  countMatching,
  toListItem,
  withListColumns,
} from '../applications/application-list.repository.js';
import type { UserActor } from '../auth/permissions.js';
import { canTakePlace, hasConflict, hasPendingReview, personWith } from './review-eligibility.js';

/** The last row of a page. The next page starts after it. */
export interface ToReviewPosition {
  priority: Priority;
  receivedAt: Date;
  id: number;
}

/**
 * The applications where this person has a pending review or could take a place, the most urgent
 * first and then the oldest.
 */
export async function listToReview(
  db: Database,
  actor: UserActor,
  { after, limit }: { after?: ToReviewPosition; limit: number },
): Promise<ToReviewItem[]> {
  let query = selectToReview(db, actor);
  if (after) query = query.where((eb) => isFurtherDown(eb, after));
  const rows = await withListColumns(query)
    .select((eb) => [
      eb.and([hasPendingReview(personWith(actor))]).as('has_place'),
      eb('applications.required_reviews', '-', eb.ref('applications.active_reviews'))
        .$castTo<number>()
        .as('open_places'),
    ])
    .orderBy('applications.priority', 'desc')
    .orderBy('applications.received_at')
    .orderBy('applications.id')
    .limit(limit)
    .execute();
  return rows.map((row) => ({
    ...toListItem(row),
    // MySQL has no booleans of its own, and answers 0 or 1.
    hasPlace: Boolean(row.has_place),
    openPlaces: row.open_places,
  }));
}

/** How many applications wait for this person. */
export function countToReview(db: Database, actor: UserActor): Promise<ApplicationList['total']> {
  return countMatching(db, selectToReview(db, actor));
}

/**
 * All of these are visible to this person, because `isVisibleTo` asks for less: a place they could
 * take, or any review that counts. Asking it as well would only double the work of the count.
 *
 * MySQL has to read the applications in review from the index that has the order of this list. It
 * then stops as soon as the page is full, and never sorts.
 */
function selectToReview(db: Database, actor: UserActor) {
  const person = personWith(actor);
  return db
    .selectFrom('applications')
    .modifyFront(
      readInOrder('JOIN_PREFIX(applications)', 'INDEX(applications ix_applications_inbox)'),
    )
    .where('applications.org_id', '=', actor.organisationId)
    .where('applications.state', '=', 'in_review')
    .where((eb) => eb.not(hasConflict(person)))
    .where((eb) => eb.or([canTakePlace(person), hasPendingReview(person)]));
}

/**
 * The condition for rows after a position. The less urgent priorities are listed one by one,
 * because MySQL compares an ENUM with `<` by its text, where "high" comes before "low".
 */
function isFurtherDown(
  eb: ExpressionBuilder<Tables, 'applications'>,
  { priority, receivedAt, id }: ToReviewPosition,
): Expression<SqlBool> {
  const columns = { column: 'applications.received_at', id: 'applications.id' } as const;
  const lessUrgent = PRIORITIES.slice(0, PRIORITIES.indexOf(priority));
  return eb.or([
    ...lessUrgent.map((lower) => eb('applications.priority', '=', lower)),
    eb.and([
      eb('applications.priority', '=', priority),
      isAfter(eb, columns, { value: receivedAt, id }, 'asc'),
    ]),
  ]);
}
