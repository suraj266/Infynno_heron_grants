import type { Webhook, WebhookDelivery } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { CircleAlert, CircleCheck, Clock, Pencil, Trash2, type LucideIcon } from 'lucide-react';
import { describeError } from '../../api/errors';
import { updateWebhookMutation } from '../../api/webhooks';
import { Alert } from '../../components/Alert';
import { Card } from '../../components/Card';
import { Chip } from '../../components/Chip';
import { IconButton } from '../../components/IconButton';
import type { Tone } from '../../components/tones';
import { formatDateTime } from '../../lib/dates';
import { WEBHOOK_EVENT_LABELS } from '../../lib/labels';
import { useCurrentUser } from '../auth/currentUser';
import { Switch } from '../rules/Switch';
import styles from './WebhookCard.module.css';

interface WebhookCardProps {
  webhook: Webhook;
  onEdit: () => void;
  onDelete: () => void;
}

/** One webhook: where it goes, what it is told, and whether the last delivery arrived. */
export function WebhookCard({ webhook, onEdit, onDelete }: WebhookCardProps) {
  const switching = useMutation(updateWebhookMutation);
  const { id, url, events, lastDelivery } = webhook;
  // The switch follows at once, and goes back if the API refuses.
  const isOn = (switching.isPending ? switching.variables.enabled : undefined) ?? webhook.enabled;

  function turn(enabled: boolean) {
    if (!switching.isPending) switching.mutate({ id, enabled });
  }

  return (
    <Card
      title={url}
      actions={
        <div className={styles.actions}>
          <Switch label={`Send to ${url}`} isOn={isOn} onChange={turn} />
          <IconButton
            icon={Pencil}
            label={`Edit ${url}`}
            onClick={() => {
              switching.reset();
              onEdit();
            }}
          />
          <IconButton icon={Trash2} label={`Delete ${url}`} onClick={onDelete} />
        </div>
      }
    >
      <div className={styles.content}>
        <ul className={styles.events} aria-label="Events">
          {events.map((event) => (
            <li key={event}>
              <Chip tone="blue">{WEBHOOK_EVENT_LABELS[event]}</Chip>
            </li>
          ))}
        </ul>
        {lastDelivery ? (
          <LastDelivery delivery={lastDelivery} />
        ) : (
          <p className={styles.note}>Nothing has been sent yet.</p>
        )}
        {switching.isError && <Alert tone="error">{describeError(switching.error)}</Alert>}
      </div>
    </Card>
  );
}

const STATUS_LOOKS: Readonly<
  Record<WebhookDelivery['status'], { label: string; tone: Tone; icon: LucideIcon }>
> = {
  pending: { label: 'Waiting', tone: 'amber', icon: Clock },
  delivered: { label: 'Delivered', tone: 'green', icon: CircleCheck },
  failed: { label: 'Failed', tone: 'red', icon: CircleAlert },
};

function LastDelivery({ delivery }: { delivery: WebhookDelivery }) {
  const { timezone } = useCurrentUser();
  const { event, status, attempts, error, createdAt } = delivery;
  const { label, tone, icon } = STATUS_LOOKS[status];
  // Without a reason, our own worker stopped during every attempt.
  const problem = error ?? (status === 'failed' ? "We couldn't finish sending it" : null);
  return (
    <div className={styles.delivery} role="group" aria-label="Last delivery">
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
