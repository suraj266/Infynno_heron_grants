import { formatMoney, type ReportPeriod, type RoundBudget } from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import { CalendarRange } from 'lucide-react';
import { budgetQuery } from '../../api/reports';
import { Card } from '../../components/Card';
import { EmptyState } from '../../components/EmptyState';
import { Loading } from '../../components/Loading';
import { ProgrammeChip } from '../../components/ProgrammeChip';
import { ProgressBar } from '../../components/ProgressBar';
import { SectionLabel } from '../../components/SectionLabel';
import styles from './BudgetUse.module.css';

/** What each round has spent of its budget, and on which programmes. */
export function BudgetUse({ period }: { period: ReportPeriod }) {
  const { data: rounds, isPlaceholderData } = useQuery(budgetQuery(period));
  if (!rounds) return <Loading />;
  if (rounds.length === 0) {
    return <EmptyState icon={CalendarRange}>There are no funding rounds yet.</EmptyState>;
  }
  return (
    <ul className={styles.rounds} aria-label="Rounds" aria-busy={isPlaceholderData}>
      {rounds.map((budget) => (
        <li key={budget.round.id}>
          <RoundBudgetCard budget={budget} />
        </li>
      ))}
    </ul>
  );
}

function RoundBudgetCard({ budget }: { budget: RoundBudget }) {
  const { round, budgetMinor, awardedMinor, disbursedMinor, programmes } = budget;
  const amount = (minor: number) => formatMoney(minor, round.currency);

  return (
    <Card title={round.name}>
      <div className={styles.bars}>
        <ProgressBar value={awardedMinor} max={budgetMinor}>
          {amount(awardedMinor)} of {amount(budgetMinor)} awarded
        </ProgressBar>
        <ProgressBar value={disbursedMinor} max={budgetMinor}>
          {amount(disbursedMinor)} of {amount(budgetMinor)} paid
        </ProgressBar>
      </div>
      {programmes.length > 0 && (
        <div className={styles.programmes}>
          <SectionLabel as="h3">Awarded by programme</SectionLabel>
          <ul className={styles.list}>
            {programmes.map((totals) => (
              <li key={totals.programme} className={styles.programme}>
                <ProgrammeChip programme={totals.programme} />
                <ProgressBar value={totals.awardedMinor} max={awardedMinor}>
                  {amount(totals.awardedMinor)} awarded, {amount(totals.disbursedMinor)} paid
                </ProgressBar>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
