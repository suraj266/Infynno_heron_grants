import type { WebhookDelivery } from '@heron/shared';
import { CircleAlert, CircleCheck, Clock, type LucideIcon } from 'lucide-react';
import { Chip } from '../../components/Chip';
import type { Tone } from '../../components/tones';
import { formatDateTime } from '../../lib/dates';
import { WEBHOOK_EVENT_LABELS } from '../../lib/labels';
import { useCurrentUser } from '../auth/currentUser';
import styles from './DeliveryStatus.module.css';

const STATUS_LOOKS: Readonly<
  Record<WebhookDelivery['status'], { label: string; tone: Tone; icon: LucideIcon }>
> = {
  pending: { label: 'Waiting', tone: 'amber', icon: Clock },
  delivered: { label: 'Delivered', tone: 'green', icon: CircleCheck },
  failed: { label: 'Failed', tone: 'red', icon: CircleAlert },
};

/** Whether an event has arrived, what it was, and why not if it didn't. */
export function DeliveryStatus({ delivery }: { delivery: WebhookDelivery }) {
  const { timezone } = useCurrentUser();
  const { event, status, attempts, error, createdAt } = delivery;
  const { label, tone, icon } = STATUS_LOOKS[status];
  // Without a reason, our own worker stopped during every attempt.
  const problem = error ?? (status === 'failed' ? "We couldn't finish sending it" : null);
  return (
    <div className={styles.status}>
      <Chip tone={tone} icon={icon}>
        {label}
      </Chip>
      <span className={styles.note}>
        {WEBHOOK_EVENT_LABELS[event]}, {formatDateTime(createdAt, timezone)}
      </span>
      {problem !== null && (
        <p className={styles.problem}>
          {problem}.{status === 'pending' && ` ${describeAttempts(attempts)}`}
        </p>
      )}
    </div>
  );
}

function describeAttempts(attempts: number): string {
  return `Tried ${attempts === 1 ? 'once' : `${attempts} times`} so far. We try again for about a day.`;
}
