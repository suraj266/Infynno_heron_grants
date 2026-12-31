import { randomBytes } from 'node:crypto';
import { beforeAll, expect, it } from 'vitest';
import { cleanUpSessions } from '../../src/features/auth/session-cleanup.js';
import type { Database, Transaction } from '../../src/infrastructure/database.js';
import { createFakeClock } from '../support/fake-clock.js';
import { createMemoryLog } from '../support/memory-log.js';
import { waitUntilLockIsWanted } from './support/blocked-queries.js';
import { createTestUser, type TestUser } from './support/factories.js';
import { openOwnDatabase } from './support/resources.js';

/** The clean-up covers all organisations, so it would also find the sessions of other tests. */
let db: Database;

beforeAll(async () => {
  db = await openOwnDatabase('session_cleanup');
});

function newSession(user: TestUser, expiresAt: number) {
  return {
    token_hash: randomBytes(32),
    org_id: user.organisationId,
    user_id: user.id,
    expires_at: new Date(expiresAt),
  };
}

function deleteSessions(tx: Transaction, sessions: { token_hash: Buffer }[]) {
  const hashes = sessions.map(({ token_hash }) => token_hash);
  return tx.deleteFrom('sessions').where('token_hash', 'in', hashes).execute();
}

it('deletes every expired session, also when they need more than one batch', async () => {
  const { clock } = createFakeClock();
  const user = await createTestUser(db);
  const now = clock().getTime();
  const valid = newSession(user, now + 1);
  const expired = Array.from({ length: 1_001 }, (_, index) => newSession(user, now - index));
  await db
    .insertInto('sessions')
    .values([...expired, valid])
    .execute();
  const log = createMemoryLog();

  await cleanUpSessions(db, clock, log.logger);

  const left = await db.selectFrom('sessions').select('token_hash').execute();
  expect(left).toEqual([{ token_hash: valid.token_hash }]);
  expect(log.entries()).toMatchObject([{ deleted: 1_001 }]);
});

it('tries a batch again that lost a deadlock against another change', async () => {
  const { clock } = createFakeClock();
  const user = await createTestUser(db);
  const now = clock().getTime();
  // First in every index, so that the clean-up comes to it first, however MySQL reads the table.
  const oldest = { ...newSession(user, now - 60_000), token_hash: Buffer.alloc(32) };
  const others = Array.from({ length: 10 }, (_, index) => newSession(user, now - index));
  await db
    .insertInto('sessions')
    .values([oldest, ...others])
    .execute();

  const cleanup = await db.transaction().execute(async (tx) => {
    // The clean-up starts with the oldest and then waits for the others, which we have locked.
    // MySQL ends the transaction that has changed the fewest rows, so that is the clean-up's.
    await deleteSessions(tx, others);
    const finished = cleanUpSessions(db, clock, createMemoryLog().logger);
    await waitUntilLockIsWanted(db);
    await deleteSessions(tx, [oldest]);
    // In an object, because the transaction would wait for the promise itself before it commits.
    return { finished };
  });
  await cleanup.finished;

  const left = await db
    .selectFrom('sessions')
    .select('token_hash')
    .where('user_id', '=', user.id)
    .execute();
  expect(left).toEqual([]);
});
