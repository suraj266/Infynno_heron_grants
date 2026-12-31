import type { PayeeBankAccount } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { Eye } from 'lucide-react';
import type { ReactNode } from 'react';
import { viewBankAccountMutation } from '../../api/applications';
import { describeError } from '../../api/errors';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import styles from './BankAccountRequest.module.css';

interface BankAccountRequestProps {
  applicationId: number;
  onShown: (account: PayeeBankAccount) => void;
  /** Adds a Cancel button, where this is all that the dialog shows. */
  onCancel?: () => void;
  /** Why the account is needed. */
  children: ReactNode;
}

/**
 * The only way to see an IBAN. It says beforehand that looking is recorded
 * (docs/decisions/012-bank-accounts.md).
 */
export function BankAccountRequest({
  applicationId,
  onShown,
  onCancel,
  children,
}: BankAccountRequestProps) {
  const { mutate, isPending, error } = useMutation(viewBankAccountMutation);

  return (
    <div className={styles.request}>
      <p>{children} Each time someone looks at it, the history records who and when.</p>
      {error && <Alert tone="error">{describeError(error)}</Alert>}
      <div className={styles.buttons}>
        <Button
          // Beside a form, the form's own button is the main one.
          variant={onCancel ? 'primary' : 'secondary'}
          icon={Eye}
          isBusy={isPending}
          busyLabel="Loading"
          onClick={() => mutate(applicationId, { onSuccess: (account) => onShown(account) })}
        >
          Show bank account
        </Button>
        {onCancel && (
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}
