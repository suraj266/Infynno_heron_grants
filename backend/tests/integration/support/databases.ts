import { createConnection } from 'mysql2/promise';
import type { DatabaseConfig } from '../../../src/config.js';
import { createDatabase, type Database } from '../../../src/infrastructure/database.js';
import { createLogger } from '../../../src/infrastructure/logger.js';
import { runMigrations } from '../../../src/infrastructure/migrations.js';

/** Creates an empty database, in place of the one from an earlier run. */
export async function recreateDatabase(config: DatabaseConfig): Promise<void> {
  const connection = await createConnection({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    ssl: { rejectUnauthorized: false },
  });
  const name = connection.escapeId(config.name);
  await connection.query(`DROP DATABASE IF EXISTS ${name}`);
  await connection.query(`CREATE DATABASE ${name}`);
  await connection.end();
}

/** Applies all migrations without logging them. */
export async function migrateQuietly(db: Database): Promise<void> {
  await runMigrations(db, createLogger({ level: 'silent', instanceName: 'test' }));
}

/** Creates a database with all tables and no rows. */
export async function createMigratedDatabase(config: DatabaseConfig): Promise<Database> {
  await recreateDatabase(config);
  const db = createDatabase(config);
  await migrateQuietly(db);
  return db;
}
