import {
  APPLICATION_STATES,
  PROGRAMME_LABELS,
  PROGRAMMES,
  STATE_LABELS,
  type ApplicationFilterOptions,
  type NamedRecord,
} from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import { FilterX } from 'lucide-react';
import { filterOptionsQuery } from '../../api/applications';
import { Button } from '../../components/Button';
import { PeriodFilter } from '../../components/PeriodFilter';
import { SelectField } from '../../components/SelectField';
import styles from './ApplicationFilters.module.css';
import type { ListChanges, ListView } from './listAddress';

interface ApplicationFiltersProps {
  view: ListView;
  onChange: (changes: ListChanges) => void;
  /** Left out when nothing is filtered. */
  onClear?: () => void;
}

/** Until they have loaded, these filters only offer what is chosen, and to show everything. */
const NO_OPTIONS: ApplicationFilterOptions = { rounds: [], reviewers: [] };

/** Narrows the list down. Every choice applies at once, so there is no button to press. */
export function ApplicationFilters({ view, onChange, onClear }: ApplicationFiltersProps) {
  const { data: { rounds, reviewers } = NO_OPTIONS } = useQuery({
    ...filterOptionsQuery,
    // The list and the other filters work without them.
    throwOnError: false,
  });

  return (
    <div className={styles.filters} role="group" aria-label="Filters">
      <RecordFilter
        label="Round"
        name="round"
        allLabel="All rounds"
        records={rounds}
        chosenId={view.round}
        onChange={(round) => onChange({ round })}
      />
      <SelectField
        label="State"
        name="state"
        value={view.state ?? ''}
        onChange={(state) => onChange({ state })}
      >
        <option value="">All states</option>
        {APPLICATION_STATES.map((state) => (
          <option key={state} value={state}>
            {STATE_LABELS[state]}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Programme"
        name="programme"
        value={view.programme ?? ''}
        onChange={(programme) => onChange({ programme })}
      >
        <option value="">All programmes</option>
        {PROGRAMMES.map((programme) => (
          <option key={programme} value={programme}>
            {PROGRAMME_LABELS[programme]}
          </option>
        ))}
      </SelectField>
      <RecordFilter
        label="Reviewer"
        name="reviewer"
        allLabel="All reviewers"
        records={reviewers}
        chosenId={view.reviewer}
        onChange={(reviewer) => onChange({ reviewer })}
      />
      <PeriodFilter
        from={{
          label: 'Received from',
          name: 'receivedFrom',
          day: view.receivedFrom,
          onChange: (day) => onChange({ receivedFrom: day }),
        }}
        to={{
          label: 'Received to',
          name: 'receivedTo',
          day: view.receivedTo,
          onChange: (day) => onChange({ receivedTo: day }),
        }}
      />
      {onClear && (
        <Button variant="quiet" icon={FilterX} onClick={onClear}>
          Clear filters
        </Button>
      )}
    </div>
  );
}

interface RecordFilterProps {
  label: string;
  name: string;
  /** The choice that doesn't filter. */
  allLabel: string;
  records: readonly NamedRecord[];
  chosenId: number | undefined;
  onChange: (id: string) => void;
}

/** One record to filter by, such as a round. */
function RecordFilter({ allLabel, records, chosenId, ...field }: RecordFilterProps) {
  // From a shared link, or while the names load. Without an option for it, the field would say
  // that nothing is filtered.
  const isUnknown = chosenId !== undefined && !records.some(({ id }) => id === chosenId);
  return (
    <SelectField {...field} value={chosenId?.toString() ?? ''}>
      <option value="">{allLabel}</option>
      {isUnknown && (
        <option value={chosenId}>
          {field.label} {chosenId}
        </option>
      )}
      {records.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </SelectField>
  );
}
