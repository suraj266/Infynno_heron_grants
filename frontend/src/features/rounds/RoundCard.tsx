import { formatMoney, type Round } from '@heron/shared';
import { Pencil } from 'lucide-react';
import { Card } from '../../components/Card';
import { Chip } from '../../components/Chip';
import { IconButton } from '../../components/IconButton';
import { ProgressBar } from '../../components/ProgressBar';
import { formatDay } from '../../lib/dates';
import styles from './RoundCard.module.css';

interface RoundCardProps {
  round: Round;
  /** Left out for people who may only look. */
  onEdit?: () => void;
}

/** One funding round: until when it is open, and how much of its budget is used. */
export function RoundCard({ round, onEdit }: RoundCardProps) {
  const { name, currency, budgetMinor, awardedMinor, isClosed } = round;
  const amount = (minor: number) => formatMoney(minor, currency);

  return (
    <Card
      title={name}
      actions={onEdit && <IconButton icon={Pencil} label={`Edit ${name}`} onClick={onEdit} />}
    >
      <p className={styles.closing}>
        <Chip tone={isClosed ? 'neutral' : 'green'}>{isClosed ? 'Closed' : 'Open'}</Chip>{' '}
        {isClosed ? 'since' : 'until'} {formatDay(round.closesOn)}, {round.closesTime}
      </p>
      <ProgressBar value={awardedMinor} max={budgetMinor}>
        {amount(awardedMinor)} of {amount(budgetMinor)} awarded,{' '}
        {amount(budgetMinor - awardedMinor)} left
      </ProgressBar>
    </Card>
  );
}
