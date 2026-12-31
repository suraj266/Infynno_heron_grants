import {
  DEFAULT_RULE_NAME,
  formatMoney,
  type AcceptLateInput,
  type ApplicationDetail,
  type AwardApplicationInput,
  type DeclineApplicationInput,
  type SendToReviewInput,
} from '@heron/shared';
import { AppError, invalidFields } from '../../errors.js';
import type { Database, Transaction } from '../../infrastructure/database.js';
import { readDatabaseTime } from '../../infrastructure/database-time.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { getApplicant } from '../applicants/applicants.repository.js';
import { recordAudit } from '../audit/record-audit.js';
import type { Actor, UserActor } from '../auth/permissions.js';
import { emailAboutOpenPlace } from '../emails/queue-emails.js';
import { lockOrganisationForShare } from '../organisations/organisations.repository.js';
import { insertNamedReviewers } from '../reviews/reviews.repository.js';
import { addAward, getRound } from '../rounds/rounds.repository.js';
import { choosePlan, type PlanDecision } from '../rules/choose-plan.js';
import type { RuleFacts } from '../rules/match-rule.js';
import { toDecidingRule } from '../rules/rule-parts.js';
import { listRules } from '../rules/rules.repository.js';
import { lockForChange, type ChangeRequest } from './application-changes.js';
import { getApplicationDetail } from './application-detail.js';
import { updateApplication, type LockedApplication } from './applications.repository.js';
import { changeState, type StateChange } from './change-state.js';

/** The decisions that take an application from Eligibility to an award, or end it. */
export interface DecisionsService {
  /** Lets an application go to review although it came in after its round had closed. */
  acceptLate(
    actor: Actor,
    applicationId: number,
    input: AcceptLateInput,
    requestId: string,
  ): Promise<ApplicationDetail>;
  /**
   * Ends Eligibility. The review rules decide which reviews the application needs, or decline it.
   * Whoever does this can never review the application, so it has to be a person.
   */
  sendToReview(
    actor: UserActor,
    applicationId: number,
    input: SendToReviewInput,
    requestId: string,
  ): Promise<ApplicationDetail>;
  /** Declines an application as ineligible, or after its reviews. */
  decline(
    actor: Actor,
    applicationId: number,
    input: DeclineApplicationInput,
    requestId: string,
  ): Promise<ApplicationDetail>;
  /** Awards a grant, of at most the amount requested and what is left of the round's budget. */
  award(
    actor: Actor,
    applicationId: number,
    input: AwardApplicationInput,
    requestId: string,
  ): Promise<ApplicationDetail>;
}

/** Creates the service for decisions about applications. */
export function createDecisionsService(db: Database): DecisionsService {
  /** Makes a change with everything that is the same for each of them. */
  function change(
    request: ChangeRequest,
    apply: (tx: Transaction, application: LockedApplication) => Promise<void>,
  ): Promise<ApplicationDetail> {
    const { actor, applicationId } = request;
    return withTransaction(db, async (tx) => {
      // The organisation before the application, as everywhere.
      await lockOrganisationForShare(tx, actor.organisationId);
      await apply(tx, await lockForChange(tx, request));
      return getApplicationDetail(tx, actor, applicationId);
    });
  }

  return {
    acceptLate(actor, applicationId, { version, reason }, requestId) {
      const request: ChangeRequest = {
        action: 'accept_late',
        actor,
        applicationId,
        version,
        requestId,
      };
      return change(request, async (tx) => {
        await updateApplication(tx, actor.organisationId, applicationId, {
          lateAcceptedAt: await readDatabaseTime(tx),
          lateAcceptedReason: reason,
        });
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'application.late_accepted',
          entityType: 'application',
          entityId: applicationId,
          applicationId,
          changes: { reason: { from: null, to: reason } },
        });
      });
    },

    sendToReview(actor, applicationId, { version }, requestId) {
      const { organisationId, userId } = actor;
      const request: ChangeRequest = {
        action: 'send_to_review',
        actor,
        applicationId,
        version,
        requestId,
      };
      return change(request, async (tx, application) => {
        const facts = await readRuleFacts(tx, organisationId, application);
        const decision = choosePlan(await listRules(tx, organisationId), facts);
        const { outcome } = decision;
        if (outcome.type === 'require_reviews' && outcome.group === 'users') {
          const userIds = outcome.people.map(({ id }) => id);
          await insertNamedReviewers(tx, organisationId, applicationId, userIds);
        }
        const move = toMove(decision, { userId, now: await readDatabaseTime(tx) });
        await changeState(tx, application, move, request);
        if (move.to === 'in_review') {
          await emailAboutOpenPlace(tx, { organisationId, applicationId });
        }
      });
    },

    decline(actor, applicationId, { version, reason }, requestId) {
      const request: ChangeRequest = {
        action: 'decline',
        actor,
        applicationId,
        version,
        requestId,
      };
      return change(request, async (tx, application) => {
        const move: StateChange = {
          to: 'declined',
          fields: { declineReason: reason, decidedAt: await readDatabaseTime(tx) },
          changes: { declineReason: { from: null, to: reason } },
        };
        await changeState(tx, application, move, request);
      });
    },

    award(actor, applicationId, { version, amountMinor }, requestId) {
      const { organisationId } = actor;
      const request: ChangeRequest = { action: 'award', actor, applicationId, version, requestId };
      return change(request, async (tx, application) => {
        const { roundId, currency } = application;
        const requestedMinor = requestedAmountOf(application);
        if (amountMinor > requestedMinor) {
          const requested = formatMoney(requestedMinor, currency);
          throw invalidFields({
            amountMinor: `The award can't be more than the ${requested} requested`,
          });
        }
        if (!(await addAward(tx, organisationId, roundId, amountMinor))) {
          const { budgetMinor, awardedMinor } = await getRound(tx, organisationId, roundId);
          throw budgetExceeded(budgetMinor - awardedMinor, currency);
        }
        const move: StateChange = {
          to: 'awarded',
          fields: { awardedMinor: amountMinor, decidedAt: await readDatabaseTime(tx) },
          changes: { awardedMinor: { from: null, to: amountMinor } },
        };
        await changeState(tx, application, move, request);
      });
    },
  };
}

/** The most that the grant can be. */
function requestedAmountOf({ id, amountRequestedMinor }: LockedApplication): number {
  // The table has a CHECK that makes sure of it for every scored application.
  if (amountRequestedMinor === null) throw new Error(`Application ${id} asks for no amount`);
  return amountRequestedMinor;
}

/** What the conditions of the rules look at. */
async function readRuleFacts(
  db: Database,
  organisationId: number,
  { id, applicantId, amountRequestedMinor, programme }: LockedApplication,
): Promise<RuleFacts> {
  // Asking whether it is ready for review has already refused this, with a message for people.
  if (applicantId === null || amountRequestedMinor === null || programme === null) {
    throw new Error(`Application ${id} lacks a value that the rules need`);
  }
  const { type } = await getApplicant(db, organisationId, applicantId);
  return { amountMinor: amountRequestedMinor, programme, applicantType: type, applicantId };
}

/**
 * The move that a decision of the rules leads to. It copies everything about that decision to the
 * application, so that editing or deleting the rule later changes nothing for it
 * (docs/decisions/013-review-rules.md).
 */
function toMove(
  { rule, outcome }: PlanDecision,
  { userId, now }: { userId: number; now: Date },
): StateChange {
  const decidingRule = rule ? { ruleId: rule.id, ruleSnapshot: toDecidingRule(rule) } : {};
  const ruleChange = { rule: { from: null, to: rule?.name ?? DEFAULT_RULE_NAME } };

  if (outcome.type === 'decline') {
    return {
      to: 'declined',
      fields: { ...decidingRule, declineReason: outcome.reason, decidedAt: now },
      changes: { ...ruleChange, declineReason: { from: null, to: outcome.reason } },
    };
  }
  const { reviews, group, priority } = outcome;
  return {
    to: 'in_review',
    fields: {
      ...decidingRule,
      sentToReviewAt: now,
      sentToReviewBy: userId,
      requiredReviews: reviews,
      reviewGroup: group,
      priority,
    },
    changes: {
      ...ruleChange,
      requiredReviews: { from: null, to: reviews },
      reviewGroup: { from: null, to: group },
      priority: { from: null, to: priority },
    },
  };
}

function budgetExceeded(remainingMinor: number, currency: string): AppError {
  const remaining = formatMoney(remainingMinor, currency);
  return new AppError(
    'conflict',
    'budget_exceeded',
    `This award would take the round over its budget. ${remaining} is left.`,
    { details: { remaining_minor: remainingMinor } },
  );
}
