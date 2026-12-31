import { pagingSchema } from '@heron/shared';
import { z } from 'zod';
import { withQuery } from '../../api/client';

/** The reviews of whoever is signed in: those that wait for them, and those they took. */
export const REVIEWS_PATH = '/reviews';

const addressSchema = z.object({
  view: z.enum(['waiting', 'taken']).catch('waiting'),
  cursor: pagingSchema.shape.cursor.catch(undefined),
});

/** Which of the two lists is shown, and where its page starts. */
type ReviewsView = z.infer<typeof addressSchema>;

/** Reads the view from the address. What isn't valid counts as not being there. */
export function readReviewsView(search: string): ReviewsView {
  return addressSchema.parse(Object.fromEntries(new URLSearchParams(search)));
}

/** The address of one of the lists. What waits is the usual one, so it goes without saying. */
export function reviewsAddress(view: ReviewsView['view'], cursor?: string): string {
  return withQuery(REVIEWS_PATH, { view: view === 'waiting' ? undefined : view, cursor });
}

/** The path of the drawer that shows one of them, also for people who can't see them all. */
export function toReviewPath(applicationId: number): string {
  return `${REVIEWS_PATH}/${applicationId}`;
}
