import { useId, type ReactNode } from 'react';
import { DateField } from '../../components/DateField';
import { TextField } from '../../components/TextField';
import { TimeField } from '../../components/TimeField';
import type { FieldBinding } from '../../components/useForm';
import { localDateAndTime } from '../../lib/dates';
import { useCurrentUser } from '../auth/currentUser';
import styles from './RoundFields.module.css';
import type { RoundValues } from './roundValues';

interface RoundFieldsProps {
  /** Connects a field to the form it is in. */
  field: (name: keyof RoundValues) => FieldBinding;
  /** The budget's currency. A round keeps the one it was created with. */
  currency: string;
  /** More to know about the closing time. */
  children?: ReactNode;
}

/** The fields of a funding round, for adding one as well as for changing it. */
export function RoundFields({ field, currency, children }: RoundFieldsProps) {
  const { organisation } = useCurrentUser();
  const closingNoteId = useId();

  return (
    <>
      <TextField label="Name" autoComplete="off" {...field('name')} />
      <TextField
        label="Budget"
        hint="The awards in this round can never add up to more."
        prefix={currency}
        inputMode="decimal"
        autoComplete="off"
        {...field('budgetMinor')}
      />
      <div className={styles.closing}>
        <DateField
          label="Closing date"
          describedBy={closingNoteId}
          min={localDateAndTime(new Date(), organisation.timezone)?.date}
          {...field('closesOn')}
        />
        <TimeField label="Closing time" describedBy={closingNoteId} {...field('closesTime')} />
        <div className={styles.closingNote} id={closingNoteId}>
          <p>
            By the clock in {organisation.timezone}. Applications received at this time or later are
            late, and can only be reviewed if an Admin accepts them.
          </p>
          {children}
        </div>
      </div>
    </>
  );
}
