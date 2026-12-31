import { readFileSync } from 'node:fs';
import {
  CompiledQuery,
  Kysely,
  MysqlDialect,
  type InsertResult,
  type Transaction as KyselyTransaction,
} from 'kysely';
import { createPool, type SslOptions } from 'mysql2';
import type { DatabaseConfig } from '../config.js';
import type { Tables } from './database-tables.js';

/** Runs queries, each on any free connection. A `Transaction` can be used in its place. */
export type Database = Kysely<Tables>;

/** Runs queries inside one transaction. Asked for by functions that must not run without one. */
export type Transaction = KyselyTransaction<Tables>;

/**
 * Creates the connection pool. Nothing connects until the first query, so the app can start
 * before MySQL does.
 */
export function createDatabase(config: DatabaseConfig): Database {
  const pool = createPool({
    host: config.host,
    port: config.port,
    database: config.name,
    user: config.user,
    password: config.password,
    connectionLimit: config.poolSize,
    ssl: encryption(config),
    // The same collation as our tables.
    charset: 'UTF8MB4_0900_AI_CI',
    timezone: 'Z',
    // A Date would add a time and a timezone to what is only a day.
    dateStrings: ['DATE'],
    // Whole numbers become numbers. Any above 2^53 arrive as text instead of being rounded.
    supportBigNumbers: true,
    typeCast: (field, next) => {
      if (field.type !== 'TINY' || field.length !== 1) return next();
      const text = field.string();
      return text === null ? null : text !== '0';
    },
  });

  return new Kysely<Tables>({
    dialect: new MysqlDialect({
      pool,
      // Set here and not trusted to the server's defaults, because lateness depends on UTC and
      // our locking depends on READ COMMITTED (docs/decisions/007-concurrency.md).
      onCreateConnection: async (connection) => {
        await connection.executeQuery(
          CompiledQuery.raw(
            "SET SESSION time_zone = '+00:00', SESSION transaction_isolation = 'READ-COMMITTED'",
          ),
        );
      },
    }),
  });
}

/**
 * MySQL 8.4 refuses passwords over a plain connection, so every connection is encrypted. Locally the
 * server's certificate is one it made itself, which proves nothing, so it isn't checked.
 */
function encryption({ caFile }: DatabaseConfig): SslOptions {
  if (caFile === undefined) return { rejectUnauthorized: false };
  return { ca: readFileSync(caFile, 'utf8'), verifyIdentity: true };
}

/** The id MySQL gave to a new row. */
export function insertedId(result: InsertResult): number {
  if (result.insertId === undefined) throw new Error('The insert did not create an id');
  return Number(result.insertId);
}

/** Whether a new row was refused because a unique key has its value already. */
export function isDuplicateEntry(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ER_DUP_ENTRY';
}
