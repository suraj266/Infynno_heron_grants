import { randomBytes } from 'node:crypto';
import type {
  CreatedWebhook,
  CreateWebhookInput,
  UpdateWebhookInput,
  Webhook,
} from '@heron/shared';
import { invalidFields, recordNotFound } from '../../errors.js';
import type { Database } from '../../infrastructure/database.js';
import { readDatabaseTime } from '../../infrastructure/database-time.js';
import type { Encryption } from '../../infrastructure/encryption.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { changesBetween, recordAudit } from '../audit/record-audit.js';
import { requireCan, type Actor } from '../auth/permissions.js';
import { lockOrganisationForShare } from '../organisations/organisations.repository.js';
import { findAddressProblem } from './webhook-address.js';
import {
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
  };
}
