import {
  APPLICATION_STATES,
  PROGRAMME_LABELS,
  PROGRAMMES,
  STATE_LABELS,
  type ApplicationNumbers as Numbers,
} from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import { applicationNumbersQuery } from '../../api/dashboard';
import { decisionTimeQuery } from '../../api/reports';
import { describeError } from '../../api/errors';
import { Alert } from '../../components/Alert';
import { BarList } from '../../components/BarList';
import { Card } from '../../components/Card';
import { ColumnChart } from '../../components/ColumnChart';
import { Loading } from '../../components/Loading';
import { StatTiles, type Stat } from '../../components/StatTiles';
import { formatMonth } from '../../lib/dates';
import { formatCount, formatShare } from '../../lib/numbers';
import { listAddress } from '../applications/listAddress';
import { can, useCurrentUser } from '../auth/currentUser';
import { REPORTS_PATH } from '../reports/reportAddress';
import styles from './DashboardPage.module.css';
import { OpenRounds } from './OpenRounds';

/** How many applications there are, how far they are, and what is left to give. */
export function ApplicationNumbers() {
  const user = useCurrentUser();
  const { data: numbers, error } = useQuery({
    ...applicationNumbersQuery,
    // Shown in place of the numbers, because the rest of the page works without them.
    throwOnError: false,
  });
  const { data: time } = useQuery({
    ...decisionTimeQuery({}),
    enabled: can(user, 'reports.view'),
    // One tile less isn't worth a message.
    throwOnError: false,
  });

  if (!numbers) {
    return error ? <Alert tone="error">{describeError(error)}</Alert> : <Loading />;
  }

  const stats = applicationStats(numbers);
  if (time && time.averageDays !== null) {
    const days = time.averageDays.toLocaleString('en-GB', { maximumFractionDigits: 1 });
    stats.push({
      label: 'Time to decide',
      value: `${days} ${days === '1' ? 'day' : 'days'}`,
      note: 'on average, from receiving to deciding',
      to: REPORTS_PATH,
    });
  }

  return (
    <>
      <StatTiles title="Applications" stats={stats} />
      <div className={styles.charts}>
        <Card title="By state">
          <BarList
            bars={APPLICATION_STATES.map((state) => ({
              label: STATE_LABELS[state],
              count: numbers.byState[state],
              to: listAddress({ state }),
            }))}
          />
        </Card>
        <Card title="Received by month">
          <ColumnChart
            headings={['Month', 'Applications']}
            columns={numbers.receivedByMonth.map(({ month, count }) => ({
              ...formatMonth(month),
              count,
            }))}
          />
        </Card>
        <Card title="By programme">
          <BarList
            bars={PROGRAMMES.map((programme) => ({
              label: PROGRAMME_LABELS[programme],
              count: numbers.byProgramme[programme],
              to: listAddress({ programme }),
            }))}
          />
        </Card>
        <OpenRounds />
      </div>
    </>
  );
}

function applicationStats({ byState, receivedByMonth }: Numbers): Stat[] {
  const undecided = byState.submitted + byState.eligibility + byState.in_review + byState.scored;
  const awarded = byState.awarded + byState.disbursed;
  const decided = awarded + byState.declined;
  const thisMonth = receivedByMonth.at(-1)?.count ?? 0;

  return [
    {
      label: 'Received',
      value: formatCount(undecided + decided),
      note: `${formatCount(thisMonth)} this month`,
      to: listAddress({}),
    },
    {
      label: 'Not decided yet',
      value: formatCount(undecided),
      note: `${formatCount(byState.scored)} ready for a decision`,
    },
    {
      label: 'Awarded',
      value: formatCount(awarded),
      note:
        decided === 0
          ? 'No decisions yet'
          : `${formatShare(awarded, decided)} of ${formatCount(decided)} decided`,
    },
  ];
}
