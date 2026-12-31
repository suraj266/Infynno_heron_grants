import type { ComponentProps } from 'react';
import { Field, type TextControlProps } from './Field';
import styles from './TextAreaField.module.css';

interface TextAreaFieldProps extends TextControlProps, Pick<ComponentProps<'textarea'>, 'rows'> {}

/** Text of one or more lines, such as the reason for a decision. */
export function TextAreaField({
  label,
  isLabelHidden,
  hint,
  error,
  rows = 3,
  onChange,
  ...textarea
}: TextAreaFieldProps) {
  return (
    <Field label={label} isLabelHidden={isLabelHidden} hint={hint} error={error}>
      {(control) => (
        <textarea
          {...textarea}
          {...control}
          className={`${control.className} ${styles.textarea}`}
          rows={rows}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}
