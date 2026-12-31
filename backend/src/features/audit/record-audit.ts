import { isDeepStrictEqual } from 'node:util';
import type { AuditAction, AuditEntityType } from '@heron/shared';
import type { Transaction } from '../../infrastructure/database.js';
import type { Actor } from '../auth/permissions.js';
import { announceChange } from '../live/announcements.js';

/** The app itself, for what happens without anyone asking, such as reading a PDF. */
export interface SystemActor {
  type: 'system';
  organisationId: number;
}

/** The old and new value of each changed field. */
export type AuditChanges = Record<string, { from: unknown; to: unknown }>;

/** One line of history: who did what to which record. */
export interface AuditEntry {
  actor: Actor | SystemActor;
  /** Links the entry to the request in the logs. Background work has none. */
  requestId: string | null;
  action: AuditAction;
  entityType: AuditEntityType;
  /** For a conflict of interest: the reviewer, with the applicant among the changes. */
  entityId: number;
  /** For anything that belongs in the history of one application. */
  applicationId?: number;
  /**
   * The old and new value of each changed field. Never a password, key, secret or IBAN: for those
   * the action alone says what happened.
   */
  changes?: AuditChanges;
  /** When it happened, if something else has to say the same. Left out, it is now. */
  at?: Date;
}

/**
 * Adds an entry to the history of the actor's organisation. It asks for a transaction so that a
 * change and its history are saved together or not at all. Open pages hear about the change to an
 * application once it is committed.
 */
export async function recordAudit(tx: Transaction, entry: AuditEntry): Promise<void> {
  const { actor, applicationId } = entry;
  await tx
    .insertInto('audit_events')
    .values({
      org_id: actor.organisationId,
      actor_type: actor.type,
      actor_user_id: actor.type === 'user' ? actor.userId : null,
      actor_api_key_id: actor.type === 'api_key' ? actor.apiKeyId : null,
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId,
      application_id: applicationId ?? null,
      changes: entry.changes ? JSON.stringify(entry.changes) : null,
      request_id: entry.requestId,
      created_at: entry.at,
    })
    .execute();
  if (applicationId !== undefined) announceChange(tx, actor.organisationId, applicationId);
}

/**
 * The values that differ between two versions of a record, or undefined if none does. Only the
 * fields of `after` are compared, so it can be a request that changes just some of them.
 */
export function changesBetween<Before extends object>(
  before: Before,
  after: Partial<Before>,
): AuditChanges | undefined {
  const changes: AuditChanges = {};
  for (const [field, to] of Object.entries(after)) {
    const from = before[field as keyof Before];
    if (to !== undefined && !isDeepStrictEqual(to, from)) changes[field] = { from, to };
  }
  return Object.keys(changes).length > 0 ? changes : undefined;
}
