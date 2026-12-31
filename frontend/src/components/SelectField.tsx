import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { Field, type TextControlProps } from './Field';
import styles from './SelectField.module.css';

interface SelectFieldProps extends TextControlProps {
  /** `<option>` or `<optgroup>` elements. */
  children: ReactNode;
}

/** A choice from a list. The browser's own control, so typing the first letters finds an option. */
export function SelectField({
  label,
  isLabelHidden,
  hint,
  error,
  onChange,
  children,
  ...select
}: SelectFieldProps) {
  return (
    <Field label={label} isLabelHidden={isLabelHidden} hint={hint} error={error}>
      {(control) => (
        <div className={styles.frame}>
          <select
            {...select}
            {...control}
            className={`${control.className} ${styles.select}`}
            onChange={(event) => onChange(event.target.value)}
          >
            {children}
          </select>
          <ChevronDown className={styles.arrow} />
        </div>
      )}
    </Field>
  );
}
