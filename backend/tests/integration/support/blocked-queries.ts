import { sql } from 'kysely';
import { expect } from 'vitest';
import type { Database } from '../../../src/infrastructure/database.js';

/**
 * Resolves once another connection is running a query that locks this user's row. In a test that
 * holds the lock itself, this means that the other side has come to a stop at that point.
 */
export function waitUntilUserLockIsWanted(db: Database, userId: number): Promise<void> {
  return waitForQueries(db, `select%from \`users\`%\`id\` = ${userId} %for update%`, 1);
}

/** The same for an organisation's row, once this many requests are waiting for it. */
export function waitUntilOrganisationLockIsWanted(
  db: Database,
  organisationId: number,
  requests = 1,
): Promise<void> {
  const pattern = `select%from \`organisations\`%\`id\` = ${organisationId} for %`;
  return waitForQueries(db, pattern, requests);
}

/** The same for an application's row, once this many requests are waiting for it. */
export function waitUntilApplicationLockIsWanted(
  db: Database,
  applicationId: number,
  requests = 1,
): Promise<void> {
  const pattern = `select%from \`applications\`%\`id\` = ${applicationId} %for update%`;
  return waitForQueries(db, pattern, requests);
}

/** The same for an applicant's row. */
export function waitUntilApplicantLockIsWanted(db: Database, applicantId: number): Promise<void> {
  return waitForQueries(db, `select%from \`applicants\`%\`id\` = ${applicantId} %for update`, 1);
}

/** Resolves once exactly this many other connections are running a query like the pattern. */
async function waitForQueries(db: Database, pattern: string, expected: number): Promise<void> {
  const countQueries = async () => {
    const { rows } = await sql<{ count: number }>`
      SELECT COUNT(*) AS count FROM information_schema.processlist
      WHERE info LIKE ${pattern} AND id <> CONNECTION_ID()
    `.execute(db);
    return rows[0]?.count;
  };
  await expect.poll(countQueries, { timeout: 10_000 }).toBe(expected);
}

/**
 * Resolves once a query in this database waits for a lock that another one holds. Only for a test
 * with a database of its own, because it doesn't look at which query that is.
 */
export async function waitUntilLockIsWanted(db: Database): Promise<void> {
  const countWaits = async () => {
    const { rows } = await sql<{ count: number }>`
      SELECT COUNT(*) AS count FROM performance_schema.data_lock_waits AS waits
      JOIN performance_schema.threads ON threads.thread_id = waits.requesting_thread_id
      WHERE threads.processlist_db = DATABASE()
    `.execute(db);
    return rows[0]?.count;
  };
  await expect.poll(countWaits, { timeout: 10_000 }).toBeGreaterThan(0);
}
