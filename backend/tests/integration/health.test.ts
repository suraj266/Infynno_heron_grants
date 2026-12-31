import { sql } from 'kysely';
import request from 'supertest';
import { expect, it } from 'vitest';
import { migrateQuietly } from './support/databases.js';
import {
  openEmptyDatabase,
  openUnreachableDatabase,
  openUnreachableRedis,
} from './support/resources.js';
import { createTestApp } from './support/test-app.js';

it('is ready when the database answers and all migrations have run', async () => {
  const { app } = await createTestApp();
  const response = await request(app).get('/health/ready');
  expect(response.status).toBe(200);
  expect(response.body).toEqual({ status: 'ok', database: 'ok', redis: 'ok' });
});

it('stays ready without Redis, but reports it', async () => {
  const { app } = await createTestApp({ redis: openUnreachableRedis() });
  const response = await request(app).get('/health/ready');
  expect(response.status).toBe(200);
  expect(response.body).toEqual({ status: 'ok', database: 'ok', redis: 'unavailable' });
});

it('is not ready until every migration has run', async () => {
  const db = await openEmptyDatabase('readiness');
  const { app } = await createTestApp({ db });
  const pending = { status: 'not_ready', database: 'migrations_pending', redis: 'ok' };

  const beforeFirst = await request(app).get('/health/ready');
  expect(beforeFirst.status).toBe(503);
  expect(beforeFirst.body).toEqual(pending);

  await migrateQuietly(db);
  expect((await request(app).get('/health/ready')).status).toBe(200);

  await sql`DELETE FROM schema_migrations ORDER BY name DESC LIMIT 1`.execute(db);
  const withoutLast = await request(app).get('/health/ready');
  expect(withoutLast.status).toBe(503);
  expect(withoutLast.body).toEqual(pending);
});

it('is alive but not ready when the database cannot be reached', async () => {
  const { app } = await createTestApp({ db: openUnreachableDatabase() });
  const response = await request(app).get('/health/ready');
  expect(response.status).toBe(503);
  expect(response.body).toMatchObject({ status: 'not_ready', database: 'unavailable' });
  expect((await request(app).get('/health/live')).status).toBe(200);
});

it('is alive but not ready while shutting down', async () => {
  const { app } = await createTestApp({ isShuttingDown: () => true });
  const response = await request(app).get('/health/ready');
  expect(response.status).toBe(503);
  expect(response.body).toMatchObject({ status: 'shutting_down' });
  expect((await request(app).get('/health/live')).status).toBe(200);
});
