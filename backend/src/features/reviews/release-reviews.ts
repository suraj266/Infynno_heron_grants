import type { ApplicationState, VoidReason } from '@heron/shared';
import type { Transaction } from '../../infrastructure/database.js';
import { lockApplication } from '../applications/applications.repository.js';
import type { Actor } from '../auth/permissions.js';
import {
  listReviewedApplicationIds,
  listReviews,
  type ReviewSelection,
} from './reviews.repository.js';
import { voidReview } from './void-review.js';

/** Once an application is awarded or declined, that decision stands, with its reviews. */
const UNDECIDED: readonly ApplicationState[] = ['in_review', 'scored'];

/**
 * Voids reviews of one person on every application that isn't decided yet, so that others can give
 * them: all that are pending when they leave, or all of one applicant after a conflict of interest.
 *
 * The caller holds the lock on that person, so they can't get another review in the meantime.
 */
export async function releaseReviews(
  tx: Transaction,
  selection: ReviewSelection,
  reason: VoidReason,
  origin: { actor: Actor; requestId: string },
): Promise<void> {
  const { organisationId } = origin.actor;
  const { reviewerId, statuses } = selection;

  // In the order of their ids. Otherwise two of these changes could each hold an application that
  // the other one waits for.
  for (const id of await listReviewedApplicationIds(tx, organisationId, selection)) {
    const application = await lockApplication(tx, organisationId, id);
    if (!application || !UNDECIDED.includes(application.state)) continue;

    // Read again, because the review could have been submitted or moved before we got the lock.
    // It is one at most: nobody has two reviews that count on the same application.
    for (const { id: reviewId, status, reviewer } of await listReviews(tx, organisationId, id)) {
      if (reviewer.id !== reviewerId || status === 'void' || !statuses.includes(status)) continue;
      await voidReview(tx, application, { id: reviewId, reviewerId, status }, reason, origin);
    }
  }
}
