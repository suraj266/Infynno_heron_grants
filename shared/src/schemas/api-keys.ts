import { z } from 'zod';
import { API_KEY_ACCESS, type ApiKeyAccess } from '../enums.js';
import { textLineSchema } from './common.js';

/** A key that lets a partner system use the public API. The key itself is never shown again. */
export interface ApiKey {
  id: number;
  name: string;
  /** How the key begins, so that people can tell which one a partner uses. */
  prefix: string;
  access: ApiKeyAccess;
  createdAt: string;
  createdBy: string;
  /** Correct to about a minute. Null if it was never used. */
  lastUsedAt: string | null;
  /** From this moment it has stopped working, for good. */
  revokedAt: string | null;
}

/** Body of `POST /api/api-keys`. */
export const createApiKeySchema = z.object({
  /** Such as the partner's name. It appears in the history next to what the key did. */
  name: textLineSchema.min(1, 'Enter a name').max(100, 'Use at most 100 characters'),
  access: z.enum(API_KEY_ACCESS, 'Choose what the key may do'),
});
export type CreateApiKeyInput = z.infer<typeof createApiKeySchema>;

/** Answer of `POST /api/api-keys`: the only time that the whole key can be seen. */
export interface CreatedApiKey extends ApiKey {
  key: string;
}
