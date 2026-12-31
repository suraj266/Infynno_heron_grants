import {
  finalScoreInHundredths,
  formatFinalScore,
  reviewScoreInTenths,
  type AddReviewerInput,
  type ApplicationDetail,
  type MoveReviewInput,
  type PagingInput,
  type ReviewerChoices,
  type SubmitReviewInput,
  type ToReviewList,
} from '@heron/shared';
import { AppError, invalidFields, notSignedIn, recordNotFound } from '../../errors.js';
import type { Database, Transaction } from '../../infrastructure/database.js';
import { readDatabaseTime } from '../../infrastructure/database-time.js';
import { toPage } from '../../infrastructure/keyset.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { requireVisible } from '../applications/application-access.js';
import { wrongState } from '../applications/application-actions.js';
import { lockVisibleApplication } from '../applications/application-changes.js';
import { getApplicationDetail } from '../applications/application-detail.js';
import {
  lockApplication,
  updateApplication,
  type LockedApplication,
} from '../applications/applications.repository.js';
import { changeState } from '../applications/change-state.js';
import { recordAudit } from '../audit/record-audit.js';
import { requireCan, type Actor, type UserActor } from '../auth/permissions.js';
import { emailAboutScore, emailAddedReviewer, emailNewReviewer } from '../emails/queue-emails.js';
import { lockOrganisationForShare } from '../organisations/organisations.repository.js';
import { lockUser } from '../users/users.repository.js';
import {
  canTakePlace,
  findAddableReviewers,
  findAvailableReviewers,
  hasActiveReview,
  hasConflict,
  mayReview,
  meetsCondition,
  personWith,
  type Condition,
} from './review-eligibility.js';
import {
  findReview,
  getReviewStatus,
  hasScores,
  insertNamedReviewers,
  insertReview,
  listReviews,
  markVoid,
  saveScores,
} from './reviews.repository.js';
import { positionOf, readPosition } from './to-review-cursor.js';
import { countToReview, listToReview } from './to-review.repository.js';

/** Who reviews an application, and the scores they give (docs/04-workflow-and-rules.md). */
export interface ReviewsService {
  /** One page of the applications that wait for a review by the caller, the most urgent first. */
  listToReview(actor: UserActor, input: PagingInput): Promise<ToReviewList>;
  /** Takes a place on an application, so that nobody else can give this review. */
  take(actor: UserActor, applicationId: number, requestId: string): Promise<ApplicationDetail>;
  /** Gives the scores of the caller's own review. The last one moves the application to Scored. */
  submit(
    actor: UserActor,
    reviewId: number,
    scores: SubmitReviewInput,
    requestId: string,
  ): Promise<ApplicationDetail>;
  /** Gives a pending review to someone else. */
  move(
    actor: Actor,
    reviewId: number,
    input: MoveReviewInput,
    requestId: string,
  ): Promise<ApplicationDetail>;
  /** Whom a review can be moved to, and who can be added to the application's named users. */
  listReviewerChoices(actor: Actor, applicationId: number): Promise<ReviewerChoices>;
  /** Adds someone to the named users of one application. The review rule stays as it is. */
  addReviewer(
    actor: Actor,
    applicationId: number,
    input: AddReviewerInput,
    requestId: string,
  ): Promise<ApplicationDetail>;
}

/** Creates the reviews service. */
export function createReviewsService(db: Database): ReviewsService {
  return {
    async listToReview(actor, { cursor, limit }) {
      const after = cursor === undefined ? undefined : readPosition(cursor);
      const [items, total] = await Promise.all([
        listToReview(db, actor, { after, limit: limit + 1 }),
        countToReview(db, actor),
      ]);
      return { ...toPage(items, limit, positionOf), total };
    },

    take(actor, applicationId, requestId) {
      const { organisationId, userId } = actor;
      return withTransaction(db, async (tx) => {
        await lockOrganisationForShare(tx, organisationId);
        // Declaring a conflict and deactivating someone lock the user too. So neither can happen
        // between the check and taking the place.
        const user = await lockUser(tx, organisationId, userId);
        if (user?.deactivatedAt !== null) throw notSignedIn();
        const application = await lockApplication(tx, organisationId, applicationId);
        if (!application) throw recordNotFound('application');
        await requireOpenPlace(tx, { ...actor, role: user.role }, application);

        const reviewId = await insertReview(tx, organisationId, {
          applicationId,
          reviewerId: userId,
        });
        await updateApplication(tx, organisationId, applicationId, {
          activeReviews: application.activeReviews + 1,
        });
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'review.taken',
          entityType: 'review',
          entityId: reviewId,
          applicationId,
          changes: { reviewerId: { from: null, to: userId } },
        });
        return getApplicationDetail(tx, actor, applicationId);
      });
    },

    submit(actor, reviewId, scores, requestId) {
      const { organisationId, userId } = actor;
      return withTransaction(db, async (tx) => {
        await lockOrganisationForShare(tx, organisationId);
        const review = await findReview(tx, organisationId, reviewId);
        if (review?.reviewerId !== userId) throw recordNotFound('review');
        const { applicationId } = review;
        const application = await lockApplication(tx, organisationId, applicationId);
        const isHidden = hasConflict(personWith(actor));
        if (!application || (await meetsCondition(tx, organisationId, applicationId, isHidden))) {
          throw recordNotFound('review');
        }
        // nginx sends a PUT again when the answer got lost, and people press the button again.
        if (await hasScores(tx, organisationId, reviewId, scores)) {
          return getApplicationDetail(tx, actor, applicationId);
        }
        await requirePending(tx, organisationId, reviewId);

        await saveScores(tx, organisationId, reviewId, scores, await readDatabaseTime(tx));
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'review.submitted',
          entityType: 'review',
          entityId: reviewId,
          applicationId,
          changes: {
            impact: { from: null, to: scores.impact },
            feasibility: { from: null, to: scores.feasibility },
            valueForMoney: { from: null, to: scores.valueForMoney },
          },
        });
        await completeIfReviewed(tx, organisationId, application, requestId);
        return getApplicationDetail(tx, actor, applicationId);
      });
    },

    async move(actor, reviewId, { reviewerId }, requestId) {
      requireCan(actor, 'reviews.move');
      const { organisationId } = actor;
      return withTransaction(db, async (tx) => {
        await lockOrganisationForShare(tx, organisationId);
        const review = await findReview(tx, organisationId, reviewId);
        if (!review) throw recordNotFound('review');
        const { applicationId } = review;
        // As when they take a place themselves. Whether they exist is part of the check below.
        await lockUser(tx, organisationId, reviewerId);
        await lockVisibleApplication(tx, actor, applicationId);
        await requirePending(tx, organisationId, reviewId);
        const available = await findAvailableReviewers(tx, organisationId, applicationId);
        if (!available.some(({ id }) => id === reviewerId)) {
          throw invalidFields({
            reviewerId: 'Choose someone who can still review this application',
          });
        }

        // The place stays taken, so the application itself doesn't change.
        await markVoid(tx, organisationId, reviewId, 'moved', await readDatabaseTime(tx));
        const newReviewId = await insertReview(tx, organisationId, { applicationId, reviewerId });
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'review.moved',
          entityType: 'review',
          entityId: newReviewId,
          applicationId,
          changes: { reviewerId: { from: review.reviewerId, to: reviewerId } },
        });
        await emailNewReviewer(tx, reviewerId, { organisationId, applicationId });
        return getApplicationDetail(tx, actor, applicationId);
      });
    },

    async listReviewerChoices(actor, applicationId) {
      requireCan(actor, 'reviews.move');
      const { organisationId } = actor;
      await requireVisible(db, actor, applicationId);
      const [available, addable] = await Promise.all([
        findAvailableReviewers(db, organisationId, applicationId),
        findAddableReviewers(db, organisationId, applicationId),
      ]);
      return { available, addable };
    },

    async addReviewer(actor, applicationId, { userId }, requestId) {
      requireCan(actor, 'reviews.move');
      const { organisationId } = actor;
      return withTransaction(db, async (tx) => {
        await lockOrganisationForShare(tx, organisationId);
        await lockUser(tx, organisationId, userId);
        const { state, reviewGroup } = await lockVisibleApplication(tx, actor, applicationId);
        if (state !== 'in_review' || reviewGroup !== 'users') {
          throw wrongState(
            'People can only be added to an application in review that has named reviewers',
          );
        }
        const addable = await findAddableReviewers(tx, organisationId, applicationId);
        if (!addable.some(({ id }) => id === userId)) {
          throw invalidFields({ userId: 'Choose someone who could review this application' });
        }

        await insertNamedReviewers(tx, organisationId, applicationId, [userId]);
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'application.reviewer_added',
          entityType: 'application',
          entityId: applicationId,
          applicationId,
          changes: { reviewerId: { from: null, to: userId } },
        });
        await emailAddedReviewer(tx, userId, { organisationId, applicationId });
        return getApplicationDetail(tx, actor, applicationId);
      });
    },
  };
}

/**
 * Makes sure that this person can take a place, or says why not. The caller holds the locks on
 * both, so the answer stays true until the end of the transaction.
 */
async function requireOpenPlace(
  tx: Transaction,
  actor: UserActor,
  { id, state }: LockedApplication,
): Promise<void> {
  const person = personWith(actor);
  const meets = (condition: Condition) => meetsCondition(tx, actor.organisationId, id, condition);

  if (await meets(canTakePlace(person))) return;
  // Once the last place is taken, a Reviewer doesn't see the application any more. But someone who
  // could have taken it knew of it until then, and deserves to hear what happened.
  if (await meets(mayReview(person))) {
    throw new AppError(
      'conflict',
      'no_place_left',
      'Someone else has just taken the last place on this application',
    );
  }

  await requireVisible(tx, actor, id);
  if (state !== 'in_review') {
    throw wrongState('An application can only be reviewed while it is in review');
  }
  if (await meets(hasActiveReview(person))) {
    throw new AppError(
      'conflict',
      'already_reviewing',
      'You already have a review on this application',
    );
  }
  throw new AppError(
    'forbidden',
    'cannot_review',
    "You can't review this application: you sent it to review, had a conflict of interest, or " +
      "aren't in the group that reviews it",
  );
}

/** Only a review without scores can still change. The caller holds the lock on its application. */
async function requirePending(
  tx: Transaction,
  organisationId: number,
  reviewId: number,
): Promise<void> {
  const status = await getReviewStatus(tx, organisationId, reviewId);
  if (status === 'submitted') {
    throw new AppError(
      'conflict',
      'already_submitted',
      "This review has been submitted, so it can't be changed or moved any more",
    );
  }
  if (status === 'void') {
    throw new AppError(
      'conflict',
      'review_void',
      'This review no longer counts. It was moved to someone else, or its place was opened again.',
    );
  }
}

/** Works out the final score once every review that the application needs has been submitted. */
async function completeIfReviewed(
  tx: Transaction,
  organisationId: number,
  application: LockedApplication,
  requestId: string,
): Promise<void> {
  const reviews = await listReviews(tx, organisationId, application.id);
  const submitted = reviews.flatMap(({ status, scores }) =>
    status === 'submitted' && scores ? [reviewScoreInTenths(scores)] : [],
  );
  if (submitted.length !== application.requiredReviews) return;

  const finalScore = formatFinalScore(finalScoreInHundredths(submitted));
  const fields = { finalScore };
  const changes = { finalScore: { from: null, to: finalScore } };
  // Nobody decides this move, so it isn't the reviewer's but the system's.
  const actor = { type: 'system', organisationId } as const;
  await changeState(tx, application, { to: 'scored', fields, changes }, { actor, requestId });
  const { id: applicationId, sentToReviewBy } = application;
  if (sentToReviewBy !== null) {
    await emailAboutScore(tx, sentToReviewBy, { organisationId, applicationId });
  }
}
