import type { CreateRoundInput, Round, UpdateRoundInput } from '@heron/shared';
import { mutationOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { request } from './client';

const ROUNDS_KEY = ['rounds'];

/** Every round of the organisation, the one that closes last first. For Officers and Admins. */
export const roundsQuery = queryOptions({
  queryKey: ROUNDS_KEY,
  queryFn: ({ signal }) => request<Round[]>('GET', '/api/rounds', { signal }),
});

/** Adds a round. */
export const createRoundMutation = mutationOptions({
  mutationFn: (input: CreateRoundInput) => request<Round>('POST', '/api/rounds', { body: input }),
  onSuccess: (_round, _input, _result, { client }) => refreshRounds(client),
});

/** Changes a round's name, budget or closing time. */
export const updateRoundMutation = mutationOptions({
  mutationFn: ({ id, ...input }: UpdateRoundInput & { id: number }) =>
    request<Round>('PATCH', `/api/rounds/${id}`, { body: input }),
  onSuccess: (_round, _input, _result, { client }) => refreshRounds(client),
});

/** Nobody waits for the list: the change is saved, whether or not it can be loaded now. */
function refreshRounds(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: ROUNDS_KEY });
}
