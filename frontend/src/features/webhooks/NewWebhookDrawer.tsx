import { createWebhookSchema, type CreatedWebhook } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { createWebhookMutation } from '../../api/webhooks';
import { Drawer } from '../../components/Drawer';
import { Form } from '../../components/Form';
import { useForm } from '../../components/useForm';
import { WebhookFields } from './WebhookFields';
import { WebhookSecret } from './WebhookSecret';
import { NEW_WEBHOOK_VALUES, toWebhookBody } from './webhookValues';

/** Adds a webhook, and then shows its secret for the only time. */
export function NewWebhookDrawer({ onClose }: { onClose: () => void }) {
  const { mutateAsync: createWebhook } = useMutation(createWebhookMutation);
  const [created, setCreated] = useState<CreatedWebhook>();
  const form = useForm({
    initialValues: NEW_WEBHOOK_VALUES,
    schema: createWebhookSchema,
    toBody: toWebhookBody,
    onSubmit: async (body) => setCreated(await createWebhook(body)),
  });

  if (created) {
    return (
      <Drawer title="Webhook added" onClose={onClose}>
        <WebhookSecret secret={created.secret} onDone={onClose} />
      </Drawer>
    );
  }
  return (
    <Drawer title="New webhook" onClose={onClose}>
      <Form form={form} submitLabel="Add webhook" busyLabel="Adding" onCancel={onClose}>
        <WebhookFields field={form.field} />
      </Form>
    </Drawer>
  );
}
