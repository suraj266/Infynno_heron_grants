import type {
  Applicant,
  CreateApplicantInput,
  Page,
  SaveBankAccountInput,
  UpdateApplicantInput,
} from '@heron/shared';
import {
  infiniteQueryOptions,
  keepPreviousData,
  mutationOptions,
  queryOptions,
  type QueryClient,
} from '@tanstack/react-query';
import { request, withQuery } from './client';

const APPLICANTS_KEY = ['applicants'];
const listKey = [...APPLICANTS_KEY, 'list'];

/** Applicants whose name contains `search`, sorted by name, loaded page by page. */
export function applicantsQuery(search = '') {
  return infiniteQueryOptions({
    queryKey: [...listKey, search],
    queryFn: ({ pageParam: cursor, signal }) =>
      request<Page<Applicant>>('GET', withQuery('/api/applicants', { search, cursor }), { signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: ({ nextCursor }) => nextCursor ?? undefined,
    // The old results stay while someone types, so that the list doesn't flicker.
    placeholderData: keepPreviousData,
  });
}

/** One applicant as it is now. */
export function applicantQuery(id: number) {
  return queryOptions({
    queryKey: [...APPLICANTS_KEY, 'detail', id],
    queryFn: ({ signal }) => request<Applicant>('GET', `/api/applicants/${id}`, { signal }),
  });
}

/** Adds an applicant. */
export const createApplicantMutation = mutationOptions({
  mutationFn: (input: CreateApplicantInput) =>
    request<Applicant>('POST', '/api/applicants', { body: input }),
  onSuccess: (_applicant, _input, _result, { client }) => refreshLists(client),
});

/** Changes an applicant's name or type. */
export const updateApplicantMutation = mutationOptions({
  mutationFn: ({ id, ...input }: UpdateApplicantInput & { id: number }) =>
    request<Applicant>('PATCH', `/api/applicants/${id}`, { body: input }),
  // Also after a refusal. It usually means that someone else's change isn't in the list yet.
  onSettled: (_applicant, _error, _input, _result, { client }) => refreshLists(client),
});

/** Saves a new bank account for an applicant. It can't be read back. */
export const saveBankAccountMutation = mutationOptions({
  mutationFn: ({ id, ...input }: SaveBankAccountInput & { id: number }) =>
    request<Applicant>('PUT', `/api/applicants/${id}/bank-account`, { body: input }),
  onSuccess: (_applicant, _input, _result, { client }) => refreshLists(client),
});

/** Nobody waits for the lists: the change is saved, whether or not they can be loaded now. */
function refreshLists(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: listKey });
}
