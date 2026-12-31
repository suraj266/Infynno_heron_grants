import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { ControlGroup } from './ControlGroup';
import { Field, type TextControlProps } from './Field';
import { IconButton } from './IconButton';
import styles from './PasswordField.module.css';

interface PasswordFieldProps extends TextControlProps {
  /** Tells password managers whether to fill in a saved password or suggest a new one. */
  autoComplete: 'current-password' | 'new-password';
}

/** A password, with a button to check what was typed. */
export function PasswordField({ label, hint, error, onChange, ...input }: PasswordFieldProps) {
  const [isVisible, setIsVisible] = useState(false);

  return (
    <Field label={label} hint={hint} error={error}>
      {(control) => (
        <ControlGroup
          after={
            <IconButton
              icon={isVisible ? EyeOff : Eye}
              // A form can have several of these buttons, so each says which password it is for.
              label={`${isVisible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
              onClick={() => setIsVisible(!isVisible)}
            />
          }
        >
          <input
            {...input}
            {...control}
            className={`${control.className} ${styles.input}`}
            type={isVisible ? 'text' : 'password'}
            // Shown as text, a password would otherwise be spell-checked, in some browsers online.
            spellCheck={false}
            autoCapitalize="none"
            onChange={(event) => onChange(event.target.value)}
          />
        </ControlGroup>
      )}
    </Field>
  );
}
