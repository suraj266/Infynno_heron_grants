import { Copy, Sparkles } from 'lucide-react';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { PasswordField } from '../../components/PasswordField';
import { useCopy } from '../../components/useCopy';
import type { FieldBinding } from '../../components/useForm';
import styles from './FirstPasswordField.module.css';
import { suggestPassword } from './suggestPassword';

/** The password an Admin chooses for someone else, with help to make a strong one and pass it on. */
export function FirstPasswordField(field: FieldBinding) {
  const { copy, couldNotCopy } = useCopy();

  return (
    <div className={styles.password}>
      <PasswordField
        {...field}
        label="First password"
        hint="At least 10 characters. Give it to them yourself: it isn't emailed, and can't be shown again once you save. They can change it on their Profile page."
        autoComplete="new-password"
      />
      <div className={styles.buttons}>
        <Button
          variant="secondary"
          size="small"
          icon={Sparkles}
          onClick={() => field.onChange(suggestPassword())}
        >
          Suggest a strong password
        </Button>
        <Button
          variant="secondary"
          size="small"
          icon={Copy}
          isDisabled={field.value === ''}
          onClick={() => void copy(field.value, 'Password copied.')}
        >
          Copy password
        </Button>
      </div>
      {couldNotCopy && (
        <Alert tone="error">
          Your browser didn&apos;t allow copying. Show the password, then select and copy it.
        </Alert>
      )}
    </div>
  );
}
