import { useEffect, useRef } from 'react';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { SecretValue } from '../../components/SecretValue';
import styles from './WebhookSecret.module.css';

interface WebhookSecretProps {
  secret: string;
  onDone: () => void;
}

/** The secret of a new webhook, and how the receiver uses it. It can't be shown a second time. */
export function WebhookSecret({ secret, onDone }: WebhookSecretProps) {
  const contentRef = useRef<HTMLDivElement>(null);

  // The form that was here has gone away, and focus with it.
  useEffect(() => contentRef.current?.focus(), []);

  return (
    <div
      ref={contentRef}
      role="group"
      aria-label="Secret of the webhook"
      tabIndex={-1}
      className={styles.content}
    >
      <Alert tone="warning">
        Copy the secret now and keep it in the receiving system. It can&apos;t be shown again.
      </Alert>
      <SecretValue name="secret" value={secret} />

      <section className={styles.guide}>
        <h3 className={styles.heading}>How to check that a webhook is from us</h3>
        <p>
          Every request has a header like{' '}
          <code className={styles.code}>Heron-Signature: t=1798621200,v1=5f8a...</code>
        </p>
        <ol className={styles.steps}>
          <li>
            Join the number after <code className={styles.code}>t=</code>, a dot and the body
            exactly as it arrived.
          </li>
          <li>Calculate the HMAC-SHA256 of that text with the secret as the key, in hex.</li>
          <li>
            Accept the request only if the result is what stands after{' '}
            <code className={styles.code}>v1=</code>, and the time is less than five minutes ago.
          </li>
        </ol>
        <p>
          The same event can arrive twice. <code className={styles.code}>Heron-Event-Id</code> is
          then the same.
        </p>
      </section>
      <div>
        <Button onClick={onDone}>Done</Button>
      </div>
    </div>
  );
}
