import { idSchema } from '@heron/shared';
import { z } from 'zod';
import type { Clock } from '../../infrastructure/clock.js';
import type { Database } from '../../infrastructure/database.js';
import type { Encryption } from '../../infrastructure/encryption.js';
import type { JobHandler } from '../../jobs/process-job.js';
import { sendWebhook, type WebhookResult } from './send-webhook.js';
import { findDelivery, updateDelivery } from './webhook-deliveries.repository.js';
import { encryptionContext } from './webhooks.repository.js';

/** Enough for some receivers that take the full ten seconds to answer, beside others that don't. */
const CONCURRENCY = 10;

const payloadSchema = z.object({ organisationId: idSchema, deliveryId: idSchema });

interface DeliveryDependencies {
  db: Database;
  encryption: Encryption;
  clock: Clock;
  /** Names that may be private and without HTTPS, for trying webhooks out. */
  allowedHosts: readonly string[];
}

/**
 * Sends the webhooks that wait. The result of every attempt is saved, so that Admins see how it
 * went. The job queue decides when to try again.
 */
export function createWebhookHandler({
  db,
  encryption,
  clock,
  allowedHosts,
}: DeliveryDependencies): JobHandler {
  type Delivery = NonNullable<Awaited<ReturnType<typeof findDelivery>>>;

  async function send(
    organisationId: number,
    { url, eventId, payload, webhookId, encryptedSecret, keyId }: Delivery,
    signal: AbortSignal,
  ): Promise<WebhookResult> {
    let secret: string;
    try {
      const context = encryptionContext(organisationId, webhookId);
      secret = encryption.decrypt({ data: encryptedSecret, keyId }, context);
    } catch {
      const error = "Its secret can't be read any more. Delete this webhook and add it again";
      return { statusCode: null, error };
    }
    const webhook = { url, eventId, body: JSON.stringify(payload), secret };
    return sendWebhook(webhook, { clock, allowedHosts, signal });
  }

  return {
    concurrency: CONCURRENCY,

    async run(job, signal) {
      const key = payloadSchema.parse(job.payload);
      const delivery = await findDelivery(db, key);
      // Already sent, by a worker that crashed before it could say that the job is done.
      if (delivery?.status !== 'pending') return;
      if (!delivery.enabled || delivery.deletedAt !== null) {
        const error = 'Not sent, because the webhook was turned off';
        await updateDelivery(db, key, { status: 'failed', error });
        return;
      }

      const { statusCode, error } = await send(key.organisationId, delivery, signal);
      const attempt = { attempts: job.attempt, statusCode, error };
      if (error !== null) {
        await updateDelivery(db, key, attempt);
        throw new Error(error);
      }
      await updateDelivery(db, key, { ...attempt, status: 'delivered', deliveredAt: clock() });
    },

    async onGivenUp(job) {
      await updateDelivery(db, payloadSchema.parse(job.payload), { status: 'failed' });
    },
  };
}
