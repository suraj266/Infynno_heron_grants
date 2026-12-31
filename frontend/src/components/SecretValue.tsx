import { Copy } from 'lucide-react';
import { Alert } from './Alert';
import { Button } from './Button';
import styles from './SecretValue.module.css';
import { useCopy } from './useCopy';

interface SecretValueProps {
  /** What it is, in the middle of a sentence, such as "key". */
  name: string;
  value: string;
}

/** A secret that is shown only once, with everything needed to take it along. */
export function SecretValue({ name, value }: SecretValueProps) {
  const { copy, couldNotCopy } = useCopy();
  return (
    <>
      <div className={styles.secret}>
        <code className={styles.value}>{value}</code>
        <Button
          variant="secondary"
          size="small"
          icon={Copy}
          onClick={() => void copy(value, `The ${name} is copied.`)}
        >
          Copy {name}
        </Button>
      </div>
      {couldNotCopy && (
        <Alert tone="error">
          Your browser didn&apos;t allow copying. Select the {name} and copy it yourself.
        </Alert>
      )}
    </>
  );
}
