import { useNavigate, useOutlet } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { ViewLinks } from '../../components/ViewLinks';
import { useListLocation } from '../applications/listAddress';
import { useCurrentUser } from '../auth/currentUser';
import { BudgetUse } from './BudgetUse';
import { RankingReport } from './RankingReport';
import { readReportsView, reportsAddress, type ReportsView } from './reportAddress';
import { ReportFilters } from './ReportFilters';
import { TimeAndWorkload } from './TimeAndWorkload';

const TITLES: Readonly<Record<ReportsView['view'], string>> = {
  ranking: 'Ranking',
  budget: 'Budget use',
  workload: 'Time and workload',
};
const VIEWS = ['ranking', 'budget', 'workload'] as const;

/**
 * The reports for Admins, one at a time. The period stays the same from one to the next. An
 * application of the ranking can be open in a drawer on top.
 */
export function ReportsPage() {
  const { organisation } = useCurrentUser();
  const { search } = useListLocation();
  const navigate = useNavigate();
  const choices = readReportsView(search);
  const { view, round, from, to, cursor } = choices;
  const drawer = useOutlet();

  return (
    <>
      <PageHeader
        title="Reports"
        description={`Days are by the clock in ${organisation.timezone}.`}
        isBehindDrawer={drawer !== null}
      />
      <ViewLinks
        label="Reports"
        views={VIEWS.map((name) => ({
          label: TITLES[name],
          to: reportsAddress({ view: name, round, from, to }),
          isCurrent: name === view,
        }))}
      />
      <ReportFilters
        choices={choices}
        onChange={(changes) => void navigate(reportsAddress({ view, round, from, to, ...changes }))}
      />
      {view === 'ranking' && (
        <RankingReport roundId={round} period={{ from, to }} cursor={cursor} />
      )}
      {view === 'budget' && <BudgetUse period={{ from, to }} />}
      {view === 'workload' && <TimeAndWorkload period={{ from, to }} />}
      {drawer}
    </>
  );
}
