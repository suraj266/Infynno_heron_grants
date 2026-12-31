import { recordPaymentSchema, type ApplicationDetail, type PayeeBankAccount } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { recordPaymentMutation } from '../../api/applications';
import { ApiError } from '../../api/errors';
import { Dialog } from '../../components/Dialog';
import { Form } from '../../components/Form';
import { TextField } from '../../components/TextField';
import { BankAccountRequest } from './BankAccountRequest';
import { PayeeDetails } from './PayeeDetails';
import styles from './PaymentDialog.module.css';
import { useWorkflowForm, type WorkflowDialogProps } from './useWorkflowForm';

/**
 * Shows an Admin where to send an awarded grant, and records that they have paid it.
 *
 * The IBAN is only in the state of this dialog, so it is gone as soon as the dialog closes.
 */
export function PaymentDialog({ application, onClose, onDone }: WorkflowDialogProps) {
  const [account, setAccount] = useState<PayeeBankAccount>();
  return (
    <Dialog title="Record payment" onClose={onClose}>
      {account ? (
        <PaymentForm
          application={application}
          account={account}
          onShown={setAccount}
          onClose={onClose}
          onDone={onDone}
        />
      ) : (
        <BankAccountRequest applicationId={application.id} onShown={setAccount} onCancel={onClose}>
          To pay this grant you need the applicant&apos;s bank account.
        </BankAccountRequest>
      )}
    </Dialog>
  );
}

interface PaymentFormProps extends WorkflowDialogProps {
  /** The account that was shown last. */
  account: PayeeBankAccount;
  /** Called with the new account after looking again. */
  onShown: (account: PayeeBankAccount) => void;
}

function PaymentForm({ application, account, onShown, onClose, onDone }: PaymentFormProps) {
  const { mutateAsync: recordPayment } = useMutation(recordPaymentMutation);
  // Kept here, because the mutation forgets its error when someone tries again. Nobody should pay
  // into the old account any more, so it stays off the screen until they have seen the new one.
  const [isAccountOutdated, setIsAccountOutdated] = useState(false);
  const form = useWorkflowForm({
    application,
    action: 'record_payment',
    toValues: () => ({ reference: '', bankAccountVersion: versionOf(account) }),
    schema: recordPaymentSchema,
    toBody: ({ reference, bankAccountVersion }) => ({
      reference,
      bankAccountVersion: bankAccountVersion === '' ? null : Number(bankAccountVersion),
    }),
    send: (input) =>
      recordPayment(input, {
        onError: (error) => {
          if (isAboutOldAccount(error)) setIsAccountOutdated(true);
        },
      }),
    describeResult: describePayment,
    onDone,
  });

  function showNewAccount(newAccount: PayeeBankAccount) {
    onShown(newAccount);
    setIsAccountOutdated(false);
    // The reference stays as it was typed. A change also takes the refusal off the form.
    form.field('bankAccountVersion').onChange(versionOf(newAccount));
  }

  return (
    <div className={styles.payment}>
      {isAccountOutdated ? (
        <BankAccountRequest applicationId={application.id} onShown={showNewAccount}>
          Someone has changed the bank account since you looked at it.
        </BankAccountRequest>
      ) : (
        <PayeeDetails application={application} account={account} />
      )}
      <Form form={form} submitLabel="Record payment" busyLabel="Recording" onCancel={onClose}>
        <TextField
          {...form.field('reference')}
          label="Payment reference"
          hint="From your bank or finance system, so that the payment can be found again."
          autoComplete="off"
        />
      </Form>
    </div>
  );
}

/** Whether a payment was refused because the bank account isn't the one that was shown any more. */
function isAboutOldAccount(error: Error): boolean {
  return error instanceof ApiError && error.code === 'bank_account_changed';
}

/** The version that was shown, as the text of a form value. Empty if there is no account. */
function versionOf({ bankAccount }: PayeeBankAccount): string {
  return bankAccount ? String(bankAccount.version) : '';
}

function describePayment({ payment }: ApplicationDetail): string {
  return `Payment ${payment?.reference} recorded.`;
}
