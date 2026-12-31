/** What every change to an application that a person asks for has in common. */
import type { WorkflowAction } from '@heron/shared';
import { recordNotFound, staleVersion } from '../../errors.js';
import type { Transaction } from '../../infrastructure/database.js';
import { recordAudit, type AuditChanges } from '../audit/record-audit.js';
import type { Actor } from '../auth/permissions.js';
import { requireVisible } from './application-access.js';
import { requirePossible } from './application-actions.js';
import { lockApplication, type LockedApplication } from './applications.repository.js';

/** A change that someone asks for, based on the version they have seen. */
export interface ChangeRequest<By extends Actor = Actor> {
  action: WorkflowAction;
  actor: By;
  applicationId: number;
  version: number;
  requestId: string;
}

/**
 * Locks an application and checks that this change may be made to it. The checks come after the
 * lock, because until then someone else could still change what they are based on.
 *
 * The caller locks the organisation before (docs/decisions/007-concurrency.md).
 */
export async function lockForChange(
  tx: Transaction,
  { action, actor, applicationId, version }: ChangeRequest,
): Promise<LockedApplication> {
  const application = await lockVisibleApplication(tx, actor, applicationId);
  if (application.version !== version) throw staleVersion();
  requirePossible(action, application, actor);
  return application;
}

/** Locks an application that this actor may see. Anything else is up to the caller. */
export async function lockVisibleApplication(
  tx: Transaction,
  actor: Actor,
  applicationId: number,
): Promise<LockedApplication> {
  const application = await lockApplication(tx, actor.organisationId, applicationId);
  if (!application) throw recordNotFound('application');
  await requireVisible(tx, actor, applicationId);
  return application;
}

/** Writes a change that leaves the state as it is. */
export async function recordUpdate(
  tx: Transaction,
  { actor, requestId, applicationId }: Pick<ChangeRequest, 'actor' | 'requestId' | 'applicationId'>,
  changes: AuditChanges,
): Promise<void> {
  await recordAudit(tx, {
    actor,
    requestId,
    action: 'application.updated',
    entityType: 'application',
    entityId: applicationId,
    applicationId,
    changes,
  });
}
