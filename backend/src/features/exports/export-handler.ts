import { Readable } from 'node:stream';
import { EXPORT_DAYS, idSchema, type CreateExportInput } from '@heron/shared';
import { z } from 'zod';
import type { Clock } from '../../infrastructure/clock.js';
import type { Database } from '../../infrastructure/database.js';
import type { FileStorage } from '../../infrastructure/file-storage.js';
import { toPage } from '../../infrastructure/keyset.js';
import type { JobHandler } from '../../jobs/process-job.js';
import { positionOf, readPosition } from '../applications/application-cursor.js';
import { toFilter } from '../applications/applications.service.js';
import { actorOf, can, type UserActor } from '../auth/permissions.js';
import { findUsers } from '../users/users.repository.js';
import { CSV_HEADER, toCsvLines } from './application-csv.js';
import {
  listExportedApplications,
  type ExportedApplication,
} from './exported-applications.repository.js';
import { findUnfinishedExport, updateExport, type ExportKey } from './exports.repository.js';

const ROWS_PER_PAGE = 5_000;
const DAY_MS = 24 * 60 * 60_000;

const payloadSchema = z.object({ organisationId: idSchema, exportId: idSchema });

interface ExportHandlerDependencies {
  db: Database;
  storage: FileStorage;
  clock: Clock;
}

/**
 * Writes the CSV file of an export, straight into the file storage. If the job runs again, it
 * starts from the beginning and replaces the file.
 */
export function createExportHandler({ db, storage, clock }: ExportHandlerDependencies): JobHandler {
  /** From here on, the export and its file have a limited time to live. */
  function finish(key: ExportKey, status: 'ready' | 'failed'): Promise<void> {
    const finishedAt = clock();
    const expiresAt = new Date(finishedAt.getTime() + EXPORT_DAYS * DAY_MS);
    return updateExport(db, key, { status, finishedAt, expiresAt });
  }

  return {
    async run(job, signal) {
      const key = payloadSchema.parse(job.payload);
      const request = await findUnfinishedExport(db, key);
      if (!request) return;

      const [person] = await findUsers(db, key.organisationId, [request.requestedBy]);
      const actor = person && actorOf(key.organisationId, person);
      if (!actor || person.deactivatedAt !== null || !can(actor, 'applications.export')) {
        // Another attempt would end in the same way, so this job is done.
        await finish(key, 'failed');
        return;
      }

      // The place of the file is known from the start, so that it is always found and removed.
      const storageKey = `exports/${key.organisationId}/${key.exportId}.csv`;
      await updateExport(db, key, { status: 'running', rowsWritten: 0, storageKey });
      await readFromSnapshot(db, async (snapshot) => {
        const pages = loadPages(snapshot, actor, person.timezone, request.filters, signal);
        const file = writeFile(pages, (rowsWritten) => updateExport(db, key, { rowsWritten }));
        await storage.saveStream(storageKey, Readable.from(file), 'text/csv', signal);
      });
      await finish(key, 'ready');
    },

    async onGivenUp(job) {
      const key = payloadSchema.parse(job.payload);
      // The last attempt may have finished the file, and stopped before it could say so.
      if (await findUnfinishedExport(db, key)) await finish(key, 'failed');
    },
  };
}

/**
 * Every query of `read` sees the data of the same moment. Otherwise an application that someone
 * changes in the meantime could move within the order, and be missing from the file or in it twice.
 */
function readFromSnapshot(
  db: Database,
  read: (snapshot: Database) => Promise<void>,
): Promise<void> {
  return db
    .transaction()
    .setIsolationLevel('repeatable read')
    .setAccessMode('read only')
    .execute(read);
}

/** The applications for the file, a page at a time, read the way the application list is. */
async function* loadPages(
  db: Database,
  actor: UserActor,
  timezone: string,
  { sort, direction, ...filters }: CreateExportInput,
  signal: AbortSignal,
): AsyncGenerator<ExportedApplication[]> {
  const filter = toFilter(filters, timezone);
  let cursor: string | null = null;
  do {
    signal.throwIfAborted();
    const after = cursor === null ? undefined : readPosition(cursor, sort);
    const range = { sort, direction, after, limit: ROWS_PER_PAGE + 1 };
    const rows = await listExportedApplications(db, actor, filter, range);
    const page = toPage(rows, ROWS_PER_PAGE, (application) => positionOf(application, sort));
    yield page.items;
    cursor = page.nextCursor;
  } while (cursor !== null);
}

/** The text of the file, page by page. Only one page is in memory at a time. */
async function* writeFile(
  pages: AsyncIterable<ExportedApplication[]>,
  saveProgress: (rowsWritten: number) => Promise<void>,
): AsyncGenerator<string> {
  yield CSV_HEADER;
  let rowsWritten = 0;
  for await (const page of pages) {
    yield toCsvLines(page);
    rowsWritten += page.length;
    await saveProgress(rowsWritten);
  }
}
