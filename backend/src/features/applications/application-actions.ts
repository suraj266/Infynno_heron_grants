/**
 * What can be done with an application, and when. The page asks for the actions to show buttons,
 * and the services ask before each change. Both answers come from here, so they always agree.
 */
import {
  isBeingRead,
  REVIEW_PREPARATIONS,
  WORKFLOW_ACTIONS,
  type ApplicationState,
  type Permission,
  type ProcessingStatus,
  type Programme,
  type ReviewPreparation,
  type WorkflowAction,
} from '@heron/shared';
import { AppError } from '../../errors.js';
import { can, notAllowed, requireCan, type Actor } from '../auth/permissions.js';

/** What decides which actions are possible. */
export interface ApplicationSituation {
  state: ApplicationState;
  processingStatus: ProcessingStatus;
  assignedOfficerId: number | null;
  applicantId: number | null;
  amountRequestedMinor: number | null;
  programme: Programme | null;
  isLate: boolean;
  isLateAccepted: boolean;
}

/** Why an action isn't possible right now, for someone who has the permission for it. */
type FindObstacle = (application: ApplicationSituation, actor: Actor) => AppError | undefined;

/**
 * The permission each action needs, or any one of several. The routes check it before they read
 * anything, and `requirePossible` checks it again.
 */
export const ACTION_PERMISSIONS: Readonly<Record<WorkflowAction, readonly Permission[]>> = {
  pick_up: ['applications.process'],
  assign: ['applications.manage_any'],
  edit: ['applications.process'],
  accept_late: ['applications.manage_any'],
  send_to_review: ['applications.process'],
  award: ['applications.decide'],
  // As ineligible, or after the reviews. The state decides which of the two it takes.
  decline: ['applications.process', 'applications.decide'],
  record_payment: ['payments.record'],
};

const OBSTACLES: Readonly<Record<WorkflowAction, FindObstacle>> = {
  pick_up: (application) => {
    if (application.state !== 'submitted') {
      return wrongState('Someone has already picked up this application');
    }
    return findReadingObstacle(application);
  },

  assign: (application) => {
    if (application.state === 'eligibility') return undefined;
    if (application.state !== 'submitted') {
      return wrongState('An application can only be assigned before it goes to review');
    }
    return findReadingObstacle(application);
  },

  edit: (application, actor) => {
    if (application.state !== 'eligibility') {
      return wrongState('An application can only be changed while its eligibility is checked');
    }
    return findAssignmentObstacle(application, actor);
  },

  accept_late: ({ state, isLate, isLateAccepted }) => {
    if (state !== 'eligibility') {
      return wrongState('A late application can only be accepted while its eligibility is checked');
    }
    if (!isLate) return wrongState("This application isn't late");
    if (isLateAccepted) return wrongState('This late application has already been accepted');
    return undefined;
  },

  send_to_review: (application, actor) => {
    if (application.state !== 'eligibility') {
      return wrongState('Only an application whose eligibility is checked can go to review');
    }
    const obstacle = findAssignmentObstacle(application, actor);
    if (obstacle) return obstacle;
    const missing = findReviewPreparations(application);
    return missing.length > 0 ? notReadyForReview(missing) : undefined;
  },

  award: ({ state }) => {
    if (state === 'scored') return undefined;
    return wrongState('Only an application with a final score can be awarded a grant');
  },

  decline: (application, actor) => {
    if (application.state === 'scored') {
      return can(actor, 'applications.decide')
        ? undefined
        : notAllowed('Only an Admin can decline an application that has been reviewed');
    }
    if (application.state !== 'eligibility') {
      return wrongState(
        'An application can only be declined during Eligibility, or once it is scored',
      );
    }
    return can(actor, 'applications.process')
      ? findAssignmentObstacle(application, actor)
      : notAllowed();
  },

  record_payment: ({ state }) => {
    if (state === 'awarded') return undefined;
    return wrongState('A payment can only be recorded for an awarded application');
  },
};

/** Throws the reason if this actor can't do this with the application right now. */
export function requirePossible(
  action: WorkflowAction,
  application: ApplicationSituation,
  actor: Actor,
): void {
  requireCan(actor, ...ACTION_PERMISSIONS[action]);
  const obstacle = OBSTACLES[action](application, actor);
  if (obstacle) throw obstacle;
}

/** Every step of the workflow that this actor could take with the application right now. */
export function availableActions(
  application: ApplicationSituation,
  actor: Actor,
): WorkflowAction[] {
  return WORKFLOW_ACTIONS.filter(
    (action) => can(actor, ...ACTION_PERMISSIONS[action]) && !OBSTACLES[action](application, actor),
  );
}

/**
 * What still has to be done before an application may go to review. The review rules, conflicts of
 * interest and the limit of the award all need these values. Empty outside Eligibility.
 */
export function findReviewPreparations(application: ApplicationSituation): ReviewPreparation[] {
  if (application.state !== 'eligibility') return [];
  const isMissing: Record<ReviewPreparation, boolean> = {
    link_applicant: application.applicantId === null,
    enter_amount: application.amountRequestedMinor === null,
    choose_programme: application.programme === null,
    accept_late: application.isLate && !application.isLateAccepted,
  };
  return REVIEW_PREPARATIONS.filter((preparation) => isMissing[preparation]);
}

const PREPARATIONS_IN_WORDS: Readonly<Record<ReviewPreparation, string>> = {
  link_applicant: 'link it to an applicant',
  enter_amount: 'enter the amount requested',
  choose_programme: 'choose a programme',
  accept_late: 'let an Admin accept it, because it came in late',
};

function notReadyForReview(missing: readonly ReviewPreparation[]): AppError {
  const steps = missing.map((preparation) => PREPARATIONS_IN_WORDS[preparation]).join('; ');
  return new AppError(
    'conflict',
    'not_ready_for_review',
    `Before this application can go to review: ${steps}`,
    { details: { missing } },
  );
}

/** The application's state doesn't allow this. */
export function wrongState(message: string): AppError {
  return new AppError('conflict', 'wrong_state', message);
}

/** During Eligibility one person is responsible, and only an Admin can act for them. */
function findAssignmentObstacle(
  { assignedOfficerId }: ApplicationSituation,
  actor: Actor,
): AppError | undefined {
  const isAssigned = actor.type === 'user' && actor.userId === assignedOfficerId;
  if (isAssigned || can(actor, 'applications.manage_any')) return undefined;
  return new AppError(
    'forbidden',
    'not_assigned',
    'This application is assigned to someone else, so only they or an Admin can change it',
  );
}

/** Until reading ends, the system itself still fills in the values that people would check. */
function findReadingObstacle({ processingStatus }: ApplicationSituation): AppError | undefined {
  if (!isBeingRead(processingStatus)) return undefined;
  return new AppError(
    'conflict',
    'still_reading',
    'This PDF is still being read. Try again in a few seconds.',
  );
}
