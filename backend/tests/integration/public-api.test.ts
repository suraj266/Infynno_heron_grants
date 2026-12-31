import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { apiKeyAddressLimit } from '../../src/features/auth/guess-limits.js';
import { systemClock } from '../../src/infrastructure/clock.js';
import type { Database } from '../../src/infrastructure/database.js';
import { createRateLimiter } from '../../src/infrastructure/rate-limiter.js';
import type { PublicApplication, PublicApplicationList } from '../../src/public-api/schemas.js';
import { createMemoryStorage, type MemoryStorage } from '../support/memory-storage.js';
import { createTestApiKey, type TestApiKey } from './support/api-key-factories.js';
import { createTestApplication, SAMPLE_PDF } from './support/application-factories.js';
import { historyOfOrganisation } from './support/history.js';
import { newKeyPrefix, openDatabase, openRedis } from './support/resources.js';
import { errorOf, fieldsOf, refusalOf } from './support/responses.js';
import { createTestRound } from './support/round-factories.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

const OTHER_PDF = Buffer.concat([SAMPLE_PDF, Buffer.from('%another\n')]);

let db: Database;
let app: Express;
let storage: MemoryStorage;

beforeAll(async () => {
  db = openDatabase();
  storage = createMemoryStorage();
  ({ app } = await createTestApp({ storage }));
});

type Partner = Pick<TestApiKey, 'authorization'>;

function get({ authorization }: Partner, path: string, target = app) {
  return request(target).get(`/api/v1${path}`).set('Authorization', authorization);
}

/** Sends an application. `fields` are the text fields beside the file. */
function send({ authorization }: Partner, fields: Record<string, string>, file = SAMPLE_PDF) {
  return request(app)
    .post('/api/v1/applications')
    .set('Authorization', authorization)
    .field(fields)
    .attach('file', file, { filename: 'application.pdf' });
}

function pay({ authorization }: Partner, id: number, body: object) {
  return request(app)
    .post(`/api/v1/applications/${id}/payment`)
    .set('Authorization', authorization)
    .send(body);
}

async function listOf(partner: Partner, query = ''): Promise<PublicApplicationList> {
  const response = await get(partner, `/applications${query}`);
  expect(response.status).toBe(200);
  return response.body as PublicApplicationList;
}

/** The ids on every page, one page after the other. */
async function idsOnPages(partner: Partner, query: string): Promise<number[][]> {
  const pages: number[][] = [];
  let cursor: string | null = null;
  do {
    const page = await listOf(partner, cursor === null ? query : `${query}&cursor=${cursor}`);
    pages.push(page.data.map(({ id }) => id));
    cursor = page.next_cursor;
  } while (cursor !== null);
  return pages;
}

/** The names of the values that were refused. */
function namesOf(response: request.Response): string[] {
  return Object.keys(fieldsOf(response) as object);
}

function filesOf({ organisationId }: TestApiKey): string[] {
  const folder = `applications/${organisationId}/`;
  return [...storage.files.keys()].filter((key) => key.startsWith(folder));
}

describe('who gets in', () => {
  it('asks for a key, and takes neither a wrong one nor the cookie of a session', async () => {
    const { cookie } = await signInNewUser(db, app, 'admin');
    const { key } = await createTestApiKey(db);

    expect(refusalOf(await request(app).get('/api/v1/rounds'))).toBe('401 missing_api_key');
    expect(refusalOf(await request(app).get('/api/v1/rounds').set('Cookie', cookie))).toBe(
      '401 missing_api_key',
    );
    expect(refusalOf(await get({ authorization: `Bearer ${key}x` }, '/rounds'))).toBe(
      '401 invalid_api_key',
    );
  });

  it('does not let a key into the API of the web app', async () => {
    const { authorization } = await createTestApiKey(db, 'read_write');
    const response = await request(app)
      .get('/api/applications')
      .set('Authorization', authorization);
    expect(response.status).toBe(401);
    expect(refusalOf(await get({ authorization }, '/users'))).toBe('404 not_found');
  });

  it('lets a key that can only read change nothing', async () => {
    const reader = await createTestApiKey(db, 'read');
    const { id, roundId } = await createTestApplication(db, reader.organisationId, 'awarded');

    expect((await get(reader, `/applications/${id}`)).status).toBe(200);
    expect(refusalOf(await send(reader, { round_id: String(roundId) }))).toBe('403 not_allowed');
    expect(refusalOf(await pay(reader, id, { reference: 'PAY-1' }))).toBe('403 not_allowed');
    expect(filesOf(reader)).toEqual([]);
  });

  it('shows and changes nothing of another organisation', async () => {
    const partner = await createTestApiKey(db, 'read_write');
    const other = await createTestApiKey(db);
    const { id, roundId } = await createTestApplication(db, other.organisationId, 'awarded');

    expect(await listOf(partner)).toEqual({ data: [], next_cursor: null });
    expect((await get(partner, '/rounds')).body).toEqual({ data: [] });
    expect(refusalOf(await get(partner, `/applications/${id}`))).toBe('404 not_found');
    expect(refusalOf(await pay(partner, id, { reference: 'PAY-1' }))).toBe('404 not_found');
    expect(refusalOf(await send(partner, { round_id: String(roundId) }))).toBe(
      '422 validation_failed',
    );
    expect(filesOf(partner)).toEqual([]);
  });
});

describe('reading applications', () => {
  it('gives exactly the documented fields, the same in the list and alone', async () => {
    const partner = await createTestApiKey(db);
    const { id, roundId } = await createTestApplication(db, partner.organisationId, 'awarded', {
      external_reference: 'PORTAL-88',
      received_at: new Date('2026-12-01T09:00:00.000Z'),
      updated_at: new Date('2026-12-20T09:00:00.000Z'),
      amount_requested_minor: 2_400_000,
    });
    const expected: PublicApplication = {
      id,
      external_reference: 'PORTAL-88',
      round_id: roundId,
      state: 'awarded',
      late: false,
      received_at: '2026-12-01T09:00:00.000Z',
      updated_at: '2026-12-20T09:00:00.000Z',
      applicant_name: 'Test charity',
      project_title: 'A garden for everyone',
      programme: 'community',
      amount_requested: { minor: 2_400_000, currency: 'GBP' },
      final_score: '7.50',
      awarded_amount: { minor: 2_400_000, currency: 'GBP' },
    };

    expect((await get(partner, `/applications/${id}`)).body).toEqual(expected);
    expect(await listOf(partner)).toEqual({ data: [expected], next_cursor: null });
  });

  it('lists by the last change, page after page, also when several changed together', async () => {
    const partner = await createTestApiKey(db);
    const { organisationId } = partner;
    const { id: roundId } = await createTestRound(db, organisationId);
    const ids: Record<string, number> = {};
    for (const [name, day] of Object.entries({ c: '03', a1: '01', b: '02', a2: '01', a3: '01' })) {
      const application = await createTestApplication(db, organisationId, 'submitted', {
        round_id: roundId,
        updated_at: new Date(`2026-12-${day}T09:00:00.000Z`),
      });
      ids[name] = application.id;
    }

    expect(await idsOnPages(partner, '?limit=2')).toEqual([
      [ids.a1, ids.a2],
      [ids.a3, ids.b],
      [ids.c],
    ]);
  });

  it('filters by round, state and the time of the last change, which is included', async () => {
    const partner = await createTestApiKey(db);
    const { organisationId } = partner;
    const changedAt = (time: string) => ({ updated_at: new Date(time) });
    const early = await createTestApplication(
      db,
      organisationId,
      'scored',
      changedAt('2026-12-01T09:00:00.000Z'),
    );
    const late = await createTestApplication(
      db,
      organisationId,
      'submitted',
      changedAt('2026-12-02T09:00:00.000Z'),
    );

    for (const [query, expected] of [
      ['?state=scored', [early.id]],
      ['?state=declined', []],
      [`?round_id=${late.roundId}`, [late.id]],
      [`?round_id=${late.roundId}&state=scored`, []],
      ['?changed_since=2026-12-02T09:00:00Z', [late.id]],
      ['?changed_since=2026-12-02T10:00:00%2B01:00', [late.id]],
      ['?changed_since=2026-12-02T09:00:00.001Z', []],
      ['?changed_since=1970-01-01T00:00:00Z', [early.id, late.id]],
    ] as const) {
      const { data } = await listOf(partner, query);
      expect(
        data.map(({ id }) => id),
        query,
      ).toEqual(expected);
    }
  });

  it('refuses a filter it does not know or understand, instead of returning everything', async () => {
    const partner = await createTestApiKey(db);
    for (const [query, field] of [
      ['?status=scored', 'status'],
      ['?changedSince=2026-12-02T09:00:00Z', 'changedSince'],
      ['?changed_since=2026-12-02', 'changed_since'],
      ['?changed_since=0001-01-01T00:00:00Z', 'changed_since'],
      ['?state=open', 'state'],
      ['?state=scored&state=awarded', 'state'],
      ['?round_id=abc', 'round_id'],
      ['?limit=101', 'limit'],
      ['?cursor=nonsense', 'cursor'],
    ] as const) {
      const response = await get(partner, `/applications${query}`);
      expect(refusalOf(response), query).toBe('422 validation_failed');
      expect(namesOf(response), query).toEqual([field]);
    }
  });
});

describe('sending an application', () => {
  it('creates it, and the history shows which key did it', async () => {
    const partner = await createTestApiKey(db, 'read_write');
    const { id: roundId } = await createTestRound(db, partner.organisationId);

    const response = await send(partner, {
      round_id: String(roundId),
      external_reference: 'PORTAL-88',
    });

    expect(response.status).toBe(201);
    const application = response.body as PublicApplication;
    expect(application).toMatchObject({
      external_reference: 'PORTAL-88',
      round_id: roundId,
      state: 'submitted',
      applicant_name: null,
    });
    const address = response.get('Location') ?? '';
    expect(address).toBe(`/api/v1/applications/${application.id}`);
    expect((await get(partner, address.replace('/api/v1', ''))).body).toEqual(application);
    expect(await historyOfOrganisation(db, partner.organisationId)).toMatchObject([
      {
        action: 'application.uploaded',
        entity_id: application.id,
        actor_type: 'api_key',
        actor_user_id: null,
        actor_api_key_id: partner.id,
      },
    ]);
  });

  it('answers with the first one when the same is sent again, and stores nothing twice', async () => {
    const partner = await createTestApiKey(db, 'read_write');
    const { id } = await createTestRound(db, partner.organisationId);
    const fields = { round_id: String(id), external_reference: 'PORTAL-88' };
    const first = await send(partner, fields);

    const second = await send(partner, fields);

    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(filesOf(partner)).toHaveLength(1);
    expect(await historyOfOrganisation(db, partner.organisationId)).toHaveLength(1);
  });

  it('ends in one application when the same is sent many times at the same moment', async () => {
    const partner = await createTestApiKey(db, 'read_write');
    const { id } = await createTestRound(db, partner.organisationId);
    const fields = { round_id: String(id), external_reference: 'PORTAL-88' };

    const responses = await Promise.all(Array.from({ length: 6 }, () => send(partner, fields)));

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 200, 200, 200, 200, 201]);
    expect((await listOf(partner)).data).toHaveLength(1);
    expect(filesOf(partner)).toHaveLength(1);
  });

  it('refuses a reference that belongs to another file or round', async () => {
    const partner = await createTestApiKey(db, 'read_write');
    const [first, second] = [
      await createTestRound(db, partner.organisationId, { name: 'First' }),
      await createTestRound(db, partner.organisationId, { name: 'Second' }),
    ];
    const fields = { round_id: String(first.id), external_reference: 'PORTAL-88' };
    await send(partner, fields);

    expect(refusalOf(await send(partner, fields, OTHER_PDF))).toBe('409 external_reference_used');
    expect(refusalOf(await send(partner, { ...fields, round_id: String(second.id) }))).toBe(
      '409 external_reference_used',
    );
    expect(filesOf(partner)).toHaveLength(1);
  });

  it('lets two organisations use the same reference', async () => {
    for (const partner of [
      await createTestApiKey(db, 'read_write'),
      await createTestApiKey(db, 'read_write'),
    ]) {
      const { id } = await createTestRound(db, partner.organisationId);
      const fields = { round_id: String(id), external_reference: 'PORTAL-88' };
      expect((await send(partner, fields)).status).toBe(201);
    }
  });

  it('names what is wrong as the partner wrote it', async () => {
    const partner = await createTestApiKey(db, 'read_write');
    const { id } = await createTestRound(db, partner.organisationId);
    for (const [fields, wrong] of [
      [{ round_id: '999999999' }, 'round_id'],
      [{ round_id: String(id), external_ref: 'PORTAL-88' }, 'external_ref'],
      [{ round_id: String(id), external_reference: ' ' }, 'external_reference'],
    ] as const) {
      const response = await send(partner, fields);
      expect(refusalOf(response)).toBe('422 validation_failed');
      expect(namesOf(response)).toEqual([wrong]);
    }
    expect(filesOf(partner)).toEqual([]);
  });
});

describe('recording a payment', () => {
  it('moves the application to Disbursed, and can be repeated', async () => {
    const partner = await createTestApiKey(db, 'read_write');
    const { id } = await createTestApplication(db, partner.organisationId, 'awarded');

    const paid = await pay(partner, id, { reference: 'PAY-1042' });
    expect(paid.status).toBe(200);
    expect(paid.body).toMatchObject({ id, state: 'disbursed' });
    const repeated = await pay(partner, id, { reference: 'PAY-1042' });
    expect([repeated.status, repeated.body]).toEqual([200, paid.body]);
    expect(refusalOf(await pay(partner, id, { reference: 'PAY-9' }))).toBe('409 already_paid');

    expect(await historyOfOrganisation(db, partner.organisationId)).toMatchObject([
      { action: 'application.status_changed', actor_type: 'api_key', actor_api_key_id: partner.id },
    ]);
  });

  it('refuses an application that is not Awarded, and values it does not know', async () => {
    const partner = await createTestApiKey(db, 'read_write');
    const { id } = await createTestApplication(db, partner.organisationId, 'scored');
    expect(refusalOf(await pay(partner, id, { reference: 'PAY-1' }))).toBe('409 wrong_state');
    expect(fieldsOf(await pay(partner, id, { reference: 'PAY-1', amount: 5 }))).toEqual({
      amount: 'There is no field with this name',
    });
  });
});

it('lists the rounds with what a partner needs to choose one', async () => {
  const partner = await createTestApiKey(db);
  const { id } = await createTestRound(db, partner.organisationId, {
    name: 'Spring 2026',
    closesOn: '2026-03-31',
  });
  expect((await get(partner, '/rounds')).body).toEqual({
    data: [
      {
        id,
        name: 'Spring 2026',
        currency: 'GBP',
        closes_at: '2026-03-31T16:00:00.000Z',
        closed: true,
      },
    ],
  });
});

describe('the limit of requests', () => {
  function limitsOf(response: request.Response) {
    return [response.get('RateLimit-Limit'), response.get('RateLimit-Remaining')];
  }

  it('is counted for each key by both copies together, also for refused requests', async () => {
    const keyPrefix = newKeyPrefix();
    const config = { apiRequestsPerMinute: 3 };
    const [first, second] = [
      await createTestApp({ config, redis: await openRedis(keyPrefix) }),
      await createTestApp({ config, redis: await openRedis(keyPrefix) }),
    ];
    const partner = await createTestApiKey(db);

    expect(limitsOf(await get(partner, '/rounds', first.app))).toEqual(['3', '2']);
    expect(limitsOf(await get(partner, '/applications/999999999', second.app))).toEqual(['3', '1']);
    expect(limitsOf(await get(partner, '/applications?typo=1', first.app))).toEqual(['3', '0']);

    const refused = await get(partner, '/rounds', second.app);
    expect(refusalOf(refused)).toBe('429 rate_limit_exceeded');
    expect(limitsOf(refused)).toEqual(['3', '0']);
    const seconds = Number(refused.get('Retry-After'));
    expect(seconds).toBeGreaterThan(0);
    expect(seconds).toBeLessThanOrEqual(60);
    expect(refused.get('RateLimit-Reset')).toBe(String(seconds));

    const other = await createTestApiKey(db);
    expect((await get(other, '/rounds', first.app)).status).toBe(200);
  });

  it('comes before the file is read', async () => {
    const { app: target } = await createTestApp({ config: { apiRequestsPerMinute: 1 } });
    const { authorization } = await createTestApiKey(db, 'read_write');
    await get({ authorization }, '/rounds', target);

    // This form ends in the middle, which whoever reads it would notice.
    const response = await request(target)
      .post('/api/v1/applications')
      .set('Authorization', authorization)
      .set('Content-Type', 'multipart/form-data; boundary=x')
      .send('--x');
    expect(refusalOf(response)).toBe('429 rate_limit_exceeded');
  });

  it('also ends guessing keys from one address, where even the right key has to wait', async () => {
    const { app: target, redis } = await createTestApp();
    const { authorization } = await createTestApiKey(db);
    const limit = apiKeyAddressLimit('203.0.113.7');
    const limiter = createRateLimiter(redis, systemClock);
    for (let failure = 1; failure < limit.max; failure += 1) await limiter.take([limit]);
    const askFrom = (address: string, header: string) =>
      get({ authorization: header }, '/rounds', target).set('X-Forwarded-For', address);

    expect((await askFrom('203.0.113.7', authorization)).status).toBe(200);
    expect((await askFrom('203.0.113.7', 'Bearer hg_wrong')).status).toBe(401);
    const refused = await askFrom('203.0.113.7', authorization);
    expect(refusalOf(refused)).toBe('429 too_many_attempts');
    expect(Number(refused.get('Retry-After'))).toBeGreaterThan(0);
    expect((await askFrom('203.0.113.8', authorization)).status).toBe(200);
  });
});

it('hides what went wrong on our side, and gives the id to ask about', async () => {
  const partner = await createTestApiKey(db);
  const response = await get(partner, '/applications/999999999');
  expect(errorOf(response).request_id).toBe(response.get('X-Request-Id'));
});
