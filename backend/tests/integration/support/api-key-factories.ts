import type { ApiKeyAccess } from '@heron/shared';
import { insertApiKey } from '../../../src/features/api-keys/api-keys.repository.js';
import {
  createSecretKey,
  hashSecretKey,
  prefixOf,
} from '../../../src/features/api-keys/secret-key.js';
import type { Database } from '../../../src/infrastructure/database.js';
import { withTransaction } from '../../../src/infrastructure/transaction.js';
import { createTestUser } from './factories.js';

export interface TestApiKey {
  id: number;
  organisationId: number;
  name: string;
  key: string;
  /** What a partner sends as the `Authorization` header. */
  authorization: string;
}

/** Adds a key, made by a new Admin. Without an organisation it gets a new one. */
export async function createTestApiKey(
  db: Database,
  access: ApiKeyAccess = 'read',
  organisationId?: number,
): Promise<TestApiKey> {
  const admin = await createTestUser(db, 'admin', organisationId);
  const name = 'Finance system';
  const key = createSecretKey();
  const id = await withTransaction(db, (tx) =>
    insertApiKey(tx, admin.organisationId, {
      name,
      prefix: prefixOf(key),
      keyHash: hashSecretKey(key),
      access,
      createdBy: admin.id,
    }),
  );
  return { id, organisationId: admin.organisationId, name, key, authorization: `Bearer ${key}` };
}
