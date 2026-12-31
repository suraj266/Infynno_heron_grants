import type { Webhook } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { Pencil, Trash2 } from 'lucide-react';
import { describeError } from '../../api/errors';
import { updateWebhookMutation } from '../../api/webhooks';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Chip } from '../../components/Chip';
import { IconButton } from '../../components/IconButton';
import { WEBHOOK_EVENT_LABELS } from '../../lib/labels';
import { Switch } from '../rules/Switch';
import { DeliveryStatus } from './DeliveryStatus';
import styles from './WebhookCard.module.css';

interface WebhookCardProps {
  webhook: Webhook;
  onEdit: () => void;
  onDelete: () => void;
  /** Opens everything that was sent to it. */
  onShowDeliveries: () => void;
}

/** One webhook: where it goes, what it is told, and whether the last delivery arrived. */
export function WebhookCard({ webhook, onEdit, onDelete, onShowDeliveries }: WebhookCardProps) {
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
          <div className={styles.delivery} role="group" aria-label="Last delivery">
            <DeliveryStatus delivery={lastDelivery} />
            <Button
              variant="secondary"
              size="small"
              aria-haspopup="dialog"
              onClick={onShowDeliveries}
            >
              All deliveries <span className="visually-hidden">to {url}</span>
            </Button>
          </div>
        ) : (
          <p className={styles.note}>Nothing has been sent yet.</p>
        )}
        {switching.isError && <Alert tone="error">{describeError(switching.error)}</Alert>}
      </div>
    </Card>
  );
}
