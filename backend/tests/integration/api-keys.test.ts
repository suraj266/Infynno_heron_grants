import { createHash } from 'node:crypto';
import type { ApiKey, CreatedApiKey } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { createFakeClock } from '../support/fake-clock.js';
import { createTestApiKey } from './support/api-key-factories.js';
import { historyOfOrganisation } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { fieldsOf, refusalOf } from './support/responses.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
});

function createKey(cookie: string, body: object = { name: 'Applicant portal', access: 'read' }) {
  return request(app).post('/api/api-keys').set('Cookie', cookie).send(body);
}

async function listKeys(cookie: string): Promise<ApiKey[]> {
  const response = await request(app).get('/api/api-keys').set('Cookie', cookie);
  expect(response.status).toBe(200);
  return response.body as ApiKey[];
}

function revokeKey(cookie: string, id: number) {
  return request(app).delete(`/api/api-keys/${id}`).set('Cookie', cookie);
}

/** Uses a key as a partner does, and returns the status. */
async function useKey(key: string, target = app): Promise<number> {
  const response = await request(target)
    .get('/api/v1/rounds')
    .set('Authorization', `Bearer ${key}`);
  return response.status;
}

function savedKey(id: number) {
  return db.selectFrom('api_keys').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
}

describe('making a key', () => {
  it('shows the whole key once, and keeps only its hash', async () => {
    const admin = await signInNewUser(db, app, 'admin');

    const response = await createKey(admin.cookie, { name: ' Portal ', access: 'read_write' });

    expect(response.status).toBe(201);
    const { key, ...created } = response.body as CreatedApiKey;
    expect(key).toMatch(/^hg_[\w-]{43}$/);
    expect(created).toMatchObject({
      name: 'Portal',
      prefix: key.slice(0, 10),
      access: 'read_write',
      createdBy: admin.name,
      lastUsedAt: null,
      revokedAt: null,
    });
    expect((await savedKey(created.id)).key_hash).toEqual(
      createHash('sha256').update(key).digest(),
    );
    expect(await listKeys(admin.cookie)).toEqual([created]);

    const history = await historyOfOrganisation(db, admin.organisationId);
    expect(history).toMatchObject([
      {
        action: 'api_key.created',
        entity_id: created.id,
        changes: { name: { from: null, to: 'Portal' }, access: { from: null, to: 'read_write' } },
      },
    ]);
    expect(JSON.stringify(history)).not.toContain(created.prefix);
  });

  it('refuses a key without a name or with an access that does not exist', async () => {
    const { cookie } = await signInNewUser(db, app, 'admin');
    const response = await createKey(cookie, { name: ' ', access: 'everything' });
    expect(refusalOf(response)).toBe('422 validation_failed');
    expect(fieldsOf(response)).toEqual({
      name: 'Enter a name',
      access: 'Choose what the key may do',
    });
  });

  it('never writes the key to the log', async () => {
    const { app: target, log } = await createTestApp();
    const { key } = await createTestApiKey(db);
    expect(await useKey(key, target)).toBe(200);
    expect(await useKey(`${key}x`, target)).toBe(401);
    expect(log.entries().length).toBeGreaterThan(0);
    expect(JSON.stringify(log.entries())).not.toContain(key);
  });
});

it('lists the keys that work first, and in both groups the newest first', async () => {
  const { cookie, organisationId } = await signInNewUser(db, app, 'admin');
  const [oldest, revokedFirst, revokedLast, newest] = [
    await createTestApiKey(db, 'read', organisationId),
    await createTestApiKey(db, 'read', organisationId),
    await createTestApiKey(db, 'read', organisationId),
    await createTestApiKey(db, 'read', organisationId),
  ];
  await createTestApiKey(db);
  await revokeKey(cookie, revokedFirst.id);
  await revokeKey(cookie, revokedLast.id);

  const ids = (await listKeys(cookie)).map(({ id }) => id);
  expect(ids).toEqual([newest.id, oldest.id, revokedLast.id, revokedFirst.id]);
});

describe('revoking a key', () => {
  it('stops it from working at once, and is written down once', async () => {
    const { cookie, organisationId } = await signInNewUser(db, app, 'admin');
    const { id, key } = await createTestApiKey(db, 'read', organisationId);
    expect(await useKey(key)).toBe(200);

    expect((await revokeKey(cookie, id)).status).toBe(204);
    expect(await useKey(key)).toBe(401);
    expect((await revokeKey(cookie, id)).status).toBe(204);

    expect((await listKeys(cookie))[0]?.revokedAt).toEqual(expect.any(String));
    const history = await historyOfOrganisation(db, organisationId);
    expect(history.map(({ action }) => action)).toEqual(['api_key.revoked']);
  });

  it("does not reach another organisation's key", async () => {
    const { cookie } = await signInNewUser(db, app, 'admin');
    const { id, key } = await createTestApiKey(db);
    expect(refusalOf(await revokeKey(cookie, id))).toBe('404 not_found');
    expect(await useKey(key)).toBe(200);
  });
});

it('notes the last use of a key at most once a minute', async () => {
  const start = new Date('2026-12-30T09:00:00.000Z');
  const time = createFakeClock(start);
  const { app: target } = await createTestApp({ clock: time.clock });
  const { id, key } = await createTestApiKey(db);
  const useAfter = async (ms: number) => {
    time.advance(ms);
    expect(await useKey(key, target)).toBe(200);
  };
  // Nobody waits for the note, so it can come a moment after the answer.
  const expectLastUse = (expected: string) =>
    vi.waitFor(async () => {
      expect((await savedKey(id)).last_used_at?.toISOString()).toBe(expected);
    });

  await useAfter(0);
  await expectLastUse('2026-12-30T09:00:00.000Z');
  await useAfter(59_000);
  await useAfter(1_000);
  await expectLastUse('2026-12-30T09:01:00.000Z');
});

it('is only for Admins', async () => {
  const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
  const { id } = await createTestApiKey(db, 'read', organisationId);
  for (const response of [
    await request(app).get('/api/api-keys').set('Cookie', cookie),
    await createKey(cookie),
    await revokeKey(cookie, id),
  ]) {
    expect(refusalOf(response)).toBe('403 not_allowed');
  }
  expect((await savedKey(id)).revoked_at).toBeNull();
});
