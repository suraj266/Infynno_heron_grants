import { useMutation } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { describeError } from '../../api/errors';
import { signOutMutation } from '../../api/session';
import { Alert } from '../../components/Alert';
import { IconButton } from '../../components/IconButton';
import { PersonLabel } from '../../components/PersonLabel';
import { ROLE_LABELS } from '../../lib/labels';
import styles from './Account.module.css';
import { useCurrentUser } from './currentUser';

/** Who is signed in, and the way out. The sign-in page follows by itself once nobody is. */
export function Account() {
  const user = useCurrentUser();
  const signOut = useMutation(signOutMutation);

  return (
    <div className={styles.account}>
      {/* Only the API can end a session, so a failure must not look like success. */}
      {signOut.isError && (
        <Alert tone="error">You are still signed in. {describeError(signOut.error)}</Alert>
      )}
      <div className={styles.row}>
        <PersonLabel name={user.name} detail={ROLE_LABELS[user.role]} />
        <IconButton
          icon={LogOut}
          label={signOut.isPending ? 'Signing out' : 'Sign out'}
          isBusy={signOut.isPending}
          onClick={() => signOut.mutate()}
        />
      </div>
    </div>
  );
}
