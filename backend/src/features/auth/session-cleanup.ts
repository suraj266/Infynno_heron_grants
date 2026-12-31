import type { Clock } from '../../infrastructure/clock.js';
import type { Database } from '../../infrastructure/database.js';
import type { Logger } from '../../infrastructure/logger.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { deleteExpiredSessions } from './auth.repository.js';

/** Small enough that nobody signing in has to wait for the locks of one batch. */
const BATCH_SIZE = 1_000;

/**
 * Deletes every expired session. They can't be used any more, so this only keeps the table small.
 */
export async function cleanUpSessions(db: Database, clock: Clock, logger: Logger): Promise<void> {
  const now = clock();
  let total = 0;
  let deleted: number;
  do {
    // A batch can lose a deadlock against a password change, which deletes sessions in another order.
    deleted = await withTransaction(db, (tx) => deleteExpiredSessions(tx, now, BATCH_SIZE));
    total += deleted;
  } while (deleted === BATCH_SIZE);
  if (total > 0) logger.info({ deleted: total }, 'Expired sessions deleted');
}
