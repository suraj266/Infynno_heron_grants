import type {
  BudgetReport,
  DecisionTimeReport,
  PendingReviewsReport,
  Ranking,
  RankingInput,
  ReportPeriod,
} from '@heron/shared';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { APPLICATIONS_KEY } from './applications';
import { request, withQuery } from './client';

/** Every report is about applications, so it is loaded again with their lists when one changes. */
const reportKey = (name: string, filters: object) => [
  ...APPLICATIONS_KEY,
  'reports',
  name,
  filters,
];

function reportQuery<Report>(name: string, filters: object) {
  return queryOptions({
    queryKey: reportKey(name, filters),
    queryFn: ({ signal }) =>
      request<Report>('GET', withQuery(`/api/reports/${name}`, filters), { signal }),
    placeholderData: keepPreviousData,
  });
}

/** One page of the ranking of a round, the best score first. For Admins, as every report. */
export function rankingQuery(filters: Omit<RankingInput, 'limit'>) {
  return reportQuery<Ranking>('ranking', filters);
}

/** What each round has spent of its budget, for awards made in the period. */
export function budgetQuery(period: ReportPeriod) {
  return reportQuery<BudgetReport>('budget', period);
}

/** How long it took to decide, for decisions made in the period. */
export function decisionTimeQuery(period: ReportPeriod) {
  return reportQuery<DecisionTimeReport>('decision-time', period);
}

/** Who has reviews to give, for places taken in the period. */
export function pendingReviewsQuery(period: ReportPeriod) {
  return reportQuery<PendingReviewsReport>('pending-reviews', period);
}
