import type { HistoryPage, ListHistoryInput } from '@heron/shared';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { request, withQuery } from './client';

/** One page of what happened in the whole organisation, the newest first. For Admins. */
export function historyQuery(filters: Partial<ListHistoryInput>) {
  return queryOptions({
    queryKey: ['history', filters],
    queryFn: ({ signal }) =>
      request<HistoryPage>('GET', withQuery('/api/audit', filters), { signal }),
    placeholderData: keepPreviousData,
  });
}
