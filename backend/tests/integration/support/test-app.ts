import type { Express } from 'express';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { expect } from 'vitest';
import { createApp, type AppDependencies } from '../../../src/app.js';
import { systemClock } from '../../../src/infrastructure/clock.js';
import { createDatabase, type Database } from '../../../src/infrastructure/database.js';
import { startServer, type RunningServer } from '../../../src/server.js';
import { createServices, type ServiceDependencies } from '../../../src/services.js';
import { createMemoryLog, type MemoryLog } from '../../support/memory-log.js';
import { createMemoryStorage } from '../../support/memory-storage.js';
import { createTestUser, TEST_PASSWORD, type TestUser } from './factories.js';
import { newKeyPrefix, openDatabase, openRedis } from './resources.js';
import { testDatabaseConfig } from './settings.js';

/** Encrypts bank accounts in tests. Not a secret. */
export const TEST_ENCRYPTION_KEYS = [{ id: 'test', key: Buffer.alloc(32, 't') }];

type TestConfig = ServiceDependencies['config'] & AppDependencies['config'];

/** What an API copy in a test is set up with, unless the test chooses otherwise. */
export const TEST_CONFIG: TestConfig = {
  instanceName: 'api-test',
  cookieSecure: false,
  sessionHours: 12,
  apiRequestsPerMinute: 1_000,
  encryptionKeys: TEST_ENCRYPTION_KEYS,
  webhookAllowedHosts: [],
  trustedProxyHops: 1,
};

interface TestAppOptions
  extends
    Partial<Omit<ServiceDependencies, 'logger' | 'config'>>,
    Partial<Pick<AppDependencies, 'isShuttingDown'>> {
  config?: Partial<TestConfig>;
}

/** One copy of the API, as it would run in its own container. */
export interface TestApp {
  app: Express;
  redis: Redis;
  log: MemoryLog;
}

/**
 * Builds one copy of the API with its own connections. Copies built with the same Redis prefix
 * belong together, like api-1 and api-2.
 */
export async function createTestApp({
  redis,
  config,
  ...overrides
}: TestAppOptions = {}): Promise<TestApp> {
  const log = createMemoryLog();
  const dependencies = {
    config: { ...TEST_CONFIG, ...config },
    db: overrides.db ?? openDatabase(),
    redis: redis ?? (await openRedis()),
    storage: overrides.storage ?? createMemoryStorage(),
    logger: log.logger,
    clock: overrides.clock ?? systemClock,
  };
  const app = createApp({
    ...dependencies,
    services: createServices(dependencies),
    isShuttingDown: overrides.isShuttingDown ?? (() => false),
  });
  return { app, redis: dependencies.redis, log };
}

/** Builds two copies that share the database and Redis, but not their connections. */
export async function createTwoTestApps(
  overrides: Pick<ServiceDependencies, 'clock'> = { clock: systemClock },
): Promise<[TestApp, TestApp]> {
  const keyPrefix = newKeyPrefix();
  return Promise.all([
    createTestApp({ ...overrides, redis: await openRedis(keyPrefix) }),
    createTestApp({ ...overrides, redis: await openRedis(keyPrefix) }),
  ]);
}

/**
 * Starts one copy of the API on a port of its own, for what only a real server does. Stopping it
 * closes its connections, also to Redis.
 */
export async function startTestServer(
  keyPrefix = newKeyPrefix(),
): Promise<RunningServer & { redis: Redis; origin: string }> {
  const redis = await openRedis(keyPrefix);
  const server = await startServer(
    {
      config: TEST_CONFIG,
      db: createDatabase(testDatabaseConfig()),
      redis,
      storage: createMemoryStorage(),
      logger: createMemoryLog().logger,
      clock: systemClock,
    },
    0,
  );
  return { ...server, redis, origin: `http://127.0.0.1:${server.port}` };
}

/** Sends a sign-in and returns the answer, whatever it is. */
export function postSignIn(app: Express, email: string, password = TEST_PASSWORD) {
  return request(app).post('/api/session').send({ email, password });
}

/** Signs in and returns the cookie to send with later requests. */
export async function signIn(
  app: Express,
  email: string,
  password = TEST_PASSWORD,
): Promise<string> {
  const response = await postSignIn(app, email, password);
  expect(response.status).toBe(200);
  const cookie = response.get('Set-Cookie')?.[0]?.split(';')[0];
  if (!cookie) throw new Error('Signing in did not set a cookie');
  return cookie;
}

/** Adds a user and signs them in. Without an organisation they get a new one. */
export async function signInNewUser(
  db: Database,
  app: Express,
  role: TestUser['role'],
  organisationId?: number,
): Promise<TestUser & { cookie: string }> {
  const user = await createTestUser(db, role, organisationId);
  return { ...user, cookie: await signIn(app, user.email) };
}

/** Asks who is signed in with this cookie. */
export function getSession(app: Express, cookie: string) {
  return request(app).get('/api/session').set('Cookie', cookie);
}
