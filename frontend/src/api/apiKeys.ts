import type { ApiKey, CreateApiKeyInput, CreatedApiKey } from '@heron/shared';
import { mutationOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { request } from './client';

const API_KEYS_KEY = ['api-keys'];

/** Every key, also the revoked ones, which come last. For Admins. */
export const apiKeysQuery = queryOptions({
  queryKey: API_KEYS_KEY,
  queryFn: ({ signal }) => request<ApiKey[]>('GET', '/api/api-keys', { signal }),
});

/** Makes a key. The answer is the only one that has the key itself. */
export const createApiKeyMutation = mutationOptions({
  mutationFn: (input: CreateApiKeyInput) =>
    request<CreatedApiKey>('POST', '/api/api-keys', { body: input }),
  onSuccess: (_key, _input, _result, { client }) => refreshApiKeys(client),
  // Not kept in memory after the drawer has closed.
  gcTime: 0,
});

/** Stops a key from working, for good. The list is loaded before this is done. */
export const revokeApiKeyMutation = mutationOptions({
  mutationFn: (id: number) => request<undefined>('DELETE', `/api/api-keys/${id}`),
  onSuccess: (_nothing, _id, _result, { client }) => refreshApiKeys(client),
});

function refreshApiKeys(client: QueryClient): Promise<void> {
  return client.invalidateQueries({ queryKey: API_KEYS_KEY });
}
