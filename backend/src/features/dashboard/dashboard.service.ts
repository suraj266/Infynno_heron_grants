import {
  APPLICATION_STATES,
  PROGRAMMES,
  type ApplicationNumbers,
  type ReviewNumbers,
} from '@heron/shared';
import type { Clock } from '../../infrastructure/clock.js';
import type { Database } from '../../infrastructure/database.js';
import { lastMonths } from '../../infrastructure/local-time.js';
import { requireCan, type UserActor } from '../auth/permissions.js';
import {
  countByProgramme,
  countByState,
  countOwnReviews,
  countReceived,
  type Counts,
} from './dashboard.repository.js';

/** A year, so that the same month a year ago isn't in the chart twice. */
const MONTHS_SHOWN = 12;

/** The numbers on the first page. Reports, which are only for Admins, go into more detail. */
export interface DashboardService {
  /** Months are months in `timezone`, which should be the organisation's, as for reports. */
  countApplications(actor: UserActor, timezone: string): Promise<ApplicationNumbers>;
  countReviews(actor: UserActor): Promise<ReviewNumbers>;
}

/** Creates the dashboard service. */
export function createDashboardService(db: Database, clock: Clock): DashboardService {
  return {
    async countApplications(actor, timezone) {
      requireCan(actor, 'applications.view_all');
      const months = lastMonths(MONTHS_SHOWN, clock(), timezone);
      // One after the other, so that opening the app doesn't take up half of the connections.
      const byState = await countByState(db, actor);
      const byProgramme = await countByProgramme(db, actor);
      const received = await countReceived(db, actor, months);
      return {
        byState: toRecord(APPLICATION_STATES, byState),
        byProgramme: toRecord(PROGRAMMES, byProgramme),
        receivedByMonth: months.map(({ name }) => ({
          month: name,
          count: received.get(name) ?? 0,
        })),
      };
    },

    async countReviews(actor) {
      requireCan(actor, 'reviews.take');
      return countOwnReviews(db, actor);
    },
  };
}

/** Every kind with its count, which is 0 for those that weren't found. */
function toRecord<Kind extends string>(
  kinds: readonly Kind[],
  counts: Counts<Kind>,
): Record<Kind, number> {
  return Object.fromEntries(kinds.map((kind) => [kind, counts.get(kind) ?? 0])) as Record<
    Kind,
    number
  >;
}
