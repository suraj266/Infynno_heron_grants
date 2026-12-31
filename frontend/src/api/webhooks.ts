import type {
  CreatedWebhook,
  CreateWebhookInput,
  LoggedDelivery,
  Page,
  UpdateWebhookInput,
  Webhook,
} from '@heron/shared';
import {
  infiniteQueryOptions,
  mutationOptions,
  queryOptions,
  type QueryClient,
} from '@tanstack/react-query';
import { request, withQuery } from './client';

const WEBHOOKS_KEY = ['webhooks'];
const DELIVERIES_KEY = ['webhook-deliveries'];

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

/** What was sent to one webhook, the newest first, loaded page by page. */
export function deliveriesQuery(webhookId: number) {
  return infiniteQueryOptions({
    queryKey: [...DELIVERIES_KEY, webhookId],
    queryFn: ({ pageParam: cursor, signal }) =>
      request<Page<LoggedDelivery>>(
        'GET',
        withQuery(`/api/webhooks/${webhookId}/deliveries`, { cursor }),
        { signal },
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: ({ nextCursor }) => nextCursor ?? undefined,
    refetchInterval: ({ state: { data } }) =>
      data?.pages.some(({ items }) => items.some(({ status }) => status === 'pending'))
        ? DELIVERY_REFRESH_MS
        : false,
  });
}

/** Sends something to a webhook again. */
export const resendDeliveryMutation = mutationOptions({
  mutationFn: ({ webhookId, deliveryId }: { webhookId: number; deliveryId: number }) =>
    request<LoggedDelivery>('POST', `/api/webhooks/${webhookId}/deliveries/${deliveryId}/resend`),
  // Also after a refusal. It usually means that someone else has sent it again already.
  onSettled: (_delivery, _error, _input, _result, { client }) => {
    refreshWebhooks(client);
    return client.invalidateQueries({ queryKey: DELIVERIES_KEY });
  },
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
