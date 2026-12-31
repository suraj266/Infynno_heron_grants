import { useId, type ComponentProps } from 'react';
import { ControlGroup } from './ControlGroup';
import { Field, type TextControlProps } from './Field';

interface TextFieldProps
  extends
    TextControlProps,
    Pick<ComponentProps<typeof Field>, 'describedBy'>,
    Pick<
      ComponentProps<'input'>,
      | 'type'
      | 'autoCapitalize'
      | 'autoComplete'
      | 'autoFocus'
      | 'inputMode'
      | 'min'
      | 'placeholder'
      | 'spellCheck'
    > {
  /** Stands in front of the value, such as "£". It is also read out with the field. */
  prefix?: string;
}

/** A single line of text. */
export function TextField({
  label,
  isLabelHidden,
  hint,
  error,
  describedBy,
  prefix,
  onChange,
  ...input
}: TextFieldProps) {
  const prefixId = useId();
  const description = prefix === undefined ? describedBy : `${prefixId} ${describedBy ?? ''}`;

  return (
    <Field
      label={label}
      isLabelHidden={isLabelHidden}
      hint={hint}
      error={error}
      describedBy={description}
    >
      {(control) => {
        const element = (
          <input {...input} {...control} onChange={(event) => onChange(event.target.value)} />
        );
        if (prefix === undefined) return element;
        return <ControlGroup before={<span id={prefixId}>{prefix}</span>}>{element}</ControlGroup>;
      }}
    </Field>
  );
}
