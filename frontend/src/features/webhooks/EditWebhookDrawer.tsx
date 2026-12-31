import { updateWebhookSchema, type Webhook } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { updateWebhookMutation } from '../../api/webhooks';
import { Drawer } from '../../components/Drawer';
import { Form } from '../../components/Form';
import { useToast } from '../../components/toastContext';
import { useForm } from '../../components/useForm';
import { WebhookFields } from './WebhookFields';
import { toWebhookBody, toWebhookValues } from './webhookValues';

interface EditWebhookDrawerProps {
  webhook: Webhook;
  onClose: () => void;
}

/** Changes where a webhook goes and what it is told. Its secret stays the same. */
export function EditWebhookDrawer({ webhook, onClose }: EditWebhookDrawerProps) {
  const { mutateAsync: updateWebhook } = useMutation(updateWebhookMutation);
  const showToast = useToast();
  const form = useForm({
    initialValues: toWebhookValues(webhook),
    schema: updateWebhookSchema,
    toBody: toWebhookBody,
    onSubmit: async (body) => {
      await updateWebhook({ id: webhook.id, ...body });
      showToast('Webhook saved.');
      onClose();
    },
  });

  return (
    <Drawer title="Edit webhook" onClose={onClose}>
      <Form form={form} submitLabel="Save webhook" busyLabel="Saving" onCancel={onClose}>
        <WebhookFields field={form.field} />
      </Form>
    </Drawer>
  );
}
