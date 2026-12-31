import type { ApplicationDetail } from '@heron/shared';
import type { Database } from '../../infrastructure/database.js';
import type { Actor } from '../auth/permissions.js';
import { getReviewOverview } from '../reviews/review-overview.js';
import {
  availableActions,
  findReviewPreparations,
  type ApplicationSituation,
} from './application-actions.js';
import { getApplication, type StoredApplication } from './applications.repository.js';
import { findPayment } from './payments.repository.js';

/**
 * An application as this actor sees it, with what they can do. It must exist, and the caller has
 * made sure that they may see it.
 */
export async function getApplicationDetail(
  db: Database,
  actor: Actor,
  applicationId: number,
): Promise<ApplicationDetail> {
  const { organisationId } = actor;
  const stored = await getApplication(db, organisationId, applicationId);
  const { requiredReviews, reviewGroup, activeReviews, ...application } = stored;
  const reviewed = {
    id: applicationId,
    state: application.state,
    requiredReviews,
    reviewGroup,
    activeReviews,
  };
  const [review, payment] = await Promise.all([
    getReviewOverview(db, actor, reviewed),
    findPayment(db, organisationId, applicationId),
  ]);

  const situation = toSituation(stored);
  return {
    ...application,
    beforeReview: findReviewPreparations(situation),
    reviewPlan: review.reviewPlan,
    reviews: review.reviews,
    payment: payment ?? null,
    actions: [...availableActions(situation, actor), ...review.actions],
  };
}

function toSituation(application: StoredApplication): ApplicationSituation {
  return {
    state: application.state,
    processingStatus: application.processingStatus,
    assignedOfficerId: application.assignedOfficer?.id ?? null,
    applicantId: application.applicant?.id ?? null,
    amountRequestedMinor: application.amountRequestedMinor,
    programme: application.programme,
    isLate: application.isLate,
    isLateAccepted: application.lateAccepted !== null,
  };
}
