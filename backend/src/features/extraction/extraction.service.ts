import { idSchema, isBeingRead, type ApplicationValues, type ExtractedValues } from '@heron/shared';
import { z } from 'zod';
import type { Clock } from '../../infrastructure/clock.js';
import type { Database, Transaction } from '../../infrastructure/database.js';
import type { FileStorage } from '../../infrastructure/file-storage.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import type { JobHandler } from '../../jobs/process-job.js';
import {
  lockApplication,
  updateApplication,
  type LockedApplication,
} from '../applications/applications.repository.js';
import { changesBetween, recordAudit, type AuditEntry } from '../audit/record-audit.js';
import { lockOrganisationForShare } from '../organisations/organisations.repository.js';
import { EXTRACTOR_VERSION, extractValues } from './extract-values.js';
import {
  saveReadingError,
  saveReadingResult,
  startReading,
  type ApplicationKey,
} from './extraction.repository.js';
import { readPdfText, UnreadablePdfError } from './pdf-text.js';

/** For failures that say nothing to people, such as a file storage that can't be reached. */
const GENERAL_ERROR =
  'This PDF could not be read because of a technical problem. Please enter the values yourself.';

const payloadSchema = z.object({ organisationId: idSchema, applicationId: idSchema });

interface ExtractionDependencies {
  db: Database;
  storage: FileStorage;
  clock: Clock;
}

/**
 * Reads the PDF of a new application and fills in the values that it finds.
 *
 * An application is only read while it waits for that. If the job runs again after it was read, or
 * people already work with the application, nothing happens. So their corrections are never
 * overwritten.
 */
export function createExtractionHandler({
  db,
  storage,
  clock,
}: ExtractionDependencies): JobHandler {
  function saveFailure(key: ApplicationKey, message: string): Promise<void> {
    return changeWhileReading(db, key, async (tx) => {
      const { organisationId, applicationId } = key;
      await updateApplication(tx, organisationId, applicationId, { processingStatus: 'failed' });
      await saveReadingError(tx, key, { message, processedAt: clock() });
      await recordAudit(tx, {
        ...auditEntryFor(key),
        action: 'application.reading_failed',
        changes: { processingError: { from: null, to: message } },
      });
    });
  }

  return {
    async run(job, signal) {
      const key = payloadSchema.parse(job.payload);
      const document = await startReading(db, key);
      if (!document) return;

      const pdf = await storage.read(document.storageKey, signal);
      let text: string;
      try {
        text = await readPdfText(pdf, signal);
      } catch (error) {
        if (!(error instanceof UnreadablePdfError)) throw error;
        // Another attempt would fail in the same way, so this job is done.
        await saveFailure(key, error.message);
        return;
      }

      const extracted = extractValues(text, document.roundCurrency);
      await changeWhileReading(db, key, async (tx, application) => {
        const values = valuesOf(extracted);
        await updateApplication(tx, key.organisationId, key.applicationId, {
          ...values,
          processingStatus: 'done',
        });
        await saveReadingResult(tx, key, {
          text,
          values: extracted,
          extractorVersion: EXTRACTOR_VERSION,
          processedAt: clock(),
        });
        await recordAudit(tx, {
          ...auditEntryFor(key),
          action: 'application.read',
          changes: changesBetween<ApplicationValues>(application, values),
        });
      });
    },

    async onGivenUp(job) {
      await saveFailure(payloadSchema.parse(job.payload), GENERAL_ERROR);
    },
  };
}

/**
 * Makes a change to an application that is still being read, and does nothing if it no longer is.
 * Reading takes a while, so this has to be checked again, now under a lock.
 */
function changeWhileReading(
  db: Database,
  { organisationId, applicationId }: ApplicationKey,
  change: (tx: Transaction, application: LockedApplication) => Promise<void>,
): Promise<void> {
  return withTransaction(db, async (tx) => {
    // The organisation before the application, as everywhere.
    await lockOrganisationForShare(tx, organisationId);
    const application = await lockApplication(tx, organisationId, applicationId);
    if (application?.state === 'submitted' && isBeingRead(application.processingStatus)) {
      await change(tx, application);
    }
  });
}

/** Nobody asked for this, so the history names the app itself. */
function auditEntryFor({
  organisationId,
  applicationId,
}: ApplicationKey): Omit<AuditEntry, 'action'> {
  return {
    actor: { type: 'system', organisationId },
    requestId: null,
    entityType: 'application',
    entityId: applicationId,
    applicationId,
  };
}

function valuesOf(extracted: ExtractedValues): ApplicationValues {
  return {
    applicantName: extracted.applicantName.value,
    charityNumber: extracted.charityNumber.value,
    projectTitle: extracted.projectTitle.value,
    amountRequestedMinor: extracted.amountRequestedMinor.value,
    projectStartDate: extracted.projectStartDate.value,
    durationMonths: extracted.durationMonths.value,
    contactEmail: extracted.contactEmail.value,
    programme: extracted.programme.value,
  };
}
