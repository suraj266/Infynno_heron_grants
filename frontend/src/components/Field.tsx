import { useId, type ReactNode } from 'react';
import styles from './Field.module.css';

/** What every kind of field accepts, whatever its control looks like. */
export interface FieldProps {
  label: string;
  /** Leaves the label to screen readers, for a search or filter that explains itself. */
  isLabelHidden?: boolean;
  /** Help that stays visible, such as the rules for a password. */
  hint?: ReactNode;
  /** What is wrong with the value, and how to fix it. */
  error?: string;
}

/** The props of a control whose value is text. `useForm` provides all but the label and hint. */
export interface TextControlProps extends FieldProps {
  name: string;
  value: string;
  onChange: (value: string) => void;
}

/** Connects a control to its label, hint and error. Spread these on the `<input>` or `<select>`. */
export interface ControlAttributes {
  id: string;
  className: string | undefined;
  'aria-invalid': true | undefined;
  'aria-describedby': string | undefined;
}

interface FieldLayoutProps extends FieldProps {
  /** The id of a message elsewhere on the page that is read out with this field. */
  describedBy?: string;
  children: (control: ControlAttributes) => ReactNode;
}

/** A label, a control, and its hint and error, connected for screen readers. */
export function Field({
  label,
  isLabelHidden = false,
  hint,
  error,
  describedBy,
  children,
}: FieldLayoutProps) {
  const id = useId();
  const hintId = hint === undefined ? undefined : `${id}-hint`;
  const errorId = error === undefined ? undefined : `${id}-error`;

  return (
    <div className={styles.field}>
      <label className={isLabelHidden ? 'visually-hidden' : styles.label} htmlFor={id}>
        {label}
      </label>
      {hintId && (
        <p className={styles.hint} id={hintId}>
          {hint}
        </p>
      )}
      {errorId && (
        <p className={styles.error} id={errorId}>
          {error}
        </p>
      )}
      {children({
        id,
        className: styles.control,
        'aria-invalid': errorId ? true : undefined,
        'aria-describedby': [errorId, hintId, describedBy].filter(Boolean).join(' ') || undefined,
      })}
    </div>
  );
}
