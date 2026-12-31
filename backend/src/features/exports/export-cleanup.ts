import type { Clock } from '../../infrastructure/clock.js';
import type { Database } from '../../infrastructure/database.js';
import type { FileStorage } from '../../infrastructure/file-storage.js';
import type { Logger } from '../../infrastructure/logger.js';
import { deleteExport, listExpiredExports } from './exports.repository.js';

const BATCH_SIZE = 100;

interface ExportCleanupDependencies {
  db: Database;
  storage: FileStorage;
  clock: Clock;
  logger: Logger;
}

/**
 * Deletes every expired export with its file. The file goes first: if that fails, the row is still
 * there to find it by, and the next run tries again.
 */
export async function cleanUpExports({
  db,
  storage,
  clock,
  logger,
}: ExportCleanupDependencies): Promise<void> {
  const now = clock();
  let total = 0;
  let expired: Awaited<ReturnType<typeof listExpiredExports>>;
  do {
    expired = await listExpiredExports(db, { now, limit: BATCH_SIZE });
    for (const { storageKey, ...key } of expired) {
      if (storageKey !== null) await storage.remove(storageKey);
      await deleteExport(db, key);
    }
    total += expired.length;
  } while (expired.length === BATCH_SIZE);
  if (total > 0) logger.info({ deleted: total }, 'Expired exports deleted');
}
