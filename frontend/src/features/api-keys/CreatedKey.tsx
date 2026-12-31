import type { CreatedApiKey } from '@heron/shared';
import { useEffect, useRef } from 'react';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { SecretValue } from '../../components/SecretValue';
import styles from './CreatedKey.module.css';

interface CreatedKeyProps {
  created: CreatedApiKey;
  onDone: () => void;
}

/** A new key, for the only time that it can be seen, and where to read how it is used. */
export function CreatedKey({ created, onDone }: CreatedKeyProps) {
  const contentRef = useRef<HTMLDivElement>(null);

  // The form that was here has gone away, and focus with it.
  useEffect(() => contentRef.current?.focus(), []);

  return (
    <div
      ref={contentRef}
      role="group"
      aria-label="Your new key"
      tabIndex={-1}
      className={styles.content}
    >
      <Alert tone="warning">
        Copy the key now and pass it on safely, such as with a password manager. It can&apos;t be
        shown again.
      </Alert>
      <SecretValue name="key" value={created.key} />
      <p className={styles.help}>
        Whoever has the key can use it, so don&apos;t send it by email. If it gets into the wrong
        hands, revoke it. The partner finds everything about the API in the{' '}
        <a href="/api/docs" target="_blank" rel="noreferrer">
          API documentation
        </a>
        .
      </p>
      <div>
        <Button onClick={onDone}>Done</Button>
      </div>
    </div>
  );
}
