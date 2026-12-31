import { z } from 'zod';
import { WEBHOOK_EVENTS, type WebhookEvent } from '../enums.js';
import type { NamedRecord } from './common.js';

/** An address that we tell about what happens to applications. */
export interface Webhook {
  id: number;
  url: string;
  events: WebhookEvent[];
  /** Nothing is sent while it is turned off, and nothing is caught up on later. */
  enabled: boolean;
  createdAt: string;
  /** The newest delivery, so that people see whether their system answers. */
  lastDelivery: WebhookDelivery | null;
}

/** How sending one event to one address is going. */
export interface WebhookDelivery {
  event: WebhookEvent;
  status: 'pending' | 'delivered' | 'failed';
  /** How often we have tried. */
  attempts: number;
  /** What the address answered the last time, or null if it didn't answer. */
  statusCode: number | null;
  /** Why the last try failed, in words for a person. */
  error: string | null;
  createdAt: string;
}

/** One line in the log of a webhook: `GET /api/webhooks/{id}/deliveries`, the newest first. */
export interface LoggedDelivery extends WebhookDelivery {
  id: number;
  /** What the event is about, by the title of its project. */
  application: NamedRecord;
  deliveredAt: string | null;
}

const MAX_URL_LENGTH = 2000;

const urlSchema = z
  .string()
  .trim()
  .max(MAX_URL_LENGTH, `Use at most ${MAX_URL_LENGTH} characters`)
  .pipe(
    z.url({
      protocol: /^https?$/,
      error: 'Enter a complete address, such as https://finance.example.org/hooks',
    }),
  );

const eventsSchema = z
  .array(z.enum(WEBHOOK_EVENTS))
  .min(1, 'Choose at least one event')
  // The same event twice would be sent twice.
  .transform((events) => WEBHOOK_EVENTS.filter((event) => events.includes(event)));

/** Body of `POST /api/webhooks`. */
export const createWebhookSchema = z.object({ url: urlSchema, events: eventsSchema });
export type CreateWebhookInput = z.infer<typeof createWebhookSchema>;

/** Body of `PATCH /api/webhooks/{id}`. Only what is sent is changed. */
export const updateWebhookSchema = z.object({
  url: urlSchema.optional(),
  events: eventsSchema.optional(),
  enabled: z.boolean().optional(),
});
export type UpdateWebhookInput = z.infer<typeof updateWebhookSchema>;

/** Answer of `POST /api/webhooks`: the only time that the secret can be seen. */
export interface CreatedWebhook extends Webhook {
  /** Receivers check with it that a request really comes from us. */
  secret: string;
}
