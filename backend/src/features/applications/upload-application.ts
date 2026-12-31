import { createHash, randomUUID } from 'node:crypto';
import { AppError, invalidFields } from '../../errors.js';
import { isDuplicateEntry, type Database } from '../../infrastructure/database.js';
import { readDatabaseTime } from '../../infrastructure/database-time.js';
import type { FileStorage } from '../../infrastructure/file-storage.js';
import type { Logger } from '../../infrastructure/logger.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { enqueueJob } from '../../jobs/jobs.repository.js';
import { recordAudit } from '../audit/record-audit.js';
import type { Actor } from '../auth/permissions.js';
import { lockOrganisationForShare } from '../organisations/organisations.repository.js';
import { findRound } from '../rounds/rounds.repository.js';
import { findByExternalReference, insertApplication } from './applications.repository.js';

/**
 * Only failures that may pass are tried again, such as a file storage that is away. Five attempts
 * cover about 13 minutes, and then people can enter the values themselves.
 */
const MAX_READING_ATTEMPTS = 5;

/** A file for a round, already checked to be a PDF. */
export interface ApplicationUpload {
  roundId: number;
  filename: string;
  content: Buffer;
  /** What a partner calls this application. It makes sending the same one again harmless. */
  externalReference?: string;
}

/** Which application an upload has led to. */
export interface UploadedApplication {
  id: number;
  /** False if a partner had sent this one before. */
  isNew: boolean;
}

interface UploadDependencies {
  db: Database;
  storage: FileStorage;
  logger: Logger;
}

/**
 * Stores a PDF, creates its application and leaves the reading to a worker. A closed round is
 * fine: the application is late then.
 *
 * Partners send an upload again when they didn't get an answer. With the same external reference,
 * round and file, that leads to the application of the first time
 * (docs/decisions/014-public-api-and-webhooks.md).
 */
export async function uploadApplication(
  { db, storage, logger }: UploadDependencies,
  actor: Actor,
  { roundId, filename, content, externalReference }: ApplicationUpload,
  requestId: string,
): Promise<UploadedApplication> {
  const { organisationId } = actor;
  // The API has the whole file now, which is when an application counts as received. Asking for the
  // time later would add what storing takes, and that could make an application late.
  const receivedAt = await readDatabaseTime(db);
  if (!(await findRound(db, organisationId, roundId))) {
    throw invalidFields({ roundId: 'Choose a round from the list' });
  }

  const sha256 = createHash('sha256').update(content).digest();
  /** The application of the first time, if this upload was sent before. */
  async function findEarlier(): Promise<UploadedApplication | undefined> {
    if (externalReference === undefined) return undefined;
    const earlier = await findByExternalReference(db, organisationId, externalReference);
    if (!earlier) return undefined;
    if (earlier.roundId !== roundId || !earlier.sha256.equals(sha256)) throw referenceUsed();
    return { id: earlier.id, isNew: false };
  }
  const earlier = await findEarlier();
  if (earlier) return earlier;

  // The file goes first. If the rows can't be saved, all that remains is an unused file, and never
  // an application without its document.
  const storageKey = `applications/${organisationId}/${randomUUID()}.pdf`;
  await storage.save(storageKey, content, 'application/pdf');
  const document = {
    storageKey,
    filename,
    sizeBytes: content.length,
    sha256,
  };

  let isCommitting = false;
  try {
    return await withTransaction(db, async (tx) => {
      // Before the round, which adding the application locks, as everywhere.
      await lockOrganisationForShare(tx, organisationId);
      const id = await insertApplication(tx, organisationId, {
        roundId,
        receivedAt,
        externalReference,
        document,
      });
      await recordAudit(tx, {
        actor,
        requestId,
        action: 'application.uploaded',
        entityType: 'application',
        entityId: id,
        applicationId: id,
        changes: {
          roundId: { from: null, to: roundId },
          filename: { from: null, to: filename },
          ...(externalReference !== undefined && {
            externalReference: { from: null, to: externalReference },
          }),
        },
      });
      await enqueueJob(tx, {
        queue: 'extraction',
        payload: { organisationId, applicationId: id },
        maxAttempts: MAX_READING_ATTEMPTS,
      });
      isCommitting = true;
      return { id, isNew: true };
    });
  } catch (error) {
    // If the connection breaks during the commit, we can't know whether the application was saved.
    // It would need its file, so then the file stays.
    if (!isCommitting) {
      await storage.remove(storageKey).catch((removeError: unknown) => {
        // An unused file takes up space, but does no harm. The first error is the one to report.
        logger.warn({ err: removeError, storageKey, requestId }, 'An unused file remains');
      });
    }
    // The same upload arrived twice at the same moment, and the other one was first.
    const first = isDuplicateEntry(error) ? await findEarlier() : undefined;
    if (first) return first;
    throw error;
  }
}

/** Another file or round under a known reference is a mistake, and not the same upload again. */
function referenceUsed(): AppError {
  return new AppError(
    'conflict',
    'external_reference_used',
    'This external reference belongs to an application with another file or round',
  );
}
