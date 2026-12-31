/** SQL for the CSV files that people asked for. */
import type { ApplicationExport, CreateExportInput } from '@heron/shared';
import type { InferResult } from 'kysely';
import { insertedId, type Database, type Transaction } from '../../infrastructure/database.js';
import type { UserActor } from '../auth/permissions.js';

/** Identifies one export to the worker, which works for every organisation. */
export interface ExportKey {
  organisationId: number;
  exportId: number;
}

/** An export as it is stored. Its filters still name records by their ids. */
export interface StoredExport extends Omit<ApplicationExport, 'filters'> {
  filters: CreateExportInput;
  storageKey: string | null;
}

/** Adds an export that waits for a worker, and returns its id. */
export async function insertExport(
  tx: Transaction,
  { organisationId, userId }: UserActor,
  filters: CreateExportInput,
): Promise<number> {
  const result = await tx
    .insertInto('exports')
    .values({
      org_id: organisationId,
      requested_by_user_id: userId,
      filters: JSON.stringify(filters),
    })
    .executeTakeFirstOrThrow();
  return insertedId(result);
}

/** The exports that this person asked for and that haven't expired, the newest first. */
export async function listOwnExports(
  db: Database,
  actor: UserActor,
  { now, limit }: { now: Date; limit: number },
): Promise<StoredExport[]> {
  const rows = await selectOwnExports(db, actor, now).orderBy('id', 'desc').limit(limit).execute();
  return rows.map(toStoredExport);
}

/** One of them. Undefined if it doesn't exist, has expired or belongs to someone else. */
export async function findOwnExport(
  db: Database,
  actor: UserActor,
  exportId: number,
  now: Date,
): Promise<StoredExport | undefined> {
  const row = await selectOwnExports(db, actor, now).where('id', '=', exportId).executeTakeFirst();
  return row && toStoredExport(row);
}

function selectOwnExports(db: Database, { organisationId, userId }: UserActor, now: Date) {
  return db
    .selectFrom('exports')
    .select([
      'id',
      'filters',
      'status',
      'rows_written',
      'storage_key',
      'created_at',
      'finished_at',
      'expires_at',
    ])
    .where('org_id', '=', organisationId)
    .where('requested_by_user_id', '=', userId)
    .where((eb) => eb.or([eb('expires_at', 'is', null), eb('expires_at', '>', now)]));
}

type ExportRow = InferResult<ReturnType<typeof selectOwnExports>>[number];

function toStoredExport(row: ExportRow): StoredExport {
  return {
    id: row.id,
    status: row.status,
    rowsWritten: row.rows_written,
    filters: row.filters,
    storageKey: row.storage_key,
    createdAt: row.created_at.toISOString(),
    finishedAt: row.finished_at?.toISOString() ?? null,
    expiresAt: row.expires_at?.toISOString() ?? null,
  };
}

/** What a worker has to write, and for whom. Undefined if this export has ended already. */
export async function findUnfinishedExport(
  db: Database,
  { organisationId, exportId }: ExportKey,
): Promise<{ requestedBy: number; filters: CreateExportInput } | undefined> {
  return db
    .selectFrom('exports')
    .select(['requested_by_user_id as requestedBy', 'filters'])
    .where('org_id', '=', organisationId)
    .where('id', '=', exportId)
    .where('status', 'in', ['queued', 'running'])
    .executeTakeFirst();
}

/**
 * Locks an export that failed until the transaction ends, and returns who asked for it. Undefined
 * if it doesn't exist, has expired or didn't fail.
 */
export async function lockFailedExport(
  tx: Transaction,
  { organisationId, exportId }: ExportKey,
  now: Date,
): Promise<{ requestedBy: number } | undefined> {
  return tx
    .selectFrom('exports')
    .select('requested_by_user_id as requestedBy')
    .where('org_id', '=', organisationId)
    .where('id', '=', exportId)
    .where('status', '=', 'failed')
    .where('expires_at', '>', now)
    .forUpdate()
    .executeTakeFirst();
}

/** Lets an export wait for a worker again, as if it were new. */
export async function restartExport(
  tx: Transaction,
  { organisationId, exportId }: ExportKey,
): Promise<void> {
  await tx
    .updateTable('exports')
    .set({ status: 'queued', rows_written: 0, finished_at: null, expires_at: null })
    .where('org_id', '=', organisationId)
    .where('id', '=', exportId)
    .execute();
}

interface ExportChanges {
  status?: 'running' | 'ready' | 'failed';
  rowsWritten?: number;
  storageKey?: string;
  finishedAt?: Date;
  expiresAt?: Date;
}

/** Saves how far an export is. What is left out stays as it is. */
export async function updateExport(
  db: Database,
  { organisationId, exportId }: ExportKey,
  changes: ExportChanges,
): Promise<void> {
  await db
    .updateTable('exports')
    .set({
      status: changes.status,
      rows_written: changes.rowsWritten,
      storage_key: changes.storageKey,
      finished_at: changes.finishedAt,
      expires_at: changes.expiresAt,
    })
    .where('org_id', '=', organisationId)
    .where('id', '=', exportId)
    .execute();
}

/** Some exports of any organisation whose time is over. */
export async function listExpiredExports(
  db: Database,
  { now, limit }: { now: Date; limit: number },
): Promise<(ExportKey & { storageKey: string | null })[]> {
  return db
    .selectFrom('exports')
    .select(['org_id as organisationId', 'id as exportId', 'storage_key as storageKey'])
    .where('expires_at', '<=', now)
    .orderBy('id')
    .limit(limit)
    .execute();
}

/** Forgets an export. Its file has to be removed first, because only this row knows where it is. */
export async function deleteExport(
  db: Database,
  { organisationId, exportId }: ExportKey,
): Promise<void> {
  await db
    .deleteFrom('exports')
    .where('org_id', '=', organisationId)
    .where('id', '=', exportId)
    .execute();
}
