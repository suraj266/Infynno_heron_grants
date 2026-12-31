import { useQuery } from '@tanstack/react-query';
import { roundsQuery } from '../../api/rounds';
import { PeriodFilter } from '../../components/PeriodFilter';
import { SelectField } from '../../components/SelectField';
import type { ReportChanges, ReportsView } from './reportAddress';
import styles from './ReportFilters.module.css';

/** What the period is about, which isn't the same for each report. */
const PERIOD_MEANINGS: Readonly<Record<ReportsView['view'], string>> = {
  ranking: 'The period is about the day an application was received.',
  budget: 'The period is about the day a grant was awarded.',
  workload:
    'The period is about the day an application was decided, and the day a review place was taken.',
};

interface ReportFiltersProps {
  choices: ReportsView;
  onChange: (changes: ReportChanges) => void;
}

/** The period of every report, and the round of the ranking. Every choice applies at once. */
export function ReportFilters({ choices, onChange }: ReportFiltersProps) {
  const { view, round, from, to } = choices;
  return (
    <div className={styles.filters} role="group" aria-label="Filters">
      {view === 'ranking' && (
        <RoundField roundId={round} onChange={(chosen) => onChange({ round: chosen })} />
      )}
      <PeriodFilter
        from={{
          label: 'From',
          name: 'from',
          day: from,
          onChange: (day) => onChange({ from: day }),
        }}
        to={{ label: 'To', name: 'to', day: to, onChange: (day) => onChange({ to: day }) }}
      />
      <p className={styles.note}>{PERIOD_MEANINGS[view]}</p>
    </div>
  );
}

interface RoundFieldProps {
  roundId: number | undefined;
  onChange: (id: string) => void;
}

function RoundField({ roundId, onChange }: RoundFieldProps) {
  const { data: rounds = [] } = useQuery(roundsQuery);
  const isKnown = rounds.some(({ id }) => id === roundId);
  return (
    <SelectField
      label="Round"
      name="round"
      value={isKnown ? String(roundId) : ''}
      onChange={onChange}
    >
      <option value="">Choose a round</option>
      {rounds.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </SelectField>
  );
}
