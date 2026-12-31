import type { Conflict, DeclareConflictInput, NamedRecord } from '@heron/shared';
import { keepPreviousData, mutationOptions, queryOptions } from '@tanstack/react-query';
import { APPLICATIONS_KEY } from './applications';
import { request } from './client';

const CONFLICTS_KEY = ['conflicts'];

/** The conflicts of interest that the signed-in person has declared, by applicant name. */
export const conflictsQuery = queryOptions({
  queryKey: [...CONFLICTS_KEY, 'own'],
  queryFn: ({ signal }) => request<Conflict[]>('GET', '/api/conflicts', { signal }),
});

/** The first few applicants whose name contains `search`, without those already declared. */
export function conflictApplicantsQuery(search: string) {
  return queryOptions({
    queryKey: [...CONFLICTS_KEY, 'applicants', search],
    queryFn: ({ signal }) => {
      // Always sent, also when it is empty and asks for the start of the list.
      const query = new URLSearchParams({ search });
      return request<NamedRecord[]>('GET', `/api/conflicts/applicants?${query}`, { signal });
    },
    // The old results stay while someone types, so that the list doesn't flicker.
    placeholderData: keepPreviousData,
  });
}

/** Declares a conflict of interest with an applicant. */
export const declareConflictMutation = mutationOptions({
  mutationFn: (input: DeclareConflictInput) =>
    request<Conflict>('POST', '/api/conflicts', { body: input }),
  onSuccess: (_conflict, _input, _result, { client }) => {
    void client.invalidateQueries({ queryKey: CONFLICTS_KEY });
    // Emptied, and not only loaded again. This person may not see some of them any more, and the
    // app would keep showing what it still has when the API answers that they don't exist.
    void client.resetQueries({ queryKey: APPLICATIONS_KEY });
  },
});

/** Removes a conflict. The applicant's applications can be seen again after that. */
export const removeConflictMutation = mutationOptions({
  mutationFn: (applicantId: number) =>
    request<undefined>('DELETE', `/api/conflicts/${applicantId}`),
  onSuccess: (_nothing, _applicantId, _result, { client }) => {
    void client.invalidateQueries({ queryKey: CONFLICTS_KEY });
    void client.invalidateQueries({ queryKey: APPLICATIONS_KEY });
  },
});
