import { randomUUID } from 'node:crypto';
import type { ApplicationState, WebhookEvent } from '@heron/shared';
import type { Transaction } from '../../infrastructure/database.js';
import { enqueueJob } from '../../jobs/jobs.repository.js';
import {
  describeApplication,
  insertDelivery,
  listSubscriptions,
} from './webhook-deliveries.repository.js';
import type { WebhookPayload } from './webhook-payload.js';

/** The moves that have an event of their own, besides the one that every move has. */
const EVENT_OF_STATE: Partial<Record<ApplicationState, WebhookEvent>> = {
  awarded: 'application.awarded',
  disbursed: 'application.disbursed',
};

/** A move that has just been made in this transaction. */
interface Move {
  applicationId: number;
  from: ApplicationState;
  to: ApplicationState;
  at: Date;
}

/**
 * Queues a webhook about a move for everyone who asked for it, in the transaction of the move
 * itself. What it says is fixed here, so a retry hours later still tells how it was at this moment.
 */
export async function queueWebhooks(
  tx: Transaction,
  organisationId: number,
  { applicationId, from, to, at }: Move,
): Promise<void> {
  const ownEvent = EVENT_OF_STATE[to];
  const events: WebhookEvent[] = ['application.status_changed', ...(ownEvent ? [ownEvent] : [])];
  const subscriptions = await listSubscriptions(tx, organisationId, events);
  if (subscriptions.length === 0) return;

  const data: WebhookPayload['data'] = {
    ...(await describeApplication(tx, organisationId, applicationId)),
    state: to,
    previous_state: from,
  };
  for (const [event, subscribers] of Map.groupBy(subscriptions, ({ event }) => event)) {
    const payload = { id: randomUUID(), type: event, occurred_at: at.toISOString(), data };
    for (const { webhookId } of subscribers) {
      const deliveryId = await insertDelivery(tx, organisationId, { webhookId, payload });
      await enqueueJob(tx, { queue: 'webhook', payload: { organisationId, deliveryId } });
    }
  }
}
