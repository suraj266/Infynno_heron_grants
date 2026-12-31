import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestUser } from './support/factories.js';
import { openDatabase, openEmptyDatabase } from './support/resources.js';
import { errorOf } from './support/responses.js';
import { createTestApp, getSession, signIn } from './support/test-app.js';

const HOST = 'heron.example:8080';

let app: Express;

beforeAll(async () => {
  ({ app } = await createTestApp({ config: { instanceName: 'api-7' } }));
});

describe('a request that changes data', () => {
  const signOut = (headers: Record<string, string>) =>
    request(app)
      .delete('/api/session')
      .set({ Host: HOST, ...headers });

  it.each([
    ['our own origin', { Origin: `http://${HOST}` }],
    ['our own origin behind HTTPS', { Origin: `https://${HOST}` }],
    ['our own page, without an origin', { 'Sec-Fetch-Site': 'same-origin' }],
    ['the address bar', { 'Sec-Fetch-Site': 'none' }],
    ['a tool such as curl', {}],
  ])('is accepted from %s', async (_name, headers) => {
    expect((await signOut(headers)).status).toBe(204);
  });

  it.each([
    ['another website', { Origin: 'https://evil.example' }],
    ['another port', { Origin: 'http://heron.example:9090' }],
    ['a subdomain', { Origin: `http://other.${HOST}` }],
    ['a hidden origin', { Origin: 'null' }],
    [
      'another website, whatever Sec-Fetch-Site says',
      {
        Origin: 'https://evil.example',
        'Sec-Fetch-Site': 'same-origin',
      },
    ],
    ['another website, without an origin', { 'Sec-Fetch-Site': 'cross-site' }],
    ['a subdomain, without an origin', { 'Sec-Fetch-Site': 'same-site' }],
  ])('is refused from %s', async (_name, headers) => {
    const response = await signOut(headers);
    expect(response.status).toBe(403);
    expect(errorOf(response).code).toBe('foreign_origin');
  });
});

it('lets other origins read, because the browser keeps the answer from them', async () => {
  const response = await request(app).get('/api/session').set('Origin', 'https://evil.example');
  expect(response.status).toBe(401);
  expect(response.get('Access-Control-Allow-Origin')).toBeUndefined();
});

describe('an error', () => {
  it('has a code, a message and the id of the request', async () => {
    const response = await request(app).get('/api/session');
    expect(response.type).toBe('application/json');
    expect(response.body).toEqual({
      error: {
        code: 'not_signed_in',
        message: 'Sign in to continue',
        request_id: response.get('X-Request-Id'),
      },
    });
  });

  it('is 400 for a body that is not JSON', async () => {
    const response = await request(app)
      .post('/api/session')
      .type('application/json')
      .send('{"email":');
    expect(response.status).toBe(400);
    expect(errorOf(response).code).toBe('malformed_request');
  });

  it('is 413 for a body that is too large', async () => {
    const response = await request(app)
      .post('/api/session')
      .send({ email: 'x'.repeat(200_000) });
    expect(response.status).toBe(413);
    expect(errorOf(response).code).toBe('too_large');
  });

  it('is 422 for a body without values', async () => {
    const response = await request(app).post('/api/session');
    expect(response.status).toBe(422);
    expect(errorOf(response).details).toEqual({
      fields: { email: 'This value is required', password: 'This value is required' },
    });
  });

  it.each(['/api/unknown', '/api', '/unknown'])(
    'is 404 for %s, which does not exist',
    async (path) => {
      const response = await request(app).get(path);
      expect(response.status).toBe(404);
      expect(errorOf(response).code).toBe('not_found');
    },
  );

  it('gives nothing away when it is unexpected, and is logged with the request id', async () => {
    // Without its tables, every query fails.
    const broken = await createTestApp({ db: await openEmptyDatabase('without_tables') });

    const response = await getSession(broken.app, 'heron_session=anything');

    expect(response.status).toBe(500);
    expect(errorOf(response)).toEqual({
      code: 'internal_error',
      message: 'Something went wrong on our side. Please try again.',
      request_id: response.get('X-Request-Id'),
    });
    const [failure, summary] = broken.log.entries().slice(-2);
    expect(failure).toMatchObject({
      level: 'error',
      requestId: response.get('X-Request-Id'),
      err: { code: 'ER_NO_SUCH_TABLE' },
    });
    // The statement holds the values that were sent, so it must not be in the log.
    expect(failure?.err).not.toHaveProperty('sql');
    expect(summary).toMatchObject({ level: 'error', status: 500 });
  });
});

it('sends headers that prevent caching and guessing, and names the copy that answered', async () => {
  const response = await request(app).get('/api/session');
  expect(response.headers).toMatchObject({
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-served-by': 'api-7',
  });
  expect(response.headers).not.toHaveProperty('x-powered-by');
});

it('logs who asked for what, without the query or the cookie', async () => {
  const api = await createTestApp();
  const user = await createTestUser(openDatabase(), 'admin');
  const cookie = await signIn(api.app, user.email);

  const response = await request(api.app)
    .get('/api/session?search=confidential')
    .set('Cookie', cookie);

  const entry = api.log.entries().at(-1);
  expect(entry).toMatchObject({
    level: 'info',
    instance: 'test',
    requestId: response.get('X-Request-Id'),
    method: 'GET',
    path: '/api/session',
    status: 200,
    durationMs: expect.any(Number) as number,
    userId: user.id,
    organisationId: user.organisationId,
  });
  const everything = JSON.stringify(api.log.entries());
  expect(everything).not.toContain('confidential');
  expect(everything).not.toContain(cookie.split('=')[1]);
});
