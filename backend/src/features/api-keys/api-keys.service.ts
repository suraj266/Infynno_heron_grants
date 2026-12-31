import {
  API_KEY_PERMISSIONS,
  type ApiKey,
  type CreateApiKeyInput,
  type CreatedApiKey,
} from '@heron/shared';
import { AppError, recordNotFound } from '../../errors.js';
import type { Clock } from '../../infrastructure/clock.js';
import type { Database } from '../../infrastructure/database.js';
import type { Logger } from '../../infrastructure/logger.js';
import type { RateLimiter, RateLimitUse } from '../../infrastructure/rate-limiter.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { recordAudit } from '../audit/record-audit.js';
import { apiKeyAddressLimit, limitWrongGuesses } from '../auth/guess-limits.js';
import { requireCan, type Actor, type ApiKeyActor, type UserActor } from '../auth/permissions.js';
import { lockOrganisationForShare } from '../organisations/organisations.repository.js';
import {
  findWorkingApiKey,
  getApiKey,
  insertApiKey,
  listApiKeys,
  lockApiKey,
  revokeApiKey,
  saveLastUse,
  type WorkingApiKey,
} from './api-keys.repository.js';
import { createSecretKey, hashSecretKey, prefixOf } from './secret-key.js';

const MINUTE_MS = 60_000;

/** How far a partner is with the requests that its key may make in one minute. */
export interface RequestAllowance extends RateLimitUse {
  limit: number;
}

/** The keys with which partner systems use the public API. */
export interface ApiKeysService {
  /** Every key, also the revoked ones, which come last. */
  list(actor: Actor): Promise<ApiKey[]>;
  /** Makes a key. Its answer is the only one that ever has the whole key. */
  create(actor: UserActor, input: CreateApiKeyInput, requestId: string): Promise<CreatedApiKey>;
  /** Stops a key from working, from the partner's next request on. Doing it again is harmless. */
  revoke(actor: Actor, apiKeyId: number, requestId: string): Promise<void>;
  /**
   * Finds out who sent a request. Throws if the key is unknown or revoked, or if too many wrong
   * keys have come from this network address.
   */
  authenticate(key: string, address: string): Promise<ApiKeyActor>;
  /** Counts one request of a key against its limit, which all API copies share. */
  countRequest(actor: ApiKeyActor): Promise<RequestAllowance>;
}

interface ApiKeysDependencies {
  db: Database;
  limiter: RateLimiter;
  clock: Clock;
  logger: Logger;
  requestsPerMinute: number;
}

/** Creates the service for API keys. */
export function createApiKeysService({
  db,
  limiter,
  clock,
  logger,
  requestsPerMinute,
}: ApiKeysDependencies): ApiKeysService {
  /**
   * Notes the use at most once a minute, so that a busy partner doesn't cost a write for every
   * request. Nobody waits for it, and a request doesn't fail because of it.
   */
  function noteUse(key: WorkingApiKey): void {
    const now = clock();
    const notedBefore = new Date(now.getTime() - MINUTE_MS);
    if (key.lastUsedAt && key.lastUsedAt > notedBefore) return;
    saveLastUse(db, key, now, notedBefore).catch((error: unknown) => {
      logger.warn({ err: error, apiKeyId: key.id }, 'The last use of an API key was not saved');
    });
  }

  return {
    async list(actor) {
      requireCan(actor, 'api_keys.manage');
      return listApiKeys(db, actor.organisationId);
    },

    async create(actor, { name, access }, requestId) {
      requireCan(actor, 'api_keys.manage');
      const { organisationId, userId } = actor;
      const key = createSecretKey();
      return withTransaction(db, async (tx) => {
        await lockOrganisationForShare(tx, organisationId);
        const id = await insertApiKey(tx, organisationId, {
          name,
          prefix: prefixOf(key),
          keyHash: hashSecretKey(key),
          access,
          createdBy: userId,
        });
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'api_key.created',
          entityType: 'api_key',
          entityId: id,
          changes: { name: { from: null, to: name }, access: { from: null, to: access } },
        });
        return { ...(await getApiKey(tx, organisationId, id)), key };
      });
    },

    async revoke(actor, apiKeyId, requestId) {
      requireCan(actor, 'api_keys.manage');
      const { organisationId } = actor;
      await withTransaction(db, async (tx) => {
        await lockOrganisationForShare(tx, organisationId);
        const key = await lockApiKey(tx, organisationId, apiKeyId);
        if (!key) throw recordNotFound('API key');
        if (key.isRevoked) return;

        await revokeApiKey(tx, organisationId, apiKeyId, clock());
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'api_key.revoked',
          entityType: 'api_key',
          entityId: apiKeyId,
        });
      });
    },

    async authenticate(secretKey, address) {
      const key = await limitWrongGuesses(limiter, [apiKeyAddressLimit(address)], () =>
        findWorkingApiKey(db, hashSecretKey(secretKey)),
      );
      if (!key) throw invalidApiKey();
      noteUse(key);
      return {
        type: 'api_key',
        organisationId: key.organisationId,
        apiKeyId: key.id,
        permissions: API_KEY_PERMISSIONS[key.access],
      };
    },

    async countRequest({ apiKeyId }) {
      const limit = { key: `api-key:${apiKeyId}`, max: requestsPerMinute, windowMs: MINUTE_MS };
      return { limit: requestsPerMinute, ...(await limiter.use(limit)) };
    },
  };
}

/** The same for an unknown key and a revoked one, so that nobody learns which keys existed. */
function invalidApiKey(): AppError {
  return new AppError(
    'unauthenticated',
    'invalid_api_key',
    'This API key is wrong or has been revoked',
  );
}
