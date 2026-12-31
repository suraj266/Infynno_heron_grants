import type { VoidReason } from '@heron/shared';
import type { Transaction } from '../../infrastructure/database.js';
import { readDatabaseTime } from '../../infrastructure/database-time.js';
import {
  updateApplication,
  type LockedApplication,
} from '../applications/applications.repository.js';
import { changeState } from '../applications/change-state.js';
import { recordAudit } from '../audit/record-audit.js';
import type { Actor } from '../auth/permissions.js';
import { emailAboutOpenPlace } from '../emails/queue-emails.js';
import { markVoid } from './reviews.repository.js';

/** A review that counted until now. */
interface ActiveReview {
  id: number;
  reviewerId: number;
  status: 'pending' | 'submitted';
}

/**
 * Makes a review not count any more, which opens its place again, and asks for another one. If the
 * application already had a final score, that score is gone, and the application waits for a review
 * again (docs/04-workflow-and-rules.md).
 *
 * The caller holds the lock on the application, which is In review or Scored.
 */
export async function voidReview(
  tx: Transaction,
  application: Pick<LockedApplication, 'id' | 'state' | 'activeReviews' | 'finalScore'>,
  review: ActiveReview,
  reason: VoidReason,
  origin: { actor: Actor; requestId: string },
): Promise<void> {
  const { organisationId } = origin.actor;
  await markVoid(tx, organisationId, review.id, reason, await readDatabaseTime(tx));
  await recordAudit(tx, {
    ...origin,
    action: 'review.voided',
    entityType: 'review',
    entityId: review.id,
    applicationId: application.id,
    changes: {
      reviewerId: { from: review.reviewerId, to: null },
      status: { from: review.status, to: 'void' },
      voidReason: { from: null, to: reason },
    },
  });

  const activeReviews = application.activeReviews - 1;
  if (application.state === 'scored') {
    const fields = { activeReviews, finalScore: null };
    const changes = { finalScore: { from: application.finalScore, to: null } };
    await changeState(tx, application, { to: 'in_review', fields, changes }, origin);
  } else {
    await updateApplication(tx, organisationId, application.id, { activeReviews });
  }
  await emailAboutOpenPlace(tx, { organisationId, applicationId: application.id });
}
