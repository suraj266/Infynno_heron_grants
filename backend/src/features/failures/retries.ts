/**
 * Runs background work again that was given up on. Each checks under a lock that it is still a
 * failure, so two Admins who press the button at the same time start it once.
 */
import { APPLICATION_FIELDS } from '@heron/shared';
import { AppError } from '../../errors.js';
import type { Database } from '../../infrastructure/database.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { enqueueAgain, lockDeadJob, restartJob } from '../../jobs/jobs.repository.js';
import { canSeeApplication } from '../applications/application-access.js';
import { lockApplication, updateApplication } from '../applications/applications.repository.js';
import { recordAudit } from '../audit/record-audit.js';
import type { Actor } from '../auth/permissions.js';
import { emailJobSchema } from '../emails/queue-emails.js';
import { exportJob } from '../exports/export-job.js';
import { lockFailedExport, restartExport } from '../exports/exports.repository.js';
import { clearReadingError } from '../extraction/extraction.repository.js';
import { readingJob } from '../extraction/reading-job.js';
import { lockOrganisationForShare } from '../organisations/organisations.repository.js';
import { findUsers } from '../users/users.repository.js';
import { findExportProblem } from './failures.repository.js';

/** The same answer for a failure of another organisation, which nobody is told about. */
export function alreadyHandled(): AppError {
  return new AppError(
    'conflict',
    'already_handled',
    'This is no longer a failure. Someone may have dealt with it already.',
  );
}

/** Has a PDF read again, unless someone has entered a value that reading would overwrite. */
export async function restartReading(
  db: Database,
  actor: Actor,
  applicationId: number,
  requestId: string,
): Promise<void> {
  const { organisationId } = actor;
  const key = { organisationId, applicationId };
  await withTransaction(db, async (tx) => {
    await lockOrganisationForShare(tx, organisationId);
    const application = await lockApplication(tx, organisationId, applicationId);
    const isFailure =
      application?.state === 'submitted' &&
      application.processingStatus === 'failed' &&
      APPLICATION_FIELDS.every((field) => application[field] === null) &&
      (await canSeeApplication(tx, actor, applicationId));
    if (!isFailure) throw alreadyHandled();

    await updateApplication(tx, organisationId, applicationId, { processingStatus: 'queued' });
    await clearReadingError(tx, key);
    await enqueueAgain(tx, readingJob(key));
    await recordAudit(tx, {
      actor,
      requestId,
      action: 'application.reading_restarted',
      entityType: 'application',
      entityId: applicationId,
      applicationId,
    });
  });
}

/** Sends an email again. Its text is made anew, so it says what is true by then. */
export async function restartEmail(
  db: Database,
  actor: Actor,
  jobId: number,
  requestId: string,
): Promise<void> {
  const { organisationId } = actor;
  await withTransaction(db, async (tx) => {
    await lockOrganisationForShare(tx, organisationId);
    const payload = await lockDeadJob(tx, 'email', jobId);
    const email = payload && emailJobSchema.parse(payload);
    if (email?.organisationId !== organisationId) throw alreadyHandled();
    const applicationId = 'applicationId' in email ? email.applicationId : undefined;
    if (applicationId !== undefined && !(await canSeeApplication(tx, actor, applicationId))) {
      throw alreadyHandled();
    }

    await restartJob(tx, jobId);
    await recordAudit(tx, {
      actor,
      requestId,
      action: 'user.email_resent',
      entityType: 'user',
      entityId: email.userId,
      applicationId,
      changes: { email: { from: null, to: email.type } },
    });
  });
}

/** Writes the file of an export again, for the person who asked for it. */
export async function restartFailedExport(
  db: Database,
  actor: Actor,
  { exportId, now }: { exportId: number; now: Date },
  requestId: string,
): Promise<void> {
  const { organisationId } = actor;
  const key = { organisationId, exportId };
  await withTransaction(db, async (tx) => {
    await lockOrganisationForShare(tx, organisationId);
    const failed = await lockFailedExport(tx, key, now);
    const [requester] = failed ? await findUsers(tx, organisationId, [failed.requestedBy]) : [];
    if (!requester) throw alreadyHandled();
    const problem = findExportProblem(organisationId, requester);
    if (problem !== undefined) throw new AppError('conflict', 'cannot_export', problem);

    await restartExport(tx, key);
    await enqueueAgain(tx, exportJob(key));
    await recordAudit(tx, {
      actor,
      requestId,
      action: 'user.export_restarted',
      entityType: 'user',
      entityId: requester.id,
    });
  });
}
