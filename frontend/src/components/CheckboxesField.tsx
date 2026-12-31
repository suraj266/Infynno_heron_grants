import { useId } from 'react';
import { joinList, splitList } from '../lib/valueList';
import styles from './CheckboxesField.module.css';
import type { FieldBinding } from './useForm';

/** One thing to choose. */
export interface CheckboxOption {
  value: string;
  label: string;
  /** What to know before choosing it. */
  detail?: string;
}

interface CheckboxesFieldProps extends FieldBinding {
  label: string;
  /** Leaves the label to screen readers. */
  isLabelHidden?: boolean;
  hint?: string;
  options: readonly CheckboxOption[];
}

/** Several choices from a short list, with all of them in view. The form holds them as one text. */
export function CheckboxesField({
  label,
  isLabelHidden = false,
  hint,
  options,
  name,
  value,
  error,
  onChange,
}: CheckboxesFieldProps) {
  const id = useId();
  const messageId = `${id}-message`;
  const chosen = splitList(value);

  /** Keeps the order of the options, so that a choice that is taken back leaves no change. */
  function toggle(toggled: string) {
    const next = options
      .map((option) => option.value)
      .filter((option) => chosen.includes(option) !== (option === toggled));
    onChange(joinList(next));
  }

  return (
    <fieldset className={styles.field} aria-describedby={messageId}>
      <legend className={isLabelHidden ? 'visually-hidden' : styles.legend}>{label}</legend>
      <div id={messageId}>
        {hint !== undefined && <p className={styles.hint}>{hint}</p>}
        {error !== undefined && <p className={styles.error}>{error}</p>}
      </div>
      <div className={styles.options}>
        {options.map((option) => (
          <label key={option.value} className={styles.option}>
            <input
              type="checkbox"
              className={styles.checkbox}
              name={name}
              value={option.value}
              checked={chosen.includes(option.value)}
              // On each of them, because a form moves focus to the first control that is wrong.
              aria-invalid={error === undefined ? undefined : true}
              onChange={() => toggle(option.value)}
            />
            <span className={styles.text}>
              {option.label}{' '}
              {option.detail !== undefined && (
                <span className={styles.detail}>{option.detail}</span>
              )}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
