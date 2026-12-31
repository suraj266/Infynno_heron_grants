import type { Express, Router } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Database } from '../../src/infrastructure/database.js';
import { createOpenApiDocument } from '../../src/public-api/openapi.js';
import { publicApiRoutes } from '../../src/public-api/public-api.routes.js';
import { createServices } from '../../src/services.js';
import { createMemoryLog } from '../support/memory-log.js';
import { createMemoryStorage } from '../support/memory-storage.js';
import { createTestApiKey } from './support/api-key-factories.js';
import { createTestApplication, SAMPLE_PDF } from './support/application-factories.js';
import { openDatabase, openRedis } from './support/resources.js';
import { createTestApp, TEST_CONFIG } from './support/test-app.js';

/** The parts of the description that these tests look into. */
interface Operation {
  responses: Record<string, Described>;
}
interface Described {
  $ref?: string;
  content?: Record<string, { schema: { $ref: string } }>;
}

let db: Database;
let app: Express;

const description = createOpenApiDocument();
const paths = description.paths as unknown as Record<string, Record<string, Operation>>;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
});

/** What the router really answers to, such as "GET /applications/{id}". */
function routesOf(router: Router): string[] {
  return router.stack.flatMap(({ route }) =>
    route
      ? route.stack.map(
          ({ method }) => `${method.toUpperCase()} ${route.path.replaceAll(/:(\w+)/g, '{$1}')}`,
        )
      : [],
  );
}

/** Follows a reference inside the description. */
function resolve(reference: string): unknown {
  return reference
    .slice('#/'.length)
    .split('/')
    .reduce<unknown>((part, name) => (part as Record<string, unknown>)[name], description);
}

/** Checks an answer against the schema that the description has for it. */
function expectDescribed(operation: Operation | undefined, response: request.Response): void {
  const found = operation?.responses[response.status];
  const described = found?.$ref ? (resolve(found.$ref) as Described) : found;
  const schema = described?.content?.['application/json']?.schema;
  if (!schema) throw new Error(`There is no answer with status ${response.status}`);

  // Zod looks for shared schemas where a JSON Schema has them, and OpenAPI has them elsewhere.
  const inJsonSchema = (part: unknown) =>
    JSON.parse(
      JSON.stringify(part).replaceAll('#/components/schemas/', '#/$defs/'),
    ) as z.core.JSONSchema.JSONSchema;
  const checker = z.fromJSONSchema({
    ...inJsonSchema(schema),
    $defs: inJsonSchema(description.components.schemas) as z.core.JSONSchema.JSONSchema['$defs'],
  });
  expect(checker.safeParse(response.body).error).toBeUndefined();
}

describe('the description', () => {
  it('has every route of the public API, and no other', async () => {
    const services = createServices({
      config: TEST_CONFIG,
      db,
      redis: await openRedis(),
      storage: createMemoryStorage(),
      logger: createMemoryLog().logger,
      clock: () => new Date(),
    });
    const described = Object.entries(paths).flatMap(([path, operations]) =>
      Object.keys(operations).map((method) => `${method.toUpperCase()} ${path}`),
    );
    const real = routesOf(publicApiRoutes(services)).filter(
      (route) => route !== 'GET /openapi.json',
    );
    expect(described.sort()).toEqual([...new Set(real)].sort());
  });

  it('can be read without a key, and all its references lead somewhere', async () => {
    const response = await request(app).get('/api/v1/openapi.json');
    expect(response.status).toBe(200);
    expect(response.body).toEqual(JSON.parse(JSON.stringify(description)));

    const references = [...response.text.matchAll(/"\$ref":"([^"]+)"/g)].map(([, to]) => to ?? '');
    expect(references.length).toBeGreaterThan(0);
    for (const reference of new Set(references)) {
      expect(resolve(reference), reference).toBeDefined();
    }
  });

  it('matches the real answers', async () => {
    const { authorization, organisationId } = await createTestApiKey(db, 'read_write');
    const { id, roundId } = await createTestApplication(db, organisationId, 'awarded');
    const call = (method: 'get' | 'post', path: string) =>
      request(app)[method](`/api/v1${path}`).set('Authorization', authorization);
    const send = () =>
      call('post', '/applications')
        .field({ round_id: String(roundId), external_reference: 'PORTAL-88' })
        .attach('file', SAMPLE_PDF, { filename: 'application.pdf' });

    const applications = paths['/applications'];
    const application = paths['/applications/{id}'];
    const payment = paths['/applications/{id}/payment'];
    for (const [operation, response, status] of [
      [applications?.get, await call('get', '/applications'), 200],
      [applications?.get, await call('get', '/applications?typo=1'), 422],
      [applications?.get, await request(app).get('/api/v1/applications'), 401],
      [applications?.post, await send(), 201],
      [applications?.post, await send(), 200],
      [application?.get, await call('get', `/applications/${id}`), 200],
      [application?.get, await call('get', '/applications/999999999'), 404],
      [payment?.post, await call('post', `/applications/${id}/payment`).send({}), 422],
      [
        payment?.post,
        await call('post', `/applications/${id}/payment`).send({ reference: 'PAY-1' }),
        200,
      ],
      [
        payment?.post,
        await call('post', `/applications/${id}/payment`).send({ reference: 'PAY-2' }),
        409,
      ],
      [paths['/rounds']?.get, await call('get', '/rounds'), 200],
    ] as const) {
      expect(response.status).toBe(status);
      expectDescribed(operation, response);
    }
  });
});

describe('the page to read it on', () => {
  it.each(['/api/docs', '/api/docs/'])('opens at %s, with everything from here', async (path) => {
    const page = await request(app).get(path);
    expect(page.status).toBe(200);
    expect(page.type).toBe('text/html');
    expect(page.text).not.toMatch(/https?:/);

    const files = [...page.text.matchAll(/(?:src|href)="([^"]+)"/g)].map(([, file]) => file ?? '');
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect((await request(app).get(file)).status, file).toBe(200);
  });

  it('allows the browser to talk only to this server, because people paste keys into it', async () => {
    const policy = (await request(app).get('/api/docs')).get('Content-Security-Policy');
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("connect-src 'self'");
    expect(policy).not.toMatch(/https?:|\*/);
  });
});
