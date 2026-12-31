import type {
  AwardTotals,
  BudgetReport,
  DecisionTimeReport,
  PendingReviewsReport,
  RankedApplication,
  Ranking,
  RankingInput,
  ReportPeriod,
} from '@heron/shared';
import { recordNotFound } from '../../errors.js';
import type { Database } from '../../infrastructure/database.js';
import { toPage } from '../../infrastructure/keyset.js';
import { startOfDay, startOfNextDay } from '../../infrastructure/local-time.js';
import { requireCan, type Actor } from '../auth/permissions.js';
import { findRound, listRounds } from '../rounds/rounds.repository.js';
import { readPosition, toCursorPosition } from './ranking-cursor.js';
import { rankAfter, type RankingPosition } from './ranks.js';
import {
  countPendingReviews,
  countScored,
  listScored,
  measureDecisions,
  sumAwards,
  type RankingSlice,
  type TimeSpan,
} from './reports.repository.js';

const DAY_SECONDS = 24 * 60 * 60;

/**
 * Reports for Admins. The days of a period are days in `timezone`, which should be the
 * organisation's, so that two Admins see the same numbers. What each period is about is choice 16
 * in docs/01-requirements.md.
 */
export interface ReportsService {
  /** One page of the ranking of a round, without what this person has a conflict with. */
  getRanking(actor: Actor, input: RankingInput, timezone: string): Promise<Ranking>;
  /** What each round has spent, the round that closes last first. */
  getBudgetUse(actor: Actor, period: ReportPeriod, timezone: string): Promise<BudgetReport>;
  getDecisionTime(
    actor: Actor,
    period: ReportPeriod,
    timezone: string,
  ): Promise<DecisionTimeReport>;
  getPendingReviews(
    actor: Actor,
    period: ReportPeriod,
    timezone: string,
  ): Promise<PendingReviewsReport>;
}

/** Creates the reports service. */
export function createReportsService(db: Database): ReportsService {
  return {
    async getRanking(actor, { round: roundId, cursor, limit, ...period }, timezone) {
      requireCan(actor, 'reports.view');
      const round = await findRound(db, actor.organisationId, roundId);
      if (!round) throw recordNotFound('round');

      const slice = { roundId, received: toTimeSpan(period, timezone) };
      const after = cursor === undefined ? undefined : readPosition(cursor);
      const [ranked, counts] = await Promise.all([
        listRanked(db, actor, slice, { after, limit: limit + 1 }),
        countScored(db, actor, slice),
      ]);
      const page = toPage(ranked, limit, ({ position }) => toCursorPosition(position));
      return {
        items: page.items.map(({ application }) => application),
        nextCursor: page.nextCursor,
        round: { id: round.id, name: round.name, currency: round.currency },
        ...counts,
      };
    },

    async getBudgetUse(actor, period, timezone) {
      requireCan(actor, 'reports.view');
      const { organisationId } = actor;
      const [rounds, awards] = await Promise.all([
        listRounds(db, organisationId),
        sumAwards(db, organisationId, toTimeSpan(period, timezone)),
      ]);
      const awardsByRound = Map.groupBy(awards, ({ roundId }) => roundId);
      return rounds.map(({ id, name, currency, budgetMinor }) => {
        const programmes = (awardsByRound.get(id) ?? []).map(
          ({ programme, awardedMinor, disbursedMinor }) => ({
            programme,
            awardedMinor,
            disbursedMinor,
          }),
        );
        return { round: { id, name, currency }, budgetMinor, programmes, ...addUp(programmes) };
      });
    },

    async getDecisionTime(actor, period, timezone) {
      requireCan(actor, 'reports.view');
      const decided = toTimeSpan(period, timezone);
      const { count, averageSeconds } = await measureDecisions(db, actor.organisationId, decided);
      return {
        decided: count,
        averageDays: averageSeconds === null ? null : averageSeconds / DAY_SECONDS,
      };
    },

    async getPendingReviews(actor, period, timezone) {
      requireCan(actor, 'reports.view');
      return countPendingReviews(db, actor.organisationId, toTimeSpan(period, timezone));
    },
  };
}

interface RankedRow {
  application: RankedApplication;
  position: RankingPosition;
}

/**
 * Continues a ranking until it has enough applications that this person may see. The others take
 * up ranks too, so they have to be read, and then another query may be needed to fill the page.
 */
async function listRanked(
  db: Database,
  actor: Actor,
  slice: RankingSlice,
  { after, limit }: { after?: RankingPosition; limit: number },
): Promise<RankedRow[]> {
  const ranked: RankedRow[] = [];
  let position = after;
  let hasMore = true;
  while (hasMore && ranked.length < limit) {
    const rows = await listScored(db, actor, slice, { after: position, limit });
    for (const { isVisible, ...application } of rows) {
      position = rankAfter(position, application);
      const { rank } = position;
      if (isVisible) ranked.push({ application: { rank, ...application }, position });
    }
    hasMore = rows.length === limit;
  }
  return ranked.slice(0, limit);
}

function toTimeSpan({ from, to }: ReportPeriod, timezone: string): TimeSpan {
  return {
    from: from === undefined ? undefined : startOfDay(from, timezone),
    before: to === undefined ? undefined : startOfNextDay(to, timezone),
  };
}

function addUp(parts: readonly AwardTotals[]): AwardTotals {
  return {
    awardedMinor: parts.reduce((sum, { awardedMinor }) => sum + awardedMinor, 0),
    disbursedMinor: parts.reduce((sum, { disbursedMinor }) => sum + disbursedMinor, 0),
  };
}
