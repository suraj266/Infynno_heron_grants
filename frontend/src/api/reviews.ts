import type {
  AddReviewerInput,
  ApplicationDetail,
  MoveReviewInput,
  ReviewerChoices,
  SubmitReviewInput,
  ToReviewList,
} from '@heron/shared';
import { keepPreviousData, mutationOptions, queryOptions } from '@tanstack/react-query';
import { afterApplicationChange, APPLICATIONS_KEY } from './applications';
import { request, withQuery } from './client';

/** One page of the applications that wait for a review by this person, the most urgent first. */
export function toReviewQuery(page: { cursor?: string; limit?: number } = {}) {
  return queryOptions({
    queryKey: [...APPLICATIONS_KEY, 'to-review', page],
    queryFn: ({ signal }) =>
      request<ToReviewList>('GET', withQuery('/api/applications/to-review', page), { signal }),
    placeholderData: keepPreviousData,
  });
}

/** Whom an Admin can ask for a review of one application, or add to its group. */
export function reviewerChoicesQuery(applicationId: number) {
  return queryOptions({
    queryKey: [...APPLICATIONS_KEY, 'reviewers', applicationId],
    queryFn: ({ signal }) =>
      request<ReviewerChoices>('GET', `/api/applications/${applicationId}/reviewers`, { signal }),
  });
}

/** Takes one of the review places of an application for the person who asks. */
export const takePlaceMutation = mutationOptions({
  mutationFn: (applicationId: number) =>
    request<ApplicationDetail>('POST', `/api/applications/${applicationId}/reviews`),
  ...afterApplicationChange,
});

/** Gives the scores of someone's own review, which can't be changed after that. */
export const submitReviewMutation = mutationOptions({
  mutationFn: ({ reviewId, ...scores }: SubmitReviewInput & { reviewId: number }) =>
    request<ApplicationDetail>('PUT', `/api/reviews/${reviewId}`, { body: scores }),
  ...afterApplicationChange,
});

/** Asks someone else for a review that nobody has given yet. For Admins. */
export const moveReviewMutation = mutationOptions({
  mutationFn: ({ reviewId, ...input }: MoveReviewInput & { reviewId: number }) =>
    request<ApplicationDetail>('POST', `/api/reviews/${reviewId}/move`, { body: input }),
  ...afterApplicationChange,
});

/** Adds someone to the named people whom an application's reviews can come from. For Admins. */
export const addReviewerMutation = mutationOptions({
  mutationFn: ({ applicationId, ...input }: AddReviewerInput & { applicationId: number }) =>
    request<ApplicationDetail>('POST', `/api/applications/${applicationId}/reviewers`, {
      body: input,
    }),
  ...afterApplicationChange,
});
