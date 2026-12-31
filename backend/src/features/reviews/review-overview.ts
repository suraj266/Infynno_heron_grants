/** The reviews of an application as one person may see them, and what they can do about them. */
import {
  REVIEW_ACTIONS,
  type ApplicationState,
  type Review,
  type ReviewAction,
  type ReviewGroup,
  type ReviewPlan,
} from '@heron/shared';
import type { Database } from '../../infrastructure/database.js';
import { can, type Actor } from '../auth/permissions.js';
import { areReviewsHidden, findAvailableReviewers } from './review-eligibility.js';
import { listNamedReviewers, listReviews } from './reviews.repository.js';

/** What the reviews of an application depend on. */
interface ReviewedApplication {
  id: number;
  state: ApplicationState;
  /** Null until it is sent to review. */
  requiredReviews: number | null;
  reviewGroup: ReviewGroup | null;
  activeReviews: number;
}

interface ReviewOverview {
  reviewPlan: ReviewPlan | null;
  reviews: Review[];
  actions: ReviewAction[];
}

/** Loads everything about the reviews of one application, for one actor. */
export async function getReviewOverview(
  db: Database,
  actor: Actor,
  application: ReviewedApplication,
): Promise<ReviewOverview> {
  const { organisationId } = actor;
  const { id, state, requiredReviews, reviewGroup, activeReviews } = application;
  // Not sent to review yet, or declined without one.
  if (requiredReviews === null || reviewGroup === null) {
    return { reviewPlan: null, reviews: [], actions: [] };
  }

  const [reviews, people, available, areScoresHidden] = await Promise.all([
    listReviews(db, organisationId, id),
    reviewGroup === 'users' ? listNamedReviewers(db, organisationId, id) : [],
    findAvailableReviewers(db, organisationId, id),
    areReviewsHidden(db, actor, id),
  ]);
  const ownId = actor.type === 'user' ? actor.userId : undefined;
  const mayReview = available.some((person) => person.id === ownId);
  const hasPending = reviews.some(
    ({ status, reviewer }) => status === 'pending' && reviewer.id === ownId,
  );
  const isInReview = state === 'in_review';
  const openPlaces = isInReview ? requiredReviews - activeReviews : 0;
  const canMove = can(actor, 'reviews.move');

  const isPossible: Record<ReviewAction, boolean> = {
    take_review: mayReview && openPlaces > 0,
    submit_review: hasPending,
    move_review: canMove && reviews.some(({ status }) => status === 'pending'),
    add_reviewer: canMove && isInReview && reviewGroup === 'users',
  };
  return {
    reviewPlan: {
      required: requiredReviews,
      group: reviewGroup,
      people,
      openPlaces,
      availablePeople: available.length,
      submitted: reviews.filter(({ status }) => status === 'submitted').length,
      areScoresHidden,
    },
    reviews: areScoresHidden ? withoutOthers(reviews, ownId, canMove) : reviews,
    actions: REVIEW_ACTIONS.filter((action) => isPossible[action]),
  };
}

/**
 * What someone sees who could still give a review: nothing of the others, so that theirs is
 * independent. Whoever moves reviews has to know who has one, so they only miss the scores.
 */
function withoutOthers(reviews: Review[], ownId: number | undefined, canMove: boolean): Review[] {
  return canMove
    ? reviews.map((review) => ({ ...review, scores: null, score: null }))
    : reviews.filter(({ reviewer }) => reviewer.id === ownId);
}
