import type { WebhookDelivery, WebhookEvent } from '@heron/shared';
import { insertedId, type Database, type Transaction } from '../../infrastructure/database.js';
import type { WebhookPayload } from './webhook-payload.js';

/** Which delivery a job is about. */
export interface DeliveryKey {
  organisationId: number;
  deliveryId: number;
}

/** Who wants to hear about these events: one entry for each event of each webhook that is on. */
export function listSubscriptions(
  db: Database,
  organisationId: number,
  events: readonly WebhookEvent[],
): Promise<{ webhookId: number; event: WebhookEvent }[]> {
  return db
    .selectFrom('webhook_endpoints as endpoint')
    .innerJoin('webhook_endpoint_events as chosen', (join) =>
      join
        .onRef('chosen.org_id', '=', 'endpoint.org_id')
        .onRef('chosen.endpoint_id', '=', 'endpoint.id'),
    )
    .select(['endpoint.id as webhookId', 'chosen.event_type as event'])
    .where('endpoint.org_id', '=', organisationId)
    .where('endpoint.enabled', '=', true)
    .where('endpoint.deleted_at', 'is', null)
    .where('chosen.event_type', 'in', events)
    .orderBy('endpoint.id')
    .orderBy('chosen.event_type')
    .execute();
}

/** What a webhook says about an application, besides the move that it is about. */
export async function describeApplication(
  db: Database,
  organisationId: number,
  applicationId: number,
): Promise<Omit<WebhookPayload['data'], 'state' | 'previous_state'>> {
  const { external_reference, version, awarded_minor, currency } = await db
    .selectFrom('applications')
    .innerJoin('funding_rounds as round', (join) =>
      join
        .onRef('round.org_id', '=', 'applications.org_id')
        .onRef('round.id', '=', 'applications.round_id'),
    )
    .select([
      'applications.external_reference',
      'applications.version',
      'applications.awarded_minor',
      'round.currency',
    ])
    .where('applications.org_id', '=', organisationId)
    .where('applications.id', '=', applicationId)
    .executeTakeFirstOrThrow();
  return {
    application_id: applicationId,
    external_reference,
    version,
    awarded_amount: awarded_minor === null ? null : { minor: awarded_minor, currency },
  };
}

/** Adds a delivery that waits to be sent, and returns its id. */
export async function insertDelivery(
  tx: Transaction,
  organisationId: number,
  { webhookId, payload }: { webhookId: number; payload: WebhookPayload },
): Promise<number> {
  const result = await tx
    .insertInto('webhook_deliveries')
    .values({
      org_id: organisationId,
      endpoint_id: webhookId,
      application_id: payload.data.application_id,
      event_id: payload.id,
      event_type: payload.type,
      payload: JSON.stringify(payload),
    })
    .executeTakeFirstOrThrow();
  return insertedId(result);
}

/** A delivery with what is needed to send it. The secret is still encrypted. */
export async function findDelivery(db: Database, { organisationId, deliveryId }: DeliveryKey) {
  return db
    .selectFrom('webhook_deliveries as delivery')
    .innerJoin('webhook_endpoints as endpoint', (join) =>
      join
        .onRef('endpoint.org_id', '=', 'delivery.org_id')
        .onRef('endpoint.id', '=', 'delivery.endpoint_id'),
    )
    .select([
      'delivery.event_id as eventId',
      'delivery.payload',
      'delivery.status',
      'endpoint.id as webhookId',
      'endpoint.url',
      'endpoint.enabled',
      'endpoint.deleted_at as deletedAt',
      'endpoint.secret_encrypted as encryptedSecret',
      'endpoint.encryption_key_id as keyId',
    ])
    .where('delivery.org_id', '=', organisationId)
    .where('delivery.id', '=', deliveryId)
    .executeTakeFirst();
}

interface DeliveryUpdate {
  status?: WebhookDelivery['status'];
  attempts?: number;
  statusCode?: number | null;
  error?: string | null;
  deliveredAt?: Date;
}

/** Saves how sending a delivery goes. */
export async function updateDelivery(
  db: Database,
  { organisationId, deliveryId }: DeliveryKey,
  { status, attempts, statusCode, error, deliveredAt }: DeliveryUpdate,
): Promise<void> {
  await db
    .updateTable('webhook_deliveries')
    .set({
      status,
      attempts,
      last_status_code: statusCode,
      last_error: error,
      delivered_at: deliveredAt,
    })
    .where('org_id', '=', organisationId)
    .where('id', '=', deliveryId)
    // An attempt that outlasted its lease must not undo what a later one achieved.
    .where('status', '=', 'pending')
    .execute();
}
