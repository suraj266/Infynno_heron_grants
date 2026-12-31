import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { pendingMigrations, runMigrations } from '../../src/infrastructure/migrations.js';
import { createMemoryLog } from '../support/memory-log.js';
import { openDatabase, openEmptyDatabase } from './support/resources.js';
import { testDatabaseConfig } from './support/settings.js';

// Every test creates all tables at least once. That takes seconds, but far longer on a busy
// computer, where MySQL waits for the disk after each of them.
vi.setConfig({ testTimeout: 120_000 });

const REAL_DIRECTORY = fileURLToPath(new URL('../../migrations/', import.meta.url));
const FIRST_FILE = '001_create_organisations.sql';
/** A file that tests add. The number keeps it last, however many real ones there will be. */
const EXTRA_FILE = '999_added_by_a_test.sql';

const realFiles = (await readdir(REAL_DIRECTORY))
  .filter((name) => name.endsWith('.sql'))
  .toSorted();

const { logger } = createMemoryLog();
let directory: string;

/** Each test works on a copy of the real files, so that it can change them. */
beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'heron-migrations-'));
  await cp(REAL_DIRECTORY, directory, { recursive: true });
});

afterEach(async () => {
  await rm(directory, { recursive: true });
});

async function countTables(db: Database): Promise<number | undefined> {
  const { rows } = await sql<{ count: number }>`
    SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = DATABASE()
  `.execute(db);
  return rows[0]?.count;
}

it('applies every file once, however often it runs', async () => {
  const db = await openEmptyDatabase('migrations_twice');
  expect(await pendingMigrations(db)).toEqual(realFiles);

  const applied = await runMigrations(db, logger);

  expect(applied).toEqual(realFiles);
  expect(await pendingMigrations(db)).toEqual([]);
  expect(await runMigrations(db, logger)).toEqual([]);
  // The 22 tables of the design, and the list of migrations itself.
  expect(await countTables(db)).toBe(23);
});

it('can be started several times at the same moment', async () => {
  const db = await openEmptyDatabase('migrations_parallel');
  const results = await Promise.all([1, 2, 3].map(() => runMigrations(db, logger)));
  // One of them does all the work, and the others wait for it.
  expect(results.toSorted((a, b) => a.length - b.length)).toEqual([[], [], realFiles]);
});

it('refuses to go on when an applied file was changed, and applies nothing more', async () => {
  const db = await openEmptyDatabase('migrations_changed');
  await runMigrations(db, logger, { directory });
  await writeFile(path.join(directory, FIRST_FILE), 'CREATE TABLE something_else (id INT)');
  await writeFile(path.join(directory, EXTRA_FILE), 'CREATE TABLE extra (id INT)');

  await expect(runMigrations(db, logger, { directory })).rejects.toThrow(
    `Migration ${FIRST_FILE} was changed after it had been applied`,
  );
  expect(await pendingMigrations(db, { directory })).toEqual([EXTRA_FILE]);

  // The failed run must have given its lock back. Its own connection could take the lock again
  // even if it hadn't, so another one has to try.
  const otherDb = openDatabase(testDatabaseConfig('migrations_changed'));
  expect(await runMigrations(otherDb, logger)).toEqual([]);
});

it('refuses to go on when an applied file is missing', async () => {
  const db = await openEmptyDatabase('migrations_missing');
  await runMigrations(db, logger, { directory });
  await rm(path.join(directory, FIRST_FILE));
  await expect(runMigrations(db, logger, { directory })).rejects.toThrow(
    `Migration ${FIRST_FILE} has been applied, but its file is missing`,
  );
});

it('does not mind Windows line endings', async () => {
  const db = await openEmptyDatabase('migrations_endings');
  await runMigrations(db, logger, { directory });
  const file = path.join(directory, FIRST_FILE);
  const text = await readFile(file, 'utf8');
  await writeFile(file, text.replaceAll('\r\n', '\n').replaceAll('\n', '\r\n'));
  expect(await runMigrations(db, logger, { directory })).toEqual([]);
});

it('continues after the last good file when one failed', async () => {
  const db = await openEmptyDatabase('migrations_failed');
  const file = path.join(directory, EXTRA_FILE);
  await writeFile(file, 'CREATE TABLE extra (id NOT_A_TYPE)');
  await expect(runMigrations(db, logger, { directory })).rejects.toThrow('NOT_A_TYPE');
  expect(await pendingMigrations(db, { directory })).toEqual([EXTRA_FILE]);

  await writeFile(file, 'CREATE TABLE extra (id INT)');
  expect(await runMigrations(db, logger, { directory })).toEqual([EXTRA_FILE]);
});

it('reports what went wrong when that also cost the connection', async () => {
  const db = await openEmptyDatabase('migrations_disconnected');
  await writeFile(path.join(directory, EXTRA_FILE), 'KILL CONNECTION_ID()');
  await expect(runMigrations(db, logger, { directory })).rejects.toThrow(
    'Query execution was interrupted',
  );
});
