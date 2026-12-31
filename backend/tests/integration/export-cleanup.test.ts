import { beforeAll, expect, it } from 'vitest';
import { cleanUpExports } from '../../src/features/exports/export-cleanup.js';
import { insertedId, type Database } from '../../src/infrastructure/database.js';
import { createFakeClock } from '../support/fake-clock.js';
import { createMemoryLog } from '../support/memory-log.js';
import { createMemoryStorage } from '../support/memory-storage.js';
import { createTestUser, type TestUser } from './support/factories.js';
import { openOwnDatabase } from './support/resources.js';

/** The clean-up covers all organisations, so it would also find the exports of other tests. */
let db: Database;
let user: TestUser;

const { clock } = createFakeClock();

beforeAll(async () => {
  db = await openOwnDatabase('export_cleanup');
  user = await createTestUser(db);
});

/** Adds an export that expires at this moment. Without a file, it failed before it had one. */
async function addExport(expiresAt: number | null, storageKey: string | null): Promise<number> {
  const result = await db
    .insertInto('exports')
    .values({
      org_id: user.organisationId,
      requested_by_user_id: user.id,
      filters: '{}',
      status: storageKey === null ? 'failed' : 'ready',
      storage_key: storageKey,
      expires_at: expiresAt === null ? null : new Date(expiresAt),
    })
    .executeTakeFirstOrThrow();
  return insertedId(result);
}

async function remainingIds(): Promise<number[]> {
  const rows = await db.selectFrom('exports').select('id').orderBy('id').execute();
  return rows.map(({ id }) => id);
}

it('deletes expired exports with their files, also when two workers do it at once', async () => {
  const now = clock().getTime();
  const storage = createMemoryStorage();
  for (const key of ['old.csv', 'new.csv']) await storage.save(key, Buffer.from('ID'), 'text/csv');
  await addExport(now, 'old.csv');
  await addExport(now - 1, null);
  const kept = [await addExport(now + 1, 'new.csv'), await addExport(null, null)];
  const { logger } = createMemoryLog();

  await Promise.all([1, 2].map(() => cleanUpExports({ db, storage, clock, logger })));

  expect(await remainingIds()).toEqual(kept);
  expect([...storage.files.keys()]).toEqual(['new.csv']);
});

it('keeps an export whose file could not be removed, so that the next run finds it', async () => {
  const before = await remainingIds();
  const id = await addExport(clock().getTime(), 'stuck.csv');
  const storage = {
    ...createMemoryStorage(),
    remove: () => Promise.reject(new Error('The storage is away')),
  };
  const { logger } = createMemoryLog();

  await expect(cleanUpExports({ db, storage, clock, logger })).rejects.toThrow('away');

  expect(await remainingIds()).toEqual([...before, id]);
});
