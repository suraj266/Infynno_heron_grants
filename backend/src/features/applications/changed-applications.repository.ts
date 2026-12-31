/** SQL for the applications that changed, as partners ask for them (docs/05-api-design.md). */
import type { ApplicationListItem, ApplicationState } from '@heron/shared';
import type { RawBuilder } from 'kysely';
import type { Database } from '../../infrastructure/database.js';
import { isAfter } from '../../infrastructure/keyset.js';
import { readInOrder } from '../../infrastructure/query-hints.js';
import type { Actor } from '../auth/permissions.js';
import { isVisibleTo } from './application-access.js';
import { isPassing, toListItem, withListColumns } from './application-list.repository.js';

/** An application in this list: what the web app's list has, and what only partners need. */
export interface ChangedApplication extends ApplicationListItem {
  externalReference: string | null;
  awardedMinor: number | null;
}

/** Which changes to list. What is left out doesn't matter. */
export interface ChangeFilter {
  round?: number;
  state?: ApplicationState;
  /** Included itself, so that no change of the same millisecond is missed. */
  changedSince?: Date;
}

/**
 * The applications that this actor may see and that match the filter, by their last change, oldest
 * first. An application that changes meanwhile moves to the end, so a partner never misses one.
 */
export async function listChangedApplications(
  db: Database,
  actor: Actor,
  { round, state, changedSince }: ChangeFilter,
  { after, limit }: { after?: { value: Date; id: number }; limit: number },
): Promise<ChangedApplication[]> {
  let query = db
    .selectFrom('applications')
    .modifyFront(planHint({ round, state }))
    .where(isVisibleTo(actor));
  if (round !== undefined) query = query.where('applications.round_id', '=', round);
  if (state) query = query.where('applications.state', '=', state);
  if (changedSince) query = query.where('applications.updated_at', '>=', changedSince);
  if (after) {
    const columns = { column: 'applications.updated_at', id: 'applications.id' } as const;
    query = query.where((eb) => isAfter(eb, columns, after, 'asc'));
  }

  const rows = await withListColumns(query)
    .select(['applications.external_reference', 'applications.awarded_minor'])
    .orderBy('applications.updated_at')
    .orderBy('applications.id')
    .limit(limit)
    .execute();
  return rows.map((row) => ({
    ...toListItem(row),
    externalReference: row.external_reference,
    awardedMinor: row.awarded_minor,
  }));
}

/**
 * Tells MySQL how to find the matches, for the same reasons as in the list of the web app. A round
 * and a passing state have few enough applications to sort them. For everything else, the index of
 * the last change has the matches in order already, and reading stops at the limit.
 */
function planHint({ round, state }: ChangeFilter): RawBuilder<unknown> {
  if (round !== undefined) {
    return readInOrder(
      'JOIN_PREFIX(applications)',
      'INDEX(applications ix_applications_round_state, ix_applications_round_received)',
    );
  }
  if (state && isPassing(state)) {
    return readInOrder('JOIN_PREFIX(applications)', 'INDEX(applications ix_applications_state)');
  }
  return readInOrder('JOIN_PREFIX(applications)', 'INDEX(applications ix_applications_updated)');
}
