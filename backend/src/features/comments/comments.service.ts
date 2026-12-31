import type { AddCommentInput, ApplicationComments } from '@heron/shared';
import { invalidFields } from '../../errors.js';
import type { Database } from '../../infrastructure/database.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { requireVisible } from '../applications/application-access.js';
import { recordAudit } from '../audit/record-audit.js';
import type { UserActor } from '../auth/permissions.js';
import { emailAboutMention } from '../emails/queue-emails.js';
import { areReviewsHidden } from '../reviews/review-eligibility.js';
import { insertComment, listComments, listMentionable } from './comments.repository.js';

/** What people write to each other about an application. Everyone who may see it can take part. */
export interface CommentsService {
  /** The comments that this person may read, and whom they can mention in one of their own. */
  list(actor: UserActor, applicationId: number): Promise<ApplicationComments>;
  /** Adds a comment, and sends an email to everyone it mentions. */
  add(
    actor: UserActor,
    applicationId: number,
    input: AddCommentInput,
    requestId: string,
  ): Promise<ApplicationComments>;
}

/** Creates the comments service. */
export function createCommentsService(db: Database): CommentsService {
  return {
    async list(actor, applicationId) {
      await requireVisible(db, actor, applicationId);
      return readComments(db, actor, applicationId);
    },

    add(actor, applicationId, { body, mentionedUserIds: givenIds }, requestId) {
      const { organisationId, userId: authorId } = actor;
      const mentionedUserIds = [...new Set(givenIds)];
      return withTransaction(db, async (tx) => {
        await requireVisible(tx, actor, applicationId);
        if (mentionedUserIds.length > 0) {
          const mentionable = await listMentionable(tx, actor, applicationId);
          const canBeMentioned = new Set(mentionable.map(({ id }) => id));
          // The same answer for someone who doesn't exist, so that nobody can look for conflicts.
          if (!mentionedUserIds.every((id) => canBeMentioned.has(id))) {
            throw invalidFields({
              mentionedUserIds: "You mentioned someone who can't read the comments here",
            });
          }
        }
        const commentId = await insertComment(tx, organisationId, {
          applicationId,
          authorId,
          body,
          mentionedUserIds,
        });
        // Without the text, because the history is also for people who may not read it yet.
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'comment.added',
          entityType: 'comment',
          entityId: commentId,
          applicationId,
        });
        await emailAboutMention(tx, mentionedUserIds, { organisationId, applicationId, commentId });
        return readComments(tx, actor, applicationId);
      });
    },
  };
}

async function readComments(
  db: Database,
  actor: UserActor,
  applicationId: number,
): Promise<ApplicationComments> {
  return {
    comments: await listComments(db, actor, applicationId),
    areOthersHidden: await areReviewsHidden(db, actor, applicationId),
    mentionable: await listMentionable(db, actor, applicationId),
  };
}
