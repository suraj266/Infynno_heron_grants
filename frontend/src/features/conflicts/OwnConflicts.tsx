import type { Conflict, NamedRecord } from '@heron/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { conflictsQuery, removeConflictMutation } from '../../api/conflicts';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Loading } from '../../components/Loading';
import { useToast } from '../../components/toastContext';
import { formatDate } from '../../lib/dates';
import { useFocusAfterChange } from '../../lib/useFocusAfterChange';
import { useCurrentUser } from '../auth/currentUser';
import styles from './OwnConflicts.module.css';

/** The conflicts that this person has declared, with a button to remove each. */
export function OwnConflicts() {
  const { data: conflicts } = useQuery(conflictsQuery);
  if (!conflicts) return <Loading />;
  return <ConflictList conflicts={conflicts} />;
}

function ConflictList({ conflicts }: { conflicts: readonly Conflict[] }) {
  const { timezone } = useCurrentUser();
  const { mutateAsync: removeConflict } = useMutation(removeConflictMutation);
  const showToast = useToast();
  const [removing, setRemoving] = useState<NamedRecord>();
  const boxRef = useRef<HTMLDivElement>(null);
  const focusAfterChange = useFocusAfterChange(
    `${conflicts.map(({ applicant }) => applicant.id).join()} ${removing?.id}`,
  );

  async function remove({ id, name }: NamedRecord) {
    await removeConflict(id);
    focusAfterChange(boxRef.current);
    showToast(`Conflict with ${name} removed.`);
  }

  return (
    <div ref={boxRef} tabIndex={-1}>
      {conflicts.length === 0 ? (
        <p className={styles.none}>You haven&apos;t declared any conflicts.</p>
      ) : (
        <ul className={styles.conflicts} aria-label="Your conflicts">
          {conflicts.map(({ applicant, declaredAt }) => (
            <li key={applicant.id} className={styles.conflict}>
              <span className={styles.text}>
                <span className={styles.name}>{applicant.name}</span>
                <span className={styles.date}>Declared on {formatDate(declaredAt, timezone)}</span>
              </span>
              <Button
                variant="secondary"
                size="small"
                aria-label={`Remove conflict with ${applicant.name}`}
                onClick={() => setRemoving(applicant)}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}

      {removing && (
        <ConfirmDialog
          title={`Remove your conflict with ${removing.name}?`}
          confirmLabel="Remove conflict"
          busyLabel="Removing"
          onConfirm={() => remove(removing)}
          onClose={() => setRemoving(undefined)}
        >
          <p>
            You can see and review their applications again. Reviews that stopped counting because
            of the conflict don&apos;t come back, and you can&apos;t review those applications a
            second time.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
