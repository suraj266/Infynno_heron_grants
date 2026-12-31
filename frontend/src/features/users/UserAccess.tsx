import type { User } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { describeError } from '../../api/errors';
import { updateUserMutation } from '../../api/users';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { SectionLabel } from '../../components/SectionLabel';
import { useToast } from '../../components/toastContext';
import { formatDate } from '../../lib/dates';
import { useCurrentUser } from '../auth/currentUser';
import styles from './UserAccess.module.css';

interface UserAccessProps {
  user: User;
  /** Called after they were deactivated or reactivated. */
  onChanged: () => void;
}

/** Whether a user can sign in, with the button to change that. */
export function UserAccess({ user, onChanged }: UserAccessProps) {
  const titleId = useId();
  return (
    <section className={styles.access} aria-labelledby={titleId}>
      <SectionLabel as="h3" id={titleId}>
        Access
      </SectionLabel>
      {user.deactivatedAt === null ? (
        <Deactivate user={user} onChanged={onChanged} />
      ) : (
        <Reactivate user={user} deactivatedAt={user.deactivatedAt} onChanged={onChanged} />
      )}
    </section>
  );
}

function Deactivate({ user, onChanged }: UserAccessProps) {
  const currentUser = useCurrentUser();
  const { mutateAsync: updateUser } = useMutation(updateUserMutation);
  const showToast = useToast();
  const [isAsking, setIsAsking] = useState(false);

  async function deactivate() {
    await updateUser({ id: user.id, active: false });
    showToast(`${user.name} is deactivated.`);
    onChanged();
  }

  return (
    <>
      <p>{user.name} can sign in.</p>
      <Button variant="secondary" onClick={() => setIsAsking(true)}>
        Deactivate
      </Button>
      {isAsking && (
        <ConfirmDialog
          title={`Deactivate ${user.name}?`}
          confirmLabel="Deactivate"
          busyLabel="Deactivating"
          onConfirm={deactivate}
          onClose={() => setIsAsking(false)}
        >
          <div className={styles.consequences}>
            {user.id === currentUser.id && (
              <Alert tone="warning">
                This is your own account. Only another Admin will be able to reactivate it.
              </Alert>
            )}
            <p>They are signed out at once and can&apos;t sign in any more.</p>
            <p>
              Reviews they haven&apos;t finished go back to their group. Reviews they have submitted
              still count. An Admin can assign their applications to someone else.
            </p>
            <p>You can reactivate them at any time.</p>
          </div>
        </ConfirmDialog>
      )}
    </>
  );
}

function Reactivate({
  user,
  deactivatedAt,
  onChanged,
}: UserAccessProps & { deactivatedAt: string }) {
  const { timezone } = useCurrentUser();
  const showToast = useToast();
  const { mutate, isPending, error } = useMutation(updateUserMutation);

  function announce() {
    showToast(`${user.name} can sign in again.`);
    onChanged();
  }

  return (
    <>
      <p>
        Deactivated on {formatDate(deactivatedAt, timezone)}. They can&apos;t sign in until you
        reactivate them. Their password stays the same.
      </p>
      {error && <Alert tone="error">{describeError(error)}</Alert>}
      <Button
        variant="secondary"
        isBusy={isPending}
        busyLabel="Reactivating"
        onClick={() => mutate({ id: user.id, active: true }, { onSuccess: announce })}
      >
        Reactivate
      </Button>
    </>
  );
}
