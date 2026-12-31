import {
  formatMoney,
  PRIORITY_LABELS,
  PROGRAMME_LABELS,
  ROLE_PERMISSIONS,
  type User,
} from '@heron/shared';
import type { Database } from '../../infrastructure/database.js';
import {
  findBankAccountChange,
  type BankAccountChange,
} from '../applicants/bank-accounts.repository.js';
import { canSeeApplication } from '../applications/application-access.js';
import { getApplication, type StoredApplication } from '../applications/applications.repository.js';
import { can, type UserActor } from '../auth/permissions.js';
import { findComment } from '../comments/comments.repository.js';
import {
  areReviewsHidden,
  canTakePlace,
  findAvailableReviewers,
  hasPendingReview,
  meetsCondition,
  personWith,
} from '../reviews/review-eligibility.js';
import { ROLE_OF_GROUP } from '../users/review-groups.js';
import type { EmailJob } from './queue-emails.js';
import type { EmailContent } from './render-email.js';

/**
 * Writes an email with what is true now. Returns undefined if there is no reason for it any more:
 * a lot can happen while it waits, and nobody should be asked for a review that they can't give,
 * or hear about an application that they may not see.
 */
export async function composeEmail(
  db: Database,
  job: EmailJob,
  recipient: User,
): Promise<EmailContent | undefined> {
  const { organisationId } = job;
  if (job.type === 'bank_account_changed') {
    if (!isAdmin(recipient)) return undefined;
    const change = await findBankAccountChange(db, organisationId, job);
    return change && bankAccountChanged(change, recipient.timezone);
  }

  const { applicationId } = job;
  const actor: UserActor = {
    type: 'user',
    organisationId,
    userId: recipient.id,
    role: recipient.role,
    permissions: ROLE_PERMISSIONS[recipient.role],
  };
  if (!(await canSeeApplication(db, actor, applicationId))) return undefined;
  const application = await getApplication(db, organisationId, applicationId);

  switch (job.type) {
    case 'review_needed': {
      const condition = canTakePlace(personWith(actor));
      const canTake = await meetsCondition(db, organisationId, applicationId, condition);
      return canTake ? reviewNeeded(application) : undefined;
    }
    case 'review_moved': {
      const condition = hasPendingReview(personWith(actor));
      const isTheirs = await meetsCondition(db, organisationId, applicationId, condition);
      return isTheirs ? reviewMoved(application) : undefined;
    }
    case 'reviewer_missing': {
      if (!isAdmin(recipient) || !hasOpenPlace(application)) return undefined;
      const available = await findAvailableReviewers(db, organisationId, applicationId);
      return available.length === 0 ? reviewerMissing(application) : undefined;
    }
    case 'application_scored':
      // Also when an Admin was faster and has decided already. Only a score that is gone is no news.
      return application.finalScore === null ? undefined : applicationScored(application);
    case 'mentioned': {
      // They may have been asked for a review since, and get to read the comments after that.
      if (await areReviewsHidden(db, actor, applicationId)) return undefined;
      const comment = await findComment(db, organisationId, job.commentId);
      const path = can(actor, 'applications.view_all') ? 'applications' : 'reviews';
      return comment && mentioned(application, comment, `/${path}/${applicationId}`);
    }
  }
}

function isAdmin({ role }: User): boolean {
  return role === ROLE_OF_GROUP.admins;
}

function hasOpenPlace({ state, activeReviews, requiredReviews }: StoredApplication): boolean {
  return state === 'in_review' && requiredReviews !== null && activeReviews < requiredReviews;
}

function reviewNeeded(application: StoredApplication): EmailContent {
  return {
    subject: `Review needed: ${titleOf(application)}`,
    paragraphs: [
      'An application is waiting for a review, and you can give it.',
      describe(application),
      'Take the place if you have time for it. The first to do so gets it.',
    ],
    link: { label: 'Open the application', path: `/reviews/${application.id}` },
  };
}

function reviewMoved(application: StoredApplication): EmailContent {
  return {
    subject: `Your review is needed: ${titleOf(application)}`,
    paragraphs: [
      'An Admin has given you a review that someone else had taken. The place is yours already.',
      describe(application),
    ],
    link: { label: 'Give your scores', path: `/reviews/${application.id}` },
  };
}

function reviewerMissing(application: StoredApplication): EmailContent {
  return {
    subject: `Nobody can review: ${titleOf(application)}`,
    paragraphs: [
      'An application is waiting for a review, but nobody can give it.',
      describe(application),
      application.reviewGroup === 'users'
        ? 'Add someone to the reviewers of this application, so that it can go on.'
        : 'Add a user who can review it, so that it can go on.',
    ],
    link: { label: 'Open the application', path: `/applications/${application.id}` },
  };
}

function applicationScored(application: StoredApplication): EmailContent {
  const { state, finalScore } = application;
  const next = state === 'scored' ? ' An Admin can now decide on it.' : '';
  return {
    subject: `Scored: ${titleOf(application)}`,
    paragraphs: [
      'All reviews of an application that you sent to review are in.',
      describe(application),
      `Its final score is ${finalScore} out of 10.${next}`,
    ],
    link: { label: 'Open the application', path: `/applications/${application.id}` },
  };
}

function mentioned(
  application: StoredApplication,
  { authorName, body }: { authorName: string; body: string },
  path: string,
): EmailContent {
  return {
    subject: `${authorName} mentioned you: ${titleOf(application)}`,
    paragraphs: [
      `${authorName} mentioned you in a comment on an application.`,
      describe(application),
      ...body.split(/\n+/),
    ],
    link: { label: 'Open the application', path },
  };
}

function bankAccountChanged(
  { applicantName, savedBy, savedAt, version }: BankAccountChange,
  timezone: string,
): EmailContent {
  const time = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: timezone,
  }).format(savedAt);
  const isFirst = version === 1;
  return {
    subject: `Bank account ${isFirst ? 'entered' : 'changed'}: ${applicantName}`,
    paragraphs: [
      `${savedBy} ${isFirst ? 'entered a' : 'changed the'} bank account for ${applicantName} on ${time} (${timezone}).`,
      'Grants to this applicant are paid into this account from now on. If you did not expect this, check it with them before you pay, using contact details that you already had.',
    ],
    link: {
      label: 'Open the applicant',
      path: `/applicants?${new URLSearchParams({ search: applicantName }).toString()}`,
    },
  };
}

function titleOf({ id, projectTitle }: StoredApplication): string {
  return projectTitle ?? `Application ${id}`;
}

/** The facts that help someone decide how soon to look at it. */
function describe(application: StoredApplication): string {
  const { applicant, applicantName, programme, amountRequestedMinor, priority, round } =
    application;
  const by = applicant?.name ?? applicantName;
  const facts = [
    programme && PROGRAMME_LABELS[programme],
    amountRequestedMinor !== null &&
      `${formatMoney(amountRequestedMinor, round.currency)} requested`,
    priority && `${PRIORITY_LABELS[priority].toLowerCase()} priority`,
  ].filter(Boolean);
  return `"${titleOf(application)}"${by ? ` by ${by}` : ''}: ${facts.join(', ')}.`;
}
