import { WEBHOOK_EVENTS, type WebhookEvent } from '@heron/shared';
import { CheckboxesField } from '../../components/CheckboxesField';
import { TextField } from '../../components/TextField';
import type { FieldBinding } from '../../components/useForm';
import { WEBHOOK_EVENT_LABELS } from '../../lib/labels';
import type { WebhookValues } from './webhookValues';

const EVENT_DETAILS: Readonly<Record<WebhookEvent, string>> = {
  'application.status_changed': 'Every move, such as from Eligibility to In review',
  'application.awarded': 'Only when a grant is awarded, with the amount',
  'application.disbursed': 'Only when the payment is recorded',
};

const EVENT_OPTIONS = WEBHOOK_EVENTS.map((event) => ({
  value: event,
  label: WEBHOOK_EVENT_LABELS[event],
  detail: EVENT_DETAILS[event],
}));

interface WebhookFieldsProps {
  field: (name: keyof WebhookValues) => FieldBinding;
}

/** Where a webhook goes, and what it is told. */
export function WebhookFields({ field }: WebhookFieldsProps) {
  return (
    <>
      <TextField
        {...field('url')}
        label="Address"
        hint="A public address of your own system. It has to start with https://"
        type="url"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        placeholder="https://finance.example.org/hooks"
      />
      <CheckboxesField
        {...field('events')}
        label="Events"
        hint="What this address is told about."
        options={EVENT_OPTIONS}
      />
    </>
  );
}
