import type { LoggedDelivery, WebhookDelivery, WebhookEvent } from '@heron/shared';
import type { InferResult } from 'kysely';
import { insertedId, type Database, type Transaction } from '../../infrastructure/database.js';
import { isVisibleTo } from '../applications/application-access.js';
import type { Actor } from '../auth/permissions.js';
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

/** Which part of the log of a webhook to read. */
interface LogRange {
  /** Continue after the delivery with this id, so with older ones. */
  afterId?: number;
  limit: number;
}

/** What was sent to one webhook about applications that this actor may see, the newest first. */
export async function listDeliveries(
  db: Database,
  actor: Actor,
  webhookId: number,
  { afterId, limit }: LogRange,
): Promise<LoggedDelivery[]> {
  let query = selectLog(db, actor, webhookId);
  if (afterId !== undefined) query = query.where('delivery.id', '<', afterId);
  const rows = await query.orderBy('delivery.id', 'desc').limit(limit).execute();
  return rows.map(toLoggedDelivery);
}

/** Locks one of them until the transaction ends. Undefined if it isn't among them. */
export async function lockDelivery(
  tx: Transaction,
  actor: Actor,
  { webhookId, deliveryId }: { webhookId: number; deliveryId: number },
): Promise<LoggedDelivery | undefined> {
  const row = await selectLog(tx, actor, webhookId)
    .where('delivery.id', '=', deliveryId)
    .forUpdate('delivery')
    .executeTakeFirst();
  return row && toLoggedDelivery(row);
}

function selectLog(db: Database, actor: Actor, webhookId: number) {
  return db
    .selectFrom('webhook_deliveries as delivery')
    .innerJoin('applications', (join) =>
      join
        .onRef('applications.org_id', '=', 'delivery.org_id')
        .onRef('applications.id', '=', 'delivery.application_id'),
    )
    .innerJoin('application_documents as document', (join) =>
      join
        .onRef('document.org_id', '=', 'delivery.org_id')
        .onRef('document.application_id', '=', 'delivery.application_id'),
    )
    .select([
      'delivery.id',
      'delivery.event_type',
      'delivery.status',
      'delivery.attempts',
      'delivery.last_status_code',
      'delivery.last_error',
      'delivery.created_at',
      'delivery.delivered_at',
      'delivery.application_id',
    ])
    .select(({ fn }) =>
      fn
        .coalesce('applications.project_title', 'document.original_filename')
        .as('application_name'),
    )
    .where('delivery.org_id', '=', actor.organisationId)
    .where('delivery.endpoint_id', '=', webhookId)
    .where(isVisibleTo(actor));
}

function toLoggedDelivery(row: InferResult<ReturnType<typeof selectLog>>[number]): LoggedDelivery {
  return {
    id: row.id,
    event: row.event_type,
    status: row.status,
    attempts: row.attempts,
    statusCode: row.last_status_code,
    error: row.last_error,
    createdAt: row.created_at.toISOString(),
    deliveredAt: row.delivered_at?.toISOString() ?? null,
    application: { id: row.application_id, name: row.application_name },
  };
}

/**
 * Lets a delivery that has ended wait to be sent again. It stays the same delivery with the same
 * event id, so a receiver that has had it already can tell.
 */
export async function restartDelivery(
  tx: Transaction,
  { organisationId, deliveryId }: DeliveryKey,
): Promise<void> {
  await tx
    .updateTable('webhook_deliveries')
    .set({
      status: 'pending',
      attempts: 0,
      last_status_code: null,
      last_error: null,
      delivered_at: null,
    })
    .where('org_id', '=', organisationId)
    .where('id', '=', deliveryId)
    .execute();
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
