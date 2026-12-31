import { APPLICATION_STATES, WEBHOOK_EVENTS } from '@heron/shared';
import { z } from 'zod';

/**
 * The body of every webhook (docs/05-api-design.md). It is part of the public API, so it can only
 * change in ways that don't break partners.
 */
export const webhookPayloadSchema = z.object({
  /** The same on every retry, and for every address that hears about this event. */
  id: z.uuid(),
  type: z.enum(WEBHOOK_EVENTS),
  occurred_at: z.iso.datetime(),
  data: z.object({
    application_id: z.int().positive(),
    external_reference: z.string().nullable(),
    /** Of the application after this move. A higher one is newer, whatever arrives first. */
    version: z.int().positive(),
    state: z.enum(APPLICATION_STATES),
    previous_state: z.enum(APPLICATION_STATES),
    awarded_amount: z.object({ minor: z.int().positive(), currency: z.string() }).nullable(),
  }),
});
export type WebhookPayload = z.infer<typeof webhookPayloadSchema>;
