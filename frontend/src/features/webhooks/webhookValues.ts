import type { Webhook } from '@heron/shared';
import { joinList, splitList } from '../../lib/valueList';

/** What the fields of a webhook hold. The events are one text, see `CheckboxesField`. */
export type WebhookValues = Record<'url' | 'events', string>;

/** What the fields hold for a new webhook. */
export const NEW_WEBHOOK_VALUES: WebhookValues = { url: '', events: '' };

/** What the fields hold for an existing one. */
export function toWebhookValues({ url, events }: Webhook): WebhookValues {
  return { url, events: joinList(events) };
}

/** Builds the request body from the fields. */
export function toWebhookBody({ url, events }: WebhookValues) {
  return { url, events: splitList(events) };
}
