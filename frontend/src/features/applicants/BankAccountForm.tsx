import { saveBankAccountSchema, type Applicant } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { useId } from 'react';
import { saveBankAccountMutation } from '../../api/applicants';
import { Form } from '../../components/Form';
import { SectionLabel } from '../../components/SectionLabel';
import { TextField } from '../../components/TextField';
import { useForm } from '../../components/useForm';
import { formatDate } from '../../lib/dates';
import { useCurrentUser } from '../auth/currentUser';
import styles from './BankAccountForm.module.css';

interface BankAccountFormProps {
  applicant: Applicant;
  onSaved: (applicant: Applicant) => void;
}

/**
 * Enters or replaces the account an applicant is paid into. The saved one can't be shown: the API
 * only says that it exists (docs/decisions/012-bank-accounts.md).
 */
export function BankAccountForm({ applicant, onSaved }: BankAccountFormProps) {
  const { timezone } = useCurrentUser();
  const titleId = useId();
  const { mutateAsync: saveBankAccount } = useMutation(saveBankAccountMutation);
  const form = useForm({
    initialValues: { iban: '' },
    schema: saveBankAccountSchema,
    onSubmit: async (body) => onSaved(await saveBankAccount({ id: applicant.id, ...body })),
    successMessage: 'Bank account saved.',
    clearsOnSuccess: true,
  });
  const { bankAccount } = applicant;

  return (
    <section className={styles.bankAccount} aria-labelledby={titleId}>
      <SectionLabel as="h3" id={titleId}>
        Bank account
      </SectionLabel>
      <div>
        <p className={styles.status}>
          {bankAccount
            ? `Saved on ${formatDate(bankAccount.savedAt, timezone)} by ${bankAccount.savedBy}`
            : 'None yet'}
        </p>
        <p className={styles.explanation}>
          The number is never shown here, to protect applicants from fraud. Only an Admin can see
          it, while paying a grant.
        </p>
      </div>
      <Form
        form={form}
        submitLabel={bankAccount ? 'Replace bank account' : 'Save bank account'}
        busyLabel="Saving"
      >
        <TextField
          label={bankAccount ? 'New IBAN' : 'IBAN'}
          hint={`${bankAccount ? 'It replaces the saved one.' : 'With or without spaces.'} All Admins get an email about the change.`}
          autoComplete="off"
          autoCapitalize="characters"
          // Some browsers send what is typed to an online spelling checker.
          spellCheck={false}
          {...form.field('iban')}
        />
      </Form>
    </section>
  );
}
