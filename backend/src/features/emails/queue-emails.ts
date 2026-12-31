/**
 * Who gets an email when (docs/04-workflow-and-rules.md). Each function runs in the transaction of
 * the change it is about, so an email is queued if and only if that change is saved.
 */
import { idSchema } from '@heron/shared';
import { z } from 'zod';
import type { Transaction } from '../../infrastructure/database.js';
import { enqueueJob } from '../../jobs/jobs.repository.js';
import { findAvailableReviewers } from '../reviews/review-eligibility.js';
import { ROLE_OF_GROUP } from '../users/review-groups.js';
import { listActiveUserIds } from '../users/users.repository.js';

const recipient = { organisationId: idSchema, userId: idSchema };

/**
 * One email to one person, so that a bad address doesn't cause repeats for everyone else. It only
 * has ids: the text is made when it is sent, and no personal data stays behind in the queue.
 */
export const emailJobSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.enum([
      /** They can take a place that is open. */
      'review_needed',
      /** An Admin gave them a review that someone else had taken. */
      'review_moved',
      /** A place is open, and nobody can take it. */
      'reviewer_missing',
      'application_scored',
    ]),
    ...recipient,
    applicationId: idSchema,
  }),
  z.object({
    type: z.literal('mentioned'),
    ...recipient,
    applicationId: idSchema,
    /** The comment that mentions them. */
    commentId: idSchema,
  }),
  z.object({
    type: z.literal('bank_account_changed'),
    ...recipient,
    applicantId: idSchema,
    /** Which of the applicant's bank accounts it is about. */
    version: z.int().positive(),
  }),
]);
export type EmailJob = z.infer<typeof emailJobSchema>;

/** What an email is about: which organisation and application. */
interface ApplicationKey {
  organisationId: number;
  applicationId: number;
}

/** Asks everyone who can take a place on this application, or tells all Admins that nobody can. */
export async function emailAboutOpenPlace(
  tx: Transaction,
  { organisationId, applicationId }: ApplicationKey,
): Promise<void> {
  const reviewers = await findAvailableReviewers(tx, organisationId, applicationId);
  if (reviewers.length > 0) {
    const userIds = reviewers.map(({ id }) => id);
    await queueForEach(tx, userIds, { type: 'review_needed', organisationId, applicationId });
  } else {
    const adminIds = await listAdminIds(tx, organisationId);
    await queueForEach(tx, adminIds, { type: 'reviewer_missing', organisationId, applicationId });
  }
}

/** Asks one person for a review, because someone has just added them to the application's group. */
export function emailAddedReviewer(
  tx: Transaction,
  userId: number,
  key: ApplicationKey,
): Promise<void> {
  return queueForEach(tx, [userId], { type: 'review_needed', ...key });
}

/** Tells someone that a review was moved to them. */
export function emailNewReviewer(
  tx: Transaction,
  userId: number,
  key: ApplicationKey,
): Promise<void> {
  return queueForEach(tx, [userId], { type: 'review_moved', ...key });
}

/** Tells whoever sent an application to review that all its reviews are in. */
export function emailAboutScore(
  tx: Transaction,
  senderId: number,
  key: ApplicationKey,
): Promise<void> {
  return queueForEach(tx, [senderId], { type: 'application_scored', ...key });
}

/** Tells everyone whom a comment mentions. */
export function emailAboutMention(
  tx: Transaction,
  mentionedUserIds: readonly number[],
  comment: ApplicationKey & { commentId: number },
): Promise<void> {
  return queueForEach(tx, mentionedUserIds, { type: 'mentioned', ...comment });
}

/** Tells all Admins, also the one who did it, because the next payment goes to this account. */
export async function emailAboutBankAccount(
  tx: Transaction,
  { organisationId, ...account }: { organisationId: number; applicantId: number; version: number },
): Promise<void> {
  const adminIds = await listAdminIds(tx, organisationId);
  await queueForEach(tx, adminIds, { type: 'bank_account_changed', organisationId, ...account });
}

function listAdminIds(tx: Transaction, organisationId: number): Promise<number[]> {
  return listActiveUserIds(tx, organisationId, ROLE_OF_GROUP.admins);
}

/** A job without the person it is for. Distributed, so that each kind keeps its own fields. */
type EmailForMany<Job = EmailJob> = Job extends unknown ? Omit<Job, 'userId'> : never;

async function queueForEach(
  tx: Transaction,
  userIds: readonly number[],
  email: EmailForMany,
): Promise<void> {
  for (const userId of userIds) {
    await enqueueJob(tx, { queue: 'email', payload: { ...email, userId } });
  }
}
