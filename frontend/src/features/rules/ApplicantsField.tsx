import type { NamedRecord } from '@heron/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useRef } from 'react';
import { applicantsQuery } from '../../api/applicants';
import { ComboboxField, type ComboboxOption } from '../../components/ComboboxField';
import { IconButton } from '../../components/IconButton';
import type { FieldBinding } from '../../components/useForm';
import { useApplicantSearch } from '../applicants/useApplicantSearch';
import styles from './ApplicantsField.module.css';
import { joinList, splitList } from '../../lib/valueList';

interface ApplicantsFieldProps extends FieldBinding {
  label: string;
  isLabelHidden?: boolean;
  /** Whether more than one applicant can be chosen. */
  isSeveral: boolean;
  /** The names of applicants that can be in the field. The form itself only holds their ids. */
  known: readonly NamedRecord[];
  /** Called before `onChange`, so that the name is known by then. */
  onFind: (applicant: NamedRecord) => void;
}

/** One or more applicants, found by name. */
export function ApplicantsField({
  label,
  isLabelHidden,
  isSeveral,
  known,
  value,
  error,
  onFind,
  onChange,
}: ApplicantsFieldProps) {
  const { search, fieldFor } = useApplicantSearch();
  const applicants = useInfiniteQuery({ ...applicantsQuery(search), throwOnError: false });
  const comboboxRef = useRef<{ focus: () => void }>(null);
  const found = applicants.data?.pages.flatMap(({ items }) => items) ?? [];
  const chosenIds = splitList(value);
  const chosen = chosenIds.map((id): ComboboxOption => {
    const name = known.find((applicant) => String(applicant.id) === id)?.name;
    return { id: Number(id), label: name ?? `Applicant ${id}` };
  });

  function choose(option: ComboboxOption | null) {
    if (option) onFind({ id: option.id, name: option.label });
    const id = option ? String(option.id) : '';
    if (!isSeveral) onChange(id);
    else if (!chosenIds.includes(id)) onChange(joinList([...chosenIds, id]));
  }

  function remove(removedId: number) {
    // Before the button goes away with the applicant, and focus with it.
    comboboxRef.current?.focus();
    onChange(joinList(chosenIds.filter((id) => id !== String(removedId))));
  }

  return (
    <div className={styles.box}>
      <ComboboxField
        ref={comboboxRef}
        label={label}
        isLabelHidden={isLabelHidden}
        error={error}
        placeholder={isSeveral ? 'Search by name to add one' : 'Search by name'}
        value={isSeveral ? null : (chosen[0] ?? null)}
        onChange={choose}
        {...fieldFor(applicants)}
        options={found.map(({ id, name }) => ({ id, label: name }))}
      />
      {isSeveral && chosen.length > 0 && (
        <ul className={styles.chosen} aria-label="Chosen applicants">
          {chosen.map(({ id, label: name }) => (
            <li key={id} className={styles.applicant}>
              {name}
              <IconButton icon={X} label={`Remove ${name}`} onClick={() => remove(id)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
