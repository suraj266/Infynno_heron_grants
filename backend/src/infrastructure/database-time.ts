import { sql } from 'kysely';
import type { Database } from './database.js';

/** The time by the database's clock, which both API copies share. */
export async function readDatabaseTime(db: Database): Promise<Date> {
  const { now } = await db
    .selectNoFrom(sql<Date>`CURRENT_TIMESTAMP(3)`.as('now'))
    .executeTakeFirstOrThrow();
  return now;
}
