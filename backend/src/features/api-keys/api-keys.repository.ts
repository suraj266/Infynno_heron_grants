/**
 * SQL for API keys. Finding a key by its hash is the one query without an organisation id, because
 * it is what tells us the organisation.
 */
import type { ApiKey, ApiKeyAccess } from '@heron/shared';
import { insertedId, type Database, type Transaction } from '../../infrastructure/database.js';

interface NewApiKey {
  name: string;
  prefix: string;
  keyHash: Buffer;
  access: ApiKeyAccess;
  createdBy: number;
}

/** Adds a key and returns its id. */
export async function insertApiKey(
  tx: Transaction,
  organisationId: number,
  key: NewApiKey,
): Promise<number> {
  const result = await tx
    .insertInto('api_keys')
    .values({
      org_id: organisationId,
      name: key.name,
      prefix: key.prefix,
      key_hash: key.keyHash,
      access: key.access,
      created_by_user_id: key.createdBy,
    })
    .executeTakeFirstOrThrow();
  return insertedId(result);
}

/** Every key of the organisation: those that still work first, and then the newest first. */
export async function listApiKeys(db: Database, organisationId: number): Promise<ApiKey[]> {
  const rows = await selectApiKeys(db, organisationId)
    .orderBy((eb) => eb('api_keys.revoked_at', 'is not', null))
    .orderBy('api_keys.id', 'desc')
    .execute();
  return rows.map(toApiKey);
}

/** A key that is known to exist, such as one that was just added. */
export async function getApiKey(
  db: Database,
  organisationId: number,
  apiKeyId: number,
): Promise<ApiKey> {
  return toApiKey(
    await selectApiKeys(db, organisationId)
      .where('api_keys.id', '=', apiKeyId)
      .executeTakeFirstOrThrow(),
  );
}

/** Locks a key until the transaction ends. Undefined if this organisation doesn't have it. */
export async function lockApiKey(
  tx: Transaction,
  organisationId: number,
  apiKeyId: number,
): Promise<{ isRevoked: boolean } | undefined> {
  const row = await tx
    .selectFrom('api_keys')
    .select('revoked_at')
    .where('org_id', '=', organisationId)
    .where('id', '=', apiKeyId)
    .forUpdate()
    .executeTakeFirst();
  return row && { isRevoked: row.revoked_at !== null };
}

/** Stops a key from working. Its row stays, because the history refers to it. */
export async function revokeApiKey(
  tx: Transaction,
  organisationId: number,
  apiKeyId: number,
  revokedAt: Date,
): Promise<void> {
  await tx
    .updateTable('api_keys')
    .set({ revoked_at: revokedAt })
    .where('org_id', '=', organisationId)
    .where('id', '=', apiKeyId)
    .execute();
}

/** A key that works, as a request needs it. */
export interface WorkingApiKey {
  id: number;
  organisationId: number;
  access: ApiKeyAccess;
  lastUsedAt: Date | null;
}

/**
 * Finds a key that hasn't been revoked. It is read again for every request, so revoking a key works
 * on the partner's very next one.
 */
export async function findWorkingApiKey(
  db: Database,
  keyHash: Buffer,
): Promise<WorkingApiKey | undefined> {
  return db
    .selectFrom('api_keys')
    .select(['id', 'org_id as organisationId', 'access', 'last_used_at as lastUsedAt'])
    .where('key_hash', '=', keyHash)
    .where('revoked_at', 'is', null)
    .executeTakeFirst();
}

/**
 * Notes that a key was used, unless that was noted after `notedBefore` already. The condition is
 * here as well, because many requests of one partner can arrive at the same moment.
 */
export async function saveLastUse(
  db: Database,
  { id, organisationId }: Pick<WorkingApiKey, 'id' | 'organisationId'>,
  usedAt: Date,
  notedBefore: Date,
): Promise<void> {
  await db
    .updateTable('api_keys')
    .set({ last_used_at: usedAt })
    .where('org_id', '=', organisationId)
    .where('id', '=', id)
    .where((eb) => eb.or([eb('last_used_at', 'is', null), eb('last_used_at', '<=', notedBefore)]))
    .execute();
}

function selectApiKeys(db: Database, organisationId: number) {
  return db
    .selectFrom('api_keys')
    .innerJoin('users as creator', (join) =>
      join
        .onRef('creator.org_id', '=', 'api_keys.org_id')
        .onRef('creator.id', '=', 'api_keys.created_by_user_id'),
    )
    .select([
      'api_keys.id',
      'api_keys.name',
      'api_keys.prefix',
      'api_keys.access',
      'api_keys.created_at',
      'creator.name as created_by',
      'api_keys.last_used_at',
      'api_keys.revoked_at',
    ])
    .where('api_keys.org_id', '=', organisationId);
}

interface ApiKeyRow extends Pick<ApiKey, 'id' | 'name' | 'prefix' | 'access'> {
  created_at: Date;
  created_by: string;
  last_used_at: Date | null;
  revoked_at: Date | null;
}

function toApiKey({ created_at, created_by, last_used_at, revoked_at, ...key }: ApiKeyRow): ApiKey {
  return {
    ...key,
    createdAt: created_at.toISOString(),
    createdBy: created_by,
    lastUsedAt: last_used_at?.toISOString() ?? null,
    revokedAt: revoked_at?.toISOString() ?? null,
  };
}
