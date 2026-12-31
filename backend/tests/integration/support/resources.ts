import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Redis } from 'ioredis';
import { afterAll } from 'vitest';
import type { DatabaseConfig } from '../../../src/config.js';
import { createDatabase, type Database } from '../../../src/infrastructure/database.js';
import { createLogger } from '../../../src/infrastructure/logger.js';
import { createRedis } from '../../../src/infrastructure/redis.js';
import { createMigratedDatabase, recreateDatabase } from './databases.js';
import { CLOSED_PORT, redisUrl, testDatabaseConfig } from './settings.js';

const PATIENT_TIMEOUT_MS = 10_000;

const closers: (() => Promise<void>)[] = [];

// This module belongs to one test file, so it closes what that file opened.
afterAll(async () => {
  await Promise.all(closers.map((close) => close()));
});

/** Opens connections to a database, by default the shared one. */
export function openDatabase(config: DatabaseConfig = testDatabaseConfig()): Database {
  const db = createDatabase(config);
  closers.push(() => db.destroy());
  return db;
}

/** Opens connections to a database that can't be reached. */
export function openUnreachableDatabase(): Database {
  return openDatabase({ ...testDatabaseConfig(), port: CLOSED_PORT });
}

/** Creates an empty database for this test file alone, without any tables. */
export async function openEmptyDatabase(purpose: string): Promise<Database> {
  const config = testDatabaseConfig(purpose);
  await recreateDatabase(config);
  return openDatabase(config);
}

/** Creates a database for this test file alone, with all tables. */
export async function openOwnDatabase(purpose: string): Promise<Database> {
  const db = await createMigratedDatabase(testDatabaseConfig(purpose));
  closers.push(() => db.destroy());
  return db;
}

/** A Redis prefix that no other test uses. Two connections with the same one share their data. */
export function newKeyPrefix(): string {
  return `heron-test:${randomUUID()}:`;
}

/** Opens a connection to Redis and waits until it can be used. */
export async function openRedis(keyPrefix = newKeyPrefix()): Promise<Redis> {
  const redis = connectToRedis(redisUrl, keyPrefix);
  // The app soon gives up on a slow Redis and counts for itself. That is right for users, but
  // would make these tests fail on a busy computer.
  redis.options.commandTimeout = PATIENT_TIMEOUT_MS;
  await once(redis, 'ready');
  return redis;
}

/** A connection to a Redis that isn't there. */
export function openUnreachableRedis(): Redis {
  return connectToRedis(`redis://127.0.0.1:${CLOSED_PORT}`, newKeyPrefix());
}

function connectToRedis(url: string, keyPrefix: string): Redis {
  const logger = createLogger({ level: 'silent', instanceName: 'test' });
  const redis = createRedis({ url, logger, keyPrefix });
  closers.push(() => {
    redis.disconnect();
    return Promise.resolve();
  });
  return redis;
}
