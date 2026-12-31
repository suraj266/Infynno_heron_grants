import { type Applicant, APPLICANT_TYPE_LABELS } from '@heron/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link2, Plus } from 'lucide-react';
import { useImperativeHandle, useRef, useState, type Ref } from 'react';
import { applicantsQuery } from '../../api/applicants';
import { Button } from '../../components/Button';
import { ComboboxField, type ComboboxOption } from '../../components/ComboboxField';
import { useApplicantSearch } from '../applicants/useApplicantSearch';
import { can, useCurrentUser } from '../auth/currentUser';
import styles from './ApplicantField.module.css';

type ApplicantToLink = Pick<Applicant, 'id' | 'name' | 'type'>;

interface ApplicantFieldProps {
  applicant: ApplicantToLink | null | undefined;
  /** What the search starts with. */
  nameInDocument: string;
  error: string | undefined;
  onChange: (applicant: ApplicantToLink | undefined) => void;
  /** Starts adding an applicant that isn't in the list yet. */
  onAdd: () => void;
  /** For moving focus here after an applicant was added. */
  ref?: Ref<{ focus: () => void }>;
}

/** Links the application to an applicant from the list, usually the one named in the PDF. */
export function ApplicantField({
  applicant,
  nameInDocument,
  error,
  onChange,
  onAdd,
  ref,
}: ApplicantFieldProps) {
  const user = useCurrentUser();
  // Only the name when the form opened counts, or the list would change with every letter typed.
  const [firstSearch] = useState(applicant ? '' : nameInDocument.trim());
  const { search, fieldFor } = useApplicantSearch(firstSearch);
  const applicants = useInfiniteQuery({ ...applicantsQuery(search), throwOnError: false });
  const searchField = fieldFor(applicants);
  const found = applicants.data?.pages.flatMap(({ items }) => items) ?? [];

  const [onlyMatch, ...otherMatches] = found;
  const suggestion =
    search !== '' && !searchField.isLoading && otherMatches.length === 0 ? onlyMatch : undefined;

  const comboboxRef = useRef<{ focus: () => void }>(null);
  useImperativeHandle(ref, () => ({ focus: () => comboboxRef.current?.focus() }));

  return (
    <div className={styles.box}>
      <ComboboxField
        ref={comboboxRef}
        label="Applicant"
        hint="Links the application to your list of applicants."
        error={error}
        placeholder="Search by name"
        value={applicant ? toOption(applicant) : null}
        onChange={(option) => onChange(found.find(({ id }) => id === option?.id))}
        initialSearch={firstSearch}
        {...searchField}
        options={found.map(toOption)}
      />
      {!applicant && (
        <div className={styles.shortcuts}>
          {suggestion && (
            <Button
              variant="secondary"
              size="small"
              icon={Link2}
              onClick={() => {
                // Before this button goes away with the choice, and focus with it.
                comboboxRef.current?.focus();
                onChange(suggestion);
              }}
            >
              Link to {suggestion.name}
            </Button>
          )}
          {can(user, 'applicants.manage') && (
            <Button variant="quiet" size="small" icon={Plus} onClick={onAdd}>
              Add new applicant
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function toOption({ id, name, type }: ApplicantToLink): ComboboxOption {
  return { id, label: name, detail: APPLICANT_TYPE_LABELS[type] };
}
