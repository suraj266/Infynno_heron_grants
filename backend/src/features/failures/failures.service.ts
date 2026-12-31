import type {
  FailureCounts,
  FailureKey,
  FailureKind,
  FailuresPage,
  ListFailuresInput,
  ProcessingFailure,
} from '@heron/shared';
import type { Clock } from '../../infrastructure/clock.js';
import type { Database } from '../../infrastructure/database.js';
import { decodeCursor, toPage } from '../../infrastructure/keyset.js';
import { requireCan, type Actor } from '../auth/permissions.js';
import type { WebhooksService } from '../webhooks/webhooks.service.js';
import {
  countFailures,
  findWebhookOfFailure,
  listEmailFailures,
  listExportFailures,
  listPdfFailures,
  listWebhookFailures,
  type FailureRange,
} from './failures.repository.js';
import { alreadyHandled, restartEmail, restartFailedExport, restartReading } from './retries.js';

/**
 * Background work that was given up on (docs/decisions/006-job-queue-in-mysql.md). There is no
 * table of failures: each is found where it happened, so it goes away by itself once it is solved
 * there, for example when someone enters the values of an unreadable PDF.
 */
export interface FailuresService {
  /** One page of the failures of one kind, the newest first. */
  list(actor: Actor, input: ListFailuresInput): Promise<FailuresPage>;
  /** How many there are of each kind. */
  count(actor: Actor): Promise<FailureCounts>;
  /** Runs one again, with as many attempts as the first time. */
  retry(actor: Actor, key: FailureKey, requestId: string): Promise<void>;
}

interface FailuresDependencies {
  db: Database;
  webhooks: Pick<WebhooksService, 'resend'>;
  clock: Clock;
}

type ListFailures = (
  db: Database,
  actor: Actor,
  range: FailureRange,
) => Promise<ProcessingFailure[]>;

const LISTS: Readonly<Record<FailureKind, ListFailures>> = {
  pdf: listPdfFailures,
  email: listEmailFailures,
  webhook: listWebhookFailures,
  export: listExportFailures,
};

/** Creates the service for failures. */
export function createFailuresService({
  db,
  webhooks,
  clock,
}: FailuresDependencies): FailuresService {
  /** Sending to a webhook again is something that webhooks can do themselves. */
  async function resendToWebhook(actor: Actor, deliveryId: number, requestId: string) {
    const webhookId = await findWebhookOfFailure(db, actor, deliveryId);
    if (webhookId === undefined) throw alreadyHandled();
    await webhooks.resend(actor, { webhookId, deliveryId }, requestId);
  }

  return {
    async list(actor, { kind, cursor, limit }) {
      requireCan(actor, 'failures.manage');
      const failures = await LISTS[kind](db, actor, {
        afterId: cursor === undefined ? undefined : decodeCursor(cursor).id,
        limit: limit + 1,
        now: clock(),
      });
      // The id alone gives the order, so there is no other value to continue from.
      return toPage(failures, limit, ({ id }) => ({ value: null, id }));
    },

    async count(actor) {
      requireCan(actor, 'failures.manage');
      return countFailures(db, actor, clock());
    },

    async retry(actor, { kind, id }, requestId) {
      requireCan(actor, 'failures.manage');
      switch (kind) {
        case 'pdf':
          return restartReading(db, actor, id, requestId);
        case 'email':
          return restartEmail(db, actor, id, requestId);
        case 'webhook':
          return resendToWebhook(actor, id, requestId);
        case 'export':
          return restartFailedExport(db, actor, { exportId: id, now: clock() }, requestId);
      }
    },
  };
}
