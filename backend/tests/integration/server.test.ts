import { beforeAll, expect, it } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { waitUntilUserLockIsWanted } from './support/blocked-queries.js';
import { createTestUser } from './support/factories.js';
import { openDatabase } from './support/resources.js';
import { createTestApp, signIn, startTestServer } from './support/test-app.js';

let db: Database;

beforeAll(() => {
  db = openDatabase();
});

it('finishes open requests when it stops, and takes no new ones', async () => {
  const server = await startTestServer();
  const user = await createTestUser(db);
  const cookie = await signIn((await createTestApp()).app, user.email);

  // Holding the user's lock keeps the request open until this transaction ends.
  const { openRequest, stopped } = await db.transaction().execute(async (tx) => {
    await tx.selectFrom('users').select('id').where('id', '=', user.id).forUpdate().execute();
    const openRequest = fetch(`${server.origin}/api/me`, {
      method: 'PATCH',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ timezone: 'Asia/Kolkata' }),
    });
    await waitUntilUserLockIsWanted(db, user.id);
    const stopped = server.stop();
    await expect(fetch(`${server.origin}/health/live`)).rejects.toThrow();
    return { openRequest, stopped };
  });

  const response = await openRequest;
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ timezone: 'Asia/Kolkata' });
  await stopped;
  await expect.poll(() => server.redis.status).toBe('end');
});

it('does not wait for idle connections when it stops', async () => {
  const server = await startTestServer();
  // fetch keeps this connection open for a next request.
  await (await fetch(`${server.origin}/health/live`)).text();
  const startedAt = Date.now();
  await server.stop();
  expect(Date.now() - startedAt).toBeLessThan(2_000);
});
