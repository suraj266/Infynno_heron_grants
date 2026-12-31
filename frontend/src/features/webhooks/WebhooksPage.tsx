import type { Webhook } from '@heron/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus, Webhook as WebhookIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { deleteWebhookMutation, webhooksQuery } from '../../api/webhooks';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmptyState } from '../../components/EmptyState';
import { Loading } from '../../components/Loading';
import { PageHeader } from '../../components/PageHeader';
import { useToast } from '../../components/toastContext';
import { useFocusAfterChange } from '../../lib/useFocusAfterChange';
import { EditWebhookDrawer } from './EditWebhookDrawer';
import { NewWebhookDrawer } from './NewWebhookDrawer';
import { DeliveriesDrawer } from './DeliveriesDrawer';
import { WebhookCard } from './WebhookCard';
import styles from './WebhooksPage.module.css';

/** The systems that are told when something happens to an application. For Admins. */
export function WebhooksPage() {
  const { data: webhooks } = useQuery(webhooksQuery);
  const { mutateAsync: deleteWebhook } = useMutation(deleteWebhookMutation);
  const showToast = useToast();
  const [opened, setOpened] = useState<Webhook | 'new'>();
  const [deleting, setDeleting] = useState<Webhook>();
  const [inspected, setInspected] = useState<Webhook>();
  const listRef = useRef<HTMLDivElement>(null);
  const focusAfterChange = useFocusAfterChange(`${webhooks?.length} ${deleting?.id}`);
  const close = () => setOpened(undefined);

  async function confirmDelete({ id }: Webhook) {
    await deleteWebhook(id);
    focusAfterChange(listRef.current);
    showToast('Webhook deleted.');
  }

  return (
    <>
      <PageHeader
        title="Webhooks"
        description="Your own systems hear at once when something happens to an application. Whatever doesn't arrive is sent again for about a day."
        actions={
          <Button icon={Plus} onClick={() => setOpened('new')}>
            New webhook
          </Button>
        }
      />
      <div ref={listRef} role="group" aria-label="All webhooks" tabIndex={-1}>
        {webhooks === undefined && <Loading />}
        {webhooks?.length === 0 && (
          <EmptyState icon={WebhookIcon}>
            No webhooks yet. Add the address of a system that should hear about applications.
          </EmptyState>
        )}
        {webhooks !== undefined && webhooks.length > 0 && (
          <ul className={styles.webhooks}>
            {webhooks.map((webhook) => (
              <li key={webhook.id}>
                <WebhookCard
                  webhook={webhook}
                  onEdit={() => setOpened(webhook)}
                  onDelete={() => setDeleting(webhook)}
                  onShowDeliveries={() => setInspected(webhook)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>

      {opened === 'new' && <NewWebhookDrawer onClose={close} />}
      {opened !== undefined && opened !== 'new' && (
        <EditWebhookDrawer webhook={opened} onClose={close} />
      )}
      {inspected && (
        <DeliveriesDrawer webhook={inspected} onClose={() => setInspected(undefined)} />
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete this webhook?"
          confirmLabel="Delete webhook"
          busyLabel="Deleting"
          onConfirm={() => confirmDelete(deleting)}
          onClose={() => setDeleting(undefined)}
        >
          <p className={styles.question}>
            {deleting.url} hears nothing from now on, also not about what is still waiting to be
            sent. A deleted webhook can&apos;t be brought back.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
