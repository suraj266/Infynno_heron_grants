import type { ApplicationState } from '@heron/shared';
import type { Transaction } from '../../infrastructure/database.js';
import { readDatabaseTime } from '../../infrastructure/database-time.js';
import { recordAudit, type AuditChanges, type SystemActor } from '../audit/record-audit.js';
import type { Actor } from '../auth/permissions.js';
import { queueWebhooks } from '../webhooks/queue-webhooks.js';
import { wrongState } from './application-actions.js';
import {
  updateApplication,
  type ApplicationChange,
  type LockedApplication,
} from './applications.repository.js';

/** Every move that exists (docs/04-workflow-and-rules.md). Any other is refused. */
const ALLOWED_MOVES: Readonly<Record<ApplicationState, readonly ApplicationState[]>> = {
  submitted: ['eligibility'],
  eligibility: ['in_review', 'declined'],
  in_review: ['scored'],
  // Back to review when a reviewer whose review counted declares a conflict.
  scored: ['in_review', 'awarded', 'declined'],
  awarded: ['disbursed'],
  declined: [],
  disbursed: [],
};

/** A move to another state, with everything that belongs to it. */
export interface StateChange {
  to: ApplicationState;
  /** What changes together with the state, such as the final score. */
  fields?: Omit<ApplicationChange, 'state'>;
  /** What the history should say besides the state. */
  changes?: AuditChanges;
}

/**
 * Moves an application to another state, writes it to the history and queues the webhooks. Every
 * move goes through here, so that none can be made without the check, or forgotten afterwards.
 *
 * The caller must hold the application's lock, and has checked who may make this move and when.
 */
export async function changeState(
  tx: Transaction,
  application: Pick<LockedApplication, 'id' | 'state'>,
  { to, fields, changes }: StateChange,
  { actor, requestId }: { actor: Actor | SystemActor; requestId: string | null },
): Promise<void> {
  const { id, state: from } = application;
  if (!ALLOWED_MOVES[from].includes(to)) {
    throw wrongState(`An application can't go from ${inWords(from)} to ${inWords(to)}`);
  }

  const at = await readDatabaseTime(tx);
  await updateApplication(tx, actor.organisationId, id, { ...fields, state: to });
  await recordAudit(tx, {
    actor,
    requestId,
    action: 'application.status_changed',
    entityType: 'application',
    entityId: id,
    applicationId: id,
    changes: { state: { from, to }, ...changes },
    at,
  });
  await queueWebhooks(tx, actor.organisationId, { applicationId: id, from, to, at });
}

function inWords(state: ApplicationState): string {
  return state.replaceAll('_', ' ');
}
