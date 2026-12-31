import type { FailureCounts, FailureKey, FailuresPage, ListFailuresInput } from '@heron/shared';
import { keepPreviousData, mutationOptions, queryOptions } from '@tanstack/react-query';
import { request, withQuery } from './client';

const FAILURES_KEY = ['failures'];

/** One page of the background work that failed, of one kind, the newest first. For Admins. */
export function failuresQuery(input: Pick<ListFailuresInput, 'kind' | 'cursor'>) {
  return queryOptions({
    queryKey: [...FAILURES_KEY, 'list', input],
    queryFn: ({ signal }) =>
      request<FailuresPage>('GET', withQuery('/api/failures', input), { signal }),
    placeholderData: keepPreviousData,
  });
}

/** How many failures there are of each kind. */
export const failureCountsQuery = queryOptions({
  queryKey: [...FAILURES_KEY, 'counts'],
  queryFn: ({ signal }) => request<FailureCounts>('GET', '/api/failures/counts', { signal }),
});

/** Runs something again that failed. */
export const retryFailureMutation = mutationOptions({
  mutationFn: ({ kind, id }: FailureKey) =>
    request<undefined>('POST', `/api/failures/${kind}/${id}/retry`),
  // Also after a refusal. It usually means that someone else has dealt with it already.
  onSettled: (_nothing, _error, _key, _result, { client }) =>
    client.invalidateQueries({ queryKey: FAILURES_KEY }),
});
