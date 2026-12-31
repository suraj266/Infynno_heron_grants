import type { AddCommentInput, ApplicationComments } from '@heron/shared';
import { mutationOptions, queryOptions } from '@tanstack/react-query';
import { APPLICATIONS_KEY, historyKey } from './applications';
import { request } from './client';

const commentsKey = (applicationId: number) => [...APPLICATIONS_KEY, 'comments', applicationId];

/** What people wrote about one application, and whom this person can mention there. */
export function commentsQuery(applicationId: number) {
  return queryOptions({
    queryKey: commentsKey(applicationId),
    queryFn: ({ signal }) =>
      request<ApplicationComments>('GET', `/api/applications/${applicationId}/comments`, {
        signal,
      }),
  });
}

/** Adds a comment. The API answers with all of them as they are then. */
export const addCommentMutation = mutationOptions({
  mutationFn: ({ applicationId, ...input }: AddCommentInput & { applicationId: number }) =>
    request<ApplicationComments>('POST', `/api/applications/${applicationId}/comments`, {
      body: input,
    }),
  onSuccess: async (comments, { applicationId }, _result, { client }) => {
    // An older answer that is still on its way must not overwrite this one.
    await client.cancelQueries({ queryKey: commentsKey(applicationId) });
    client.setQueryData(commentsKey(applicationId), comments);
    void client.invalidateQueries({ queryKey: historyKey(applicationId) });
  },
});
