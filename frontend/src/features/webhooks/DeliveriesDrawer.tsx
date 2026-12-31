import type { LoggedDelivery, Webhook } from '@heron/shared';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { RotateCw, Send } from 'lucide-react';
import { Link } from 'react-router';
import { describeError } from '../../api/errors';
import { deliveriesQuery, resendDeliveryMutation } from '../../api/webhooks';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Drawer } from '../../components/Drawer';
import { EmptyState } from '../../components/EmptyState';
import { Loading } from '../../components/Loading';
import { LoadingFailed } from '../../components/LoadingFailed';
import { useToast } from '../../components/toastContext';
import { formatDateTime } from '../../lib/dates';
import { applicationPath } from '../applications/listAddress';
import { useCurrentUser } from '../auth/currentUser';
import styles from './DeliveriesDrawer.module.css';
import { DeliveryStatus } from './DeliveryStatus';

interface DeliveriesDrawerProps {
  webhook: Webhook;
  onClose: () => void;
}

/** Everything that was sent to a webhook, the newest first, with a way to send it again. */
export function DeliveriesDrawer({ webhook, onClose }: DeliveriesDrawerProps) {
  const log = useInfiniteQuery({
    ...deliveriesQuery(webhook.id),
    // Shown in the drawer, so that the page behind it stays usable.
    throwOnError: false,
  });
  const deliveries = log.data?.pages.flatMap(({ items }) => items);
  const hasSeveralPages = log.hasNextPage || (log.data?.pages.length ?? 0) > 1;

  return (
    <Drawer title="Deliveries" onClose={onClose}>
      <p className={styles.explanation}>
        {webhook.url}
        {!webhook.enabled && ' is turned off. Turn it on to send something again.'}
      </p>
      {log.isPending && <Loading />}
      {log.isLoadingError && <LoadingFailed error={log.error} onRetry={() => void log.refetch()} />}
      {deliveries?.length === 0 && (
        <EmptyState icon={Send}>Nothing has been sent to this address yet.</EmptyState>
      )}
      {deliveries !== undefined && deliveries.length > 0 && (
        <ul className={styles.deliveries} aria-label={`Sent to ${webhook.url}`}>
          {deliveries.map((delivery) => (
            <li key={delivery.id} className={styles.delivery}>
              <Delivery delivery={delivery} webhook={webhook} />
            </li>
          ))}
        </ul>
      )}
      {log.isFetchNextPageError && <Alert tone="error">{describeError(log.error)}</Alert>}
      {hasSeveralPages && (
        <div className={styles.more}>
          <Button
            variant="secondary"
            // Not taken away after the last page, because it would take keyboard focus with it.
            isDisabled={!log.hasNextPage}
            isBusy={log.isFetchingNextPage}
            busyLabel="Loading"
            onClick={() => void log.fetchNextPage()}
          >
            Load more
          </Button>
        </div>
      )}
    </Drawer>
  );
}

function Delivery({ delivery, webhook }: { delivery: LoggedDelivery; webhook: Webhook }) {
  const { timezone } = useCurrentUser();
  const resending = useMutation(resendDeliveryMutation);
  const showToast = useToast();
  const { id, application, status, attempts, statusCode, deliveredAt } = delivery;

  function resend() {
    resending.mutate(
      { webhookId: webhook.id, deliveryId: id },
      { onSuccess: () => showToast('It will be sent again in a moment.') },
    );
  }

  return (
    <>
      <Link to={applicationPath(application.id)} className={styles.application}>
        {application.name}
      </Link>
      <div role="status">
        <DeliveryStatus delivery={delivery} />
      </div>
      <p className={styles.detail}>
        {[
          attempts > 0 && `${attempts} ${attempts === 1 ? 'attempt' : 'attempts'}`,
          statusCode !== null && `answered ${statusCode}`,
          deliveredAt !== null && `arrived ${formatDateTime(deliveredAt, timezone)}`,
        ]
          .filter(Boolean)
          .join(', ')}
      </p>
      {status !== 'pending' && (
        <div>
          <Button
            variant="secondary"
            size="small"
            icon={RotateCw}
            isDisabled={!webhook.enabled}
            isBusy={resending.isPending}
            busyLabel="Sending"
            onClick={resend}
          >
            Send again <span className="visually-hidden">about {application.name}</span>
          </Button>
        </div>
      )}
      {resending.isError && <Alert tone="error">{describeError(resending.error)}</Alert>}
    </>
  );
}
