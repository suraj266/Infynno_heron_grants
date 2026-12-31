import { WEBHOOK_EVENTS, type Webhook, type WebhookEvent } from '@heron/shared';
import { sql, type InferResult } from 'kysely';
import { insertedId, type Database, type Transaction } from '../../infrastructure/database.js';
import type { Encryption } from '../../infrastructure/encryption.js';

/** The webhooks that aren't deleted, the oldest first. */
export async function listWebhooks(db: Database, organisationId: number): Promise<Webhook[]> {
  const rows = await selectWebhooks(db, organisationId).orderBy('endpoint.id').execute();
  return rows.map(toWebhook);
}

/** One webhook. Undefined if it is deleted, doesn't exist or belongs to another organisation. */
export async function findWebhook(
  db: Database,
  organisationId: number,
  webhookId: number,
): Promise<Webhook | undefined> {
  const row = await selectWebhooks(db, organisationId)
    .where('endpoint.id', '=', webhookId)
    .executeTakeFirst();
  return row && toWebhook(row);
}

/** One webhook that is known to exist, such as one that this transaction has just changed. */
export async function getWebhook(
  db: Database,
  organisationId: number,
  webhookId: number,
): Promise<Webhook> {
  const row = await selectWebhooks(db, organisationId)
    .where('endpoint.id', '=', webhookId)
    .executeTakeFirstOrThrow();
  return toWebhook(row);
}

/**
 * Locks a webhook until the transaction ends. Undefined if it is deleted, doesn't exist or belongs
 * to another organisation.
 */
export async function lockWebhook(
  tx: Transaction,
  organisationId: number,
  webhookId: number,
): Promise<Webhook | undefined> {
  const row = await selectWebhooks(tx, organisationId)
    .where('endpoint.id', '=', webhookId)
    .forUpdate('endpoint')
    .executeTakeFirst();
  return row && toWebhook(row);
}

interface NewWebhook {
  url: string;
  events: readonly WebhookEvent[];
  secret: string;
}

/** Adds a webhook that is turned on, and returns its id. */
export async function insertWebhook(
  tx: Transaction,
  encryption: Encryption,
  organisationId: number,
  { url, events, secret }: NewWebhook,
): Promise<number> {
  const result = await tx
    .insertInto('webhook_endpoints')
    .values({
      org_id: organisationId,
      url,
      secret_encrypted: Buffer.alloc(0),
      encryption_key_id: '',
    })
    .executeTakeFirstOrThrow();
  const id = insertedId(result);
  // Only now, because the secret is tied to the id that the database has just given out.
  const { data, keyId } = encryption.encrypt(secret, encryptionContext(organisationId, id));
  await tx
    .updateTable('webhook_endpoints')
    .set({ secret_encrypted: data, encryption_key_id: keyId })
    .where('org_id', '=', organisationId)
    .where('id', '=', id)
    .execute();
  await insertEvents(tx, organisationId, id, events);
  return id;
}

interface WebhookChange {
  url?: string;
  events?: readonly WebhookEvent[];
  enabled?: boolean;
  deletedAt?: Date;
}

/** Changes the given values of a webhook, and leaves the others as they are. */
export async function updateWebhook(
  tx: Transaction,
  organisationId: number,
  webhookId: number,
  { url, events, enabled, deletedAt }: WebhookChange,
): Promise<void> {
  await tx
    .updateTable('webhook_endpoints')
    // Set here as well, so that other events alone also count as a change of the webhook.
    .set({ url, enabled, deleted_at: deletedAt, updated_at: sql<Date>`CURRENT_TIMESTAMP(3)` })
    .where('org_id', '=', organisationId)
    .where('id', '=', webhookId)
    .execute();
  if (!events) return;

  await tx
    .deleteFrom('webhook_endpoint_events')
    .where('org_id', '=', organisationId)
    .where('endpoint_id', '=', webhookId)
    .execute();
  await insertEvents(tx, organisationId, webhookId, events);
}

async function insertEvents(
  tx: Transaction,
  organisationId: number,
  webhookId: number,
  events: readonly WebhookEvent[],
): Promise<void> {
  await tx
    .insertInto('webhook_endpoint_events')
    .values(
      events.map((event_type) => ({ org_id: organisationId, endpoint_id: webhookId, event_type })),
    )
    .execute();
}

/** Ties a secret to its webhook, so that copying the row to another one is useless. */
export function encryptionContext(organisationId: number, webhookId: number): string {
  return `webhook:${organisationId}:${webhookId}`;
}

function selectWebhooks(db: Database, organisationId: number) {
  return (
    db
      .selectFrom('webhook_endpoints as endpoint')
      // The newest delivery is the last entry of the index, however many there are.
      .leftJoinLateral(
        (eb) =>
          eb
            .selectFrom('webhook_deliveries')
            .select([
              'event_type',
              'status',
              'attempts',
              'last_status_code',
              'last_error',
              'created_at as queued_at',
            ])
            .whereRef('webhook_deliveries.org_id', '=', 'endpoint.org_id')
            .whereRef('webhook_deliveries.endpoint_id', '=', 'endpoint.id')
            .orderBy('webhook_deliveries.id', 'desc')
            .limit(1)
            .as('delivery'),
        (join) => join.onTrue(),
      )
      .select([
        'endpoint.id',
        'endpoint.url',
        'endpoint.enabled',
        'endpoint.created_at',
        'delivery.event_type',
        'delivery.status',
        'delivery.attempts',
        'delivery.last_status_code',
        'delivery.last_error',
        'delivery.queued_at',
      ])
      .select((eb) =>
        eb
          .selectFrom('webhook_endpoint_events as chosen')
          .select(sql<WebhookEvent[]>`JSON_ARRAYAGG(chosen.event_type)`.as('events'))
          .whereRef('chosen.org_id', '=', 'endpoint.org_id')
          .whereRef('chosen.endpoint_id', '=', 'endpoint.id')
          .as('events'),
      )
      .where('endpoint.org_id', '=', organisationId)
      .where('endpoint.deleted_at', 'is', null)
  );
}

type WebhookRow = InferResult<ReturnType<typeof selectWebhooks>>[number];

function toWebhook(row: WebhookRow): Webhook {
  const { event_type, status, attempts, queued_at } = row;
  return {
    id: row.id,
    url: row.url,
    // In the usual order. The database returns them in any.
    events: WEBHOOK_EVENTS.filter((event) => row.events?.includes(event)),
    enabled: row.enabled,
    createdAt: row.created_at.toISOString(),
    lastDelivery:
      event_type !== null && status !== null && attempts !== null && queued_at !== null
        ? {
            event: event_type,
            status,
            attempts,
            statusCode: row.last_status_code,
            error: row.last_error,
            createdAt: queued_at.toISOString(),
          }
        : null,
  };
}
