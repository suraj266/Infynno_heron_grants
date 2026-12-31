import { formatMoney, type ApplicationDetail, type PayeeBankAccount } from '@heron/shared';
import { Copy } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Alert } from '../../components/Alert';
import { DescriptionList, type Description } from '../../components/DescriptionList';
import { IconButton } from '../../components/IconButton';
import { useCopy } from '../../components/useCopy';
import { formatDateTime } from '../../lib/dates';
import { useCurrentUser } from '../auth/currentUser';
import styles from './PayeeDetails.module.css';

interface PayeeDetailsProps {
  application: ApplicationDetail;
  account: PayeeBankAccount;
}

/** What someone needs to pay a grant: to whom, how much, and into which account. */
export function PayeeDetails({ application, account }: PayeeDetailsProps) {
  const { payee, bankAccount } = account;
  const { timezone } = useCurrentUser();
  const { copy, couldNotCopy } = useCopy();
  const detailsRef = useRef<HTMLDivElement>(null);

  // The button that asked for this has gone away, and focus with it.
  useEffect(() => detailsRef.current?.focus(), []);

  const facts: Description[] = [{ label: 'Pay to', value: payee.name }];
  if (application.decision?.awardedMinor) {
    facts.push({
      label: 'Amount',
      value: formatMoney(application.decision.awardedMinor, application.round.currency),
    });
  }
  if (bankAccount) {
    facts.push(
      {
        label: 'IBAN',
        value: (
          <span className={styles.account}>
            <span className={styles.iban}>{inGroupsOfFour(bankAccount.iban)}</span>
            <IconButton
              icon={Copy}
              label="Copy IBAN"
              onClick={() => void copy(bankAccount.iban, 'IBAN copied.')}
            />
          </span>
        ),
      },
      {
        label: 'Entered',
        value: `${formatDateTime(bankAccount.savedAt, timezone)} by ${bankAccount.savedBy}`,
      },
    );
  }

  return (
    <div
      ref={detailsRef}
      role="group"
      aria-label="Payment details"
      tabIndex={-1}
      className={styles.details}
    >
      <DescriptionList items={facts} />
      {!bankAccount && (
        <Alert tone="warning">
          Nobody has entered a bank account for {payee.name}. Only record a payment if it was made
          with details from somewhere else, such as your finance system.
        </Alert>
      )}
      {couldNotCopy && (
        <Alert tone="error">
          Your browser didn&apos;t allow copying. Select the IBAN and copy it yourself.
        </Alert>
      )}
    </div>
  );
}

/** As it is printed on bank statements, which is easier to compare. */
function inGroupsOfFour(iban: string): string {
  return iban.replaceAll(/.{4}(?=.)/g, '$& ');
}
