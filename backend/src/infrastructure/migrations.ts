import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'kysely';
import type { Database } from './database.js';
import type { Logger } from './logger.js';

/** `src` and `dist` have the same depth, so this finds backend/migrations from both. */
const MIGRATIONS_DIRECTORY = fileURLToPath(new URL('../../migrations/', import.meta.url));

const FILE_NAME = /^\d{3}_\w+\.sql$/;
const LOCK_WAIT_SECONDS = 60;

interface MigrationOptions {
  /** Where the files are. Only tests use another folder. */
  directory?: string;
}

/**
 * Brings the database up to date by running the migration files that haven't run yet, in order.
 * Returns their names.
 *
 * Several runners may start at once: a lock in MySQL lets one work while the others wait, and
 * then find nothing left to do. MySQL can't roll back a schema change, so each file holds one
 * statement and is recorded as soon as it has run.
 */
export async function runMigrations(
  db: Database,
  logger: Logger,
  { directory = MIGRATIONS_DIRECTORY }: MigrationOptions = {},
): Promise<string[]> {
  const files = await readMigrationFiles(directory);

  // The lock belongs to a connection, so everything has to happen on the same one.
  return db.connection().execute(async (connection) => {
    await takeLock(connection);
    try {
      await sql`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          name        VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
          checksum    CHAR(64)     CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
          applied_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          PRIMARY KEY (name)
        ) ENGINE = InnoDB`.execute(connection);

      const applied = await connection.selectFrom('schema_migrations').selectAll().execute();
      for (const { name, checksum } of applied) {
        const file = files.find((candidate) => candidate.name === name);
        if (!file) throw new Error(`Migration ${name} has been applied, but its file is missing`);
        if (file.checksum !== checksum) {
          throw new Error(`Migration ${name} was changed after it had been applied`);
        }
      }

      const appliedNames = new Set(applied.map(({ name }) => name));
      const pending = files.filter(({ name }) => !appliedNames.has(name));
      for (const { name, checksum, statement } of pending) {
        await sql.raw(statement).execute(connection);
        await connection.insertInto('schema_migrations').values({ name, checksum }).execute();
        logger.info({ migration: name }, 'Migration applied');
      }
      return pending.map(({ name }) => name);
    } finally {
      // This fails only if the connection was lost, and then MySQL has already released the lock.
      // The error would hide the one that tells what went wrong.
      await sql`SELECT RELEASE_LOCK(${lockName})`.execute(connection).catch(() => undefined);
    }
  });
}

/** The names of the migration files that this database doesn't have yet. */
export async function pendingMigrations(
  db: Database,
  { directory = MIGRATIONS_DIRECTORY, signal }: MigrationOptions & { signal?: AbortSignal } = {},
): Promise<string[]> {
  const names = await listMigrationFiles(directory);
  const applied = await appliedMigrationNames(db, signal);
  return names.filter((name) => !applied.has(name));
}

async function appliedMigrationNames(db: Database, signal?: AbortSignal): Promise<Set<string>> {
  try {
    const rows = await db.selectFrom('schema_migrations').select('name').execute({ signal });
    return new Set(rows.map(({ name }) => name));
  } catch (error) {
    // Before the first run the table doesn't exist, so nothing has been applied.
    if (error instanceof Error && 'code' in error && error.code === 'ER_NO_SUCH_TABLE') {
      return new Set();
    }
    throw error;
  }
}

/** Named locks are shared by the whole server, so the name includes the database. */
const lockName = sql`CONCAT('migrations:', DATABASE())`;

async function takeLock(connection: Database): Promise<void> {
  const { rows } = await sql<{ taken: number | null }>`
    SELECT GET_LOCK(${lockName}, ${LOCK_WAIT_SECONDS}) AS taken`.execute(connection);
  if (rows[0]?.taken !== 1) {
    throw new Error(`Other migrations were still running after ${LOCK_WAIT_SECONDS} seconds`);
  }
}

async function listMigrationFiles(directory: string): Promise<string[]> {
  return (await readdir(directory)).filter((name) => FILE_NAME.test(name)).sort();
}

async function readMigrationFiles(directory: string) {
  const names = await listMigrationFiles(directory);
  return Promise.all(
    names.map(async (name) => {
      const statement = await readFile(path.join(directory, name), 'utf8');
      // Git may give the same file Windows line endings, and that isn't a change.
      const checksum = createHash('sha256')
        .update(statement.replaceAll('\r\n', '\n'))
        .digest('hex');
      return { name, checksum, statement };
    }),
  );
}
