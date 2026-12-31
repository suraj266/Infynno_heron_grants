import type {
  CreatedWebhook,
  CreateWebhookInput,
  UpdateWebhookInput,
  Webhook,
} from '@heron/shared';
import { mutationOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { request } from './client';

const WEBHOOKS_KEY = ['webhooks'];

/** How soon a delivery that is still on its way is looked up again. Most arrive within seconds. */
const DELIVERY_REFRESH_MS = 5_000;

/** The webhooks with their newest deliveries, the oldest webhook first. For Admins. */
export const webhooksQuery = queryOptions({
  queryKey: WEBHOOKS_KEY,
  queryFn: ({ signal }) => request<Webhook[]>('GET', '/api/webhooks', { signal }),
  refetchInterval: ({ state: { data } }) =>
    data?.some(({ lastDelivery }) => lastDelivery?.status === 'pending')
      ? DELIVERY_REFRESH_MS
      : false,
});

/** Adds a webhook. The answer is the only one that has its secret. */
export const createWebhookMutation = mutationOptions({
  mutationFn: (input: CreateWebhookInput) =>
    request<CreatedWebhook>('POST', '/api/webhooks', { body: input }),
  onSuccess: (_webhook, _input, _result, { client }) => refreshWebhooks(client),
  // Not kept in memory after the drawer has closed.
  gcTime: 0,
});

/** Changes a webhook, or turns it on or off. */
export const updateWebhookMutation = mutationOptions({
  mutationFn: ({ id, ...input }: UpdateWebhookInput & { id: number }) =>
    request<Webhook>('PATCH', `/api/webhooks/${id}`, { body: input }),
  onSuccess: (saved, _input, _result, { client }) =>
    showWebhooks(client, (webhooks) =>
      webhooks.map((webhook) => (webhook.id === saved.id ? saved : webhook)),
    ),
  onError: (_error, _input, _result, { client }) => refreshWebhooks(client),
});

/** Deletes a webhook. */
export const deleteWebhookMutation = mutationOptions({
  mutationFn: (id: number) => request<undefined>('DELETE', `/api/webhooks/${id}`),
  onSuccess: (_nothing, deletedId, _result, { client }) =>
    showWebhooks(client, (webhooks) => webhooks.filter(({ id }) => id !== deletedId)),
  onError: (_error, _id, _result, { client }) => refreshWebhooks(client),
});

/** Shows at once what the API has just saved, so that a switch doesn't jump back for a moment. */
async function showWebhooks(
  client: QueryClient,
  update: (webhooks: Webhook[]) => Webhook[],
): Promise<void> {
  // An older answer that is still on its way must not overwrite this one.
  await client.cancelQueries({ queryKey: WEBHOOKS_KEY });
  client.setQueryData<Webhook[]>(WEBHOOKS_KEY, (webhooks) => webhooks && update(webhooks));
}

/** Loads the list again. Nobody waits for it. */
function refreshWebhooks(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: WEBHOOKS_KEY });
}
