import { formatMoney } from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import { CalendarRange } from 'lucide-react';
import { Link } from 'react-router';
import { describeError } from '../../api/errors';
import { roundsQuery } from '../../api/rounds';
import { Alert } from '../../components/Alert';
import { Card } from '../../components/Card';
import { EmptyState } from '../../components/EmptyState';
import { Loading } from '../../components/Loading';
import { ProgressBar } from '../../components/ProgressBar';
import { formatDay } from '../../lib/dates';
import { CARD_LIMIT } from './cardLimit';
import styles from './DashboardPage.module.css';

/** What is left of the budgets of the rounds that take applications now, the next to close first. */
export function OpenRounds() {
  const { data: rounds, error } = useQuery({
    ...roundsQuery,
    // Shown in the card, because the rest of the page works without it.
    throwOnError: false,
  });
  const open = rounds
    ?.filter(({ isClosed }) => !isClosed)
    .toSorted((a, b) => a.closesAt.localeCompare(b.closesAt));

  return (
    <Card title="Open rounds" actions={<Link to="/rounds">See all</Link>}>
      {!open && (error ? <Alert tone="error">{describeError(error)}</Alert> : <Loading />)}
      {open?.length === 0 && (
        <EmptyState icon={CalendarRange}>No round takes applications at the moment.</EmptyState>
      )}
      <ul className={styles.rounds}>
        {open?.slice(0, CARD_LIMIT).map((round) => (
          <li key={round.id}>
            <p className={styles.round}>
              <strong>{round.name}</strong> until {formatDay(round.closesOn)}
            </p>
            <ProgressBar value={round.awardedMinor} max={round.budgetMinor}>
              {formatMoney(round.awardedMinor, round.currency)} of{' '}
              {formatMoney(round.budgetMinor, round.currency)} awarded
            </ProgressBar>
          </li>
        ))}
      </ul>
    </Card>
  );
}
