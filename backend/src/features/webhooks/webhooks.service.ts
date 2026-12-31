import { randomBytes } from 'node:crypto';
import type {
  CreatedWebhook,
  CreateWebhookInput,
  LoggedDelivery,
  Page,
  PagingInput,
  UpdateWebhookInput,
  Webhook,
} from '@heron/shared';
import { AppError, invalidFields, recordNotFound } from '../../errors.js';
import type { Database } from '../../infrastructure/database.js';
import { readDatabaseTime } from '../../infrastructure/database-time.js';
import type { Encryption } from '../../infrastructure/encryption.js';
import { decodeCursor, toPage } from '../../infrastructure/keyset.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { enqueueAgain } from '../../jobs/jobs.repository.js';
import { changesBetween, recordAudit } from '../audit/record-audit.js';
import { requireCan, type Actor } from '../auth/permissions.js';
import { lockOrganisationForShare } from '../organisations/organisations.repository.js';
import { findAddressProblem } from './webhook-address.js';
import { listDeliveries, lockDelivery, restartDelivery } from './webhook-deliveries.repository.js';
import {
  findWebhook,
  getWebhook,
  insertWebhook,
  listWebhooks,
  lockWebhook,
  updateWebhook,
} from './webhooks.repository.js';

const SECRET_BYTES = 32;

/** The addresses that hear about applications (docs/decisions/014-public-api-and-webhooks.md). */
export interface WebhooksService {
  /** Every webhook with its newest delivery, the oldest first. */
  list(actor: Actor): Promise<Webhook[]>;
  /** Adds a webhook that is turned on. Its secret is in this answer and never in another one. */
  create(actor: Actor, input: CreateWebhookInput, requestId: string): Promise<CreatedWebhook>;
  /**
   * Changes the given values. What is still waiting goes to the new address, so correcting a wrong
   * one also rescues what couldn't be sent to it.
   */
  update(
    actor: Actor,
    webhookId: number,
    input: UpdateWebhookInput,
    requestId: string,
  ): Promise<Webhook>;
  /** Sends nothing to it any more. Its row stays, because the deliveries refer to it. */
  remove(actor: Actor, webhookId: number, requestId: string): Promise<void>;
  /** One page of what was sent to a webhook and how that went, the newest first. */
  listDeliveries(
    actor: Actor,
    webhookId: number,
    paging: PagingInput,
  ): Promise<Page<LoggedDelivery>>;
  /**
   * Sends something again, whether or not it arrived: the receiver may have lost it. It says the
   * same as before, also if the application has changed since.
   */
  resend(
    actor: Actor,
    delivery: { webhookId: number; deliveryId: number },
    requestId: string,
  ): Promise<LoggedDelivery>;
}

interface WebhooksDependencies {
  db: Database;
  encryption: Encryption;
  /** Names that may be private and without HTTPS, for trying webhooks out. */
  allowedHosts: readonly string[];
}

/** Creates the service for webhooks. */
export function createWebhooksService({
  db,
  encryption,
  allowedHosts,
}: WebhooksDependencies): WebhooksService {
  function requireUsableAddress(url: string): void {
    const problem = findAddressProblem(url, allowedHosts);
    if (problem !== undefined) throw invalidFields({ url: problem });
  }

  return {
    async list(actor) {
      requireCan(actor, 'webhooks.manage');
      return listWebhooks(db, actor.organisationId);
    },

    async create(actor, { url, events }, requestId) {
      requireCan(actor, 'webhooks.manage');
      requireUsableAddress(url);
      const { organisationId } = actor;
      const secret = `whsec_${randomBytes(SECRET_BYTES).toString('base64url')}`;
      return withTransaction(db, async (tx) => {
        await lockOrganisationForShare(tx, organisationId);
        const id = await insertWebhook(tx, encryption, organisationId, { url, events, secret });
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'webhook.created',
          entityType: 'webhook',
          entityId: id,
          changes: {
            url: { from: null, to: url },
            events: { from: null, to: events },
            enabled: { from: null, to: true },
          },
        });
        return { ...(await getWebhook(tx, organisationId, id)), secret };
      });
    },

    async update(actor, webhookId, input, requestId) {
      requireCan(actor, 'webhooks.manage');
      const { organisationId } = actor;
      return withTransaction(db, async (tx) => {
        await lockOrganisationForShare(tx, organisationId);
        const before = await lockWebhook(tx, organisationId, webhookId);
        if (!before) throw recordNotFound('webhook');
        // Not for the address it already has. Turning off one that isn't allowed any more must work.
        if (input.url !== undefined && input.url !== before.url) requireUsableAddress(input.url);

        const changes = changesBetween(before, input);
        if (!changes) return before;
        await updateWebhook(tx, organisationId, webhookId, input);
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'webhook.updated',
          entityType: 'webhook',
          entityId: webhookId,
          changes,
        });
        return getWebhook(tx, organisationId, webhookId);
      });
    },

    async remove(actor, webhookId, requestId) {
      requireCan(actor, 'webhooks.manage');
      const { organisationId } = actor;
      await withTransaction(db, async (tx) => {
        await lockOrganisationForShare(tx, organisationId);
        // Nothing is left to do. nginx also sends a DELETE again when the answer got lost.
        if (!(await lockWebhook(tx, organisationId, webhookId))) return;
        await updateWebhook(tx, organisationId, webhookId, {
          deletedAt: await readDatabaseTime(tx),
        });
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'webhook.deleted',
          entityType: 'webhook',
          entityId: webhookId,
        });
      });
    },

    async listDeliveries(actor, webhookId, { cursor, limit }) {
      requireCan(actor, 'webhooks.manage');
      const { organisationId } = actor;
      if (!(await findWebhook(db, organisationId, webhookId))) throw recordNotFound('webhook');
      const deliveries = await listDeliveries(db, actor, webhookId, {
        afterId: cursor === undefined ? undefined : decodeCursor(cursor).id,
        limit: limit + 1,
      });
      // The id alone gives the order, so there is no other value to continue from.
      return toPage(deliveries, limit, ({ id }) => ({ value: null, id }));
    },

    async resend(actor, { webhookId, deliveryId }, requestId) {
      requireCan(actor, 'webhooks.manage');
      const { organisationId } = actor;
      const key = { organisationId, deliveryId };
      return withTransaction(db, async (tx) => {
        await lockOrganisationForShare(tx, organisationId);
        const webhook = await lockWebhook(tx, organisationId, webhookId);
        if (!webhook) throw recordNotFound('webhook');
        const delivery = await lockDelivery(tx, actor, { webhookId, deliveryId });
        if (!delivery) throw recordNotFound('delivery');
        if (!webhook.enabled) {
          throw new AppError(
            'conflict',
            'webhook_off',
            'Turn this webhook on before you send again',
          );
        }
        if (delivery.status === 'pending') {
          throw new AppError('conflict', 'delivery_pending', 'This is already waiting to be sent');
        }

        await restartDelivery(tx, key);
        await enqueueAgain(tx, { queue: 'webhook', payload: { ...key } });
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'webhook.resent',
          entityType: 'webhook',
          entityId: webhookId,
          applicationId: delivery.application.id,
          changes: { event: { from: null, to: delivery.event } },
        });
        return {
          ...delivery,
          status: 'pending',
          attempts: 0,
          statusCode: null,
          error: null,
          deliveredAt: null,
        };
      });
    },
  };
}
