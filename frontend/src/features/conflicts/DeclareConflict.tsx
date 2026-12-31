import type { NamedRecord } from '@heron/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { conflictApplicantsQuery, declareConflictMutation } from '../../api/conflicts';
import { Button } from '../../components/Button';
import { ComboboxField } from '../../components/ComboboxField';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useToast } from '../../components/toastContext';
import { useApplicantSearch } from '../applicants/useApplicantSearch';
import styles from './DeclareConflict.module.css';

/** Declares a conflict with an applicant, after a question that says what it leads to. */
export function DeclareConflict() {
  const { search, fieldFor } = useApplicantSearch();
  const applicants = useQuery({ ...conflictApplicantsQuery(search), throwOnError: false });
  const { mutateAsync: declareConflict } = useMutation(declareConflictMutation);
  const showToast = useToast();
  const comboboxRef = useRef<{ focus: () => void }>(null);
  const [applicant, setApplicant] = useState<NamedRecord>();
  const [error, setError] = useState<string>();
  const [isAsking, setIsAsking] = useState(false);

  function ask(event: FormEvent) {
    event.preventDefault();
    if (applicant) {
      setIsAsking(true);
    } else {
      setError('Choose an applicant');
      comboboxRef.current?.focus();
    }
  }

  async function declare({ id, name }: NamedRecord) {
    await declareConflict({ applicantId: id });
    showToast(`Conflict with ${name} declared.`);
    setApplicant(undefined);
  }

  return (
    <>
      <form className={styles.form} noValidate onSubmit={ask}>
        <ComboboxField
          ref={comboboxRef}
          label="Applicant"
          error={error}
          placeholder="Search by name"
          value={applicant ? { id: applicant.id, label: applicant.name } : null}
          onChange={(option) => {
            setApplicant(option ? { id: option.id, name: option.label } : undefined);
            setError(undefined);
          }}
          {...fieldFor(applicants)}
          options={applicants.data?.map(({ id, name }) => ({ id, label: name })) ?? []}
        />
        <div>
          <Button type="submit">Declare conflict</Button>
        </div>
      </form>

      {isAsking && applicant && (
        <ConfirmDialog
          title={`Declare a conflict with ${applicant.name}?`}
          confirmLabel="Declare conflict"
          busyLabel="Declaring"
          onConfirm={() => declare(applicant)}
          onClose={() => setIsAsking(false)}
        >
          <div className={styles.consequences}>
            <p>You won&apos;t see their applications any more.</p>
            <p>
              Your reviews of this applicant stop counting, also those you have submitted, and
              someone else has to review instead. You can&apos;t get them back by removing the
              conflict later.
            </p>
            <p>Awards, payments and refusals that were decided before stay as they are.</p>
          </div>
        </ConfirmDialog>
      )}
    </>
  );
}
