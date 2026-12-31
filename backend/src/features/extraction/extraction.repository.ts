/**
 * SQL for reading a PDF: starting it, and saving what was found or why it failed. The values
 * themselves are saved through applications.repository.ts.
 */
import type { ExtractedValues } from '@heron/shared';
import type { Database, Transaction } from '../../infrastructure/database.js';

/** Which application a job is about. */
export interface ApplicationKey {
  organisationId: number;
  applicationId: number;
}

/**
 * Marks an application as being read, and returns what that needs. Undefined if it doesn't wait to
 * be read, because it already was or because people work with it.
 *
 * The version stays as it is: until reading ends, nobody can change the application, so there is no
 * change that this could overwrite.
 */
export async function startReading(
  db: Database,
  { organisationId, applicationId }: ApplicationKey,
): Promise<{ storageKey: string; roundCurrency: string } | undefined> {
  await db
    .updateTable('applications')
    .set({ processing_status: 'processing' })
    .where('org_id', '=', organisationId)
    .where('id', '=', applicationId)
    .where('state', '=', 'submitted')
    .where('processing_status', '=', 'queued')
    .execute();
  return (
    db
      .selectFrom('applications')
      .innerJoin('application_documents as document', (join) =>
        join
          .onRef('document.org_id', '=', 'applications.org_id')
          .onRef('document.application_id', '=', 'applications.id'),
      )
      .innerJoin('funding_rounds as round', (join) =>
        join
          .onRef('round.org_id', '=', 'applications.org_id')
          .onRef('round.id', '=', 'applications.round_id'),
      )
      .select(['document.storage_key as storageKey', 'round.currency as roundCurrency'])
      .where('applications.org_id', '=', organisationId)
      .where('applications.id', '=', applicationId)
      .where('applications.state', '=', 'submitted')
      // Also when an earlier attempt has set this and then failed.
      .where('applications.processing_status', '=', 'processing')
      .executeTakeFirst()
  );
}

/** What was read, exactly as it was found. It never changes when a person corrects a value. */
export interface ReadingResult {
  text: string;
  values: ExtractedValues;
  extractorVersion: number;
  processedAt: Date;
}

export async function saveReadingResult(
  tx: Transaction,
  { organisationId, applicationId }: ApplicationKey,
  { text, values, extractorVersion, processedAt }: ReadingResult,
): Promise<void> {
  await tx
    .updateTable('application_documents')
    .set({
      extracted_text: text,
      extracted_values: JSON.stringify(values),
      extractor_version: extractorVersion,
      processing_error: null,
      processed_at: processedAt,
    })
    .where('org_id', '=', organisationId)
    .where('application_id', '=', applicationId)
    .execute();
}

/** Forgets why a PDF couldn't be read, because it will be tried again. */
export async function clearReadingError(
  tx: Transaction,
  { organisationId, applicationId }: ApplicationKey,
): Promise<void> {
  await tx
    .updateTable('application_documents')
    .set({ processing_error: null, processed_at: null })
    .where('org_id', '=', organisationId)
    .where('application_id', '=', applicationId)
    .execute();
}

/** Saves why a PDF couldn't be read, in words for people. */
export async function saveReadingError(
  tx: Transaction,
  { organisationId, applicationId }: ApplicationKey,
  { message, processedAt }: { message: string; processedAt: Date },
): Promise<void> {
  await tx
    .updateTable('application_documents')
    .set({ processing_error: message, processed_at: processedAt })
    .where('org_id', '=', organisationId)
    .where('application_id', '=', applicationId)
    .execute();
}
