/** SQL for the comments on applications, and for who can read them. */
import type { ApplicationComment, NamedRecord } from '@heron/shared';
import { expressionBuilder } from 'kysely';
import { insertedId, type Database, type Transaction } from '../../infrastructure/database.js';
import type { Tables } from '../../infrastructure/database-tables.js';
import { isVisibleToPerson } from '../applications/application-access.js';
import type { UserActor } from '../auth/permissions.js';
import { couldStillReview, personWith } from '../reviews/review-eligibility.js';

interface NewComment {
  applicationId: number;
  authorId: number;
  body: string;
  mentionedUserIds: readonly number[];
}

/** Saves a comment with whom it mentions, and returns its id. */
export async function insertComment(
  tx: Transaction,
  organisationId: number,
  { applicationId, authorId, body, mentionedUserIds }: NewComment,
): Promise<number> {
  const result = await tx
    .insertInto('application_comments')
    .values({ org_id: organisationId, application_id: applicationId, author_id: authorId, body })
    .executeTakeFirstOrThrow();
  const commentId = insertedId(result);
  if (mentionedUserIds.length > 0) {
    await tx
      .insertInto('comment_mentions')
      .values(
        mentionedUserIds.map((userId) => ({
          org_id: organisationId,
          comment_id: commentId,
          user_id: userId,
        })),
      )
      .execute();
  }
  return commentId;
}

/**
 * The comments on an application that this person may read, oldest first. Someone who could still
 * review it gets only their own, just as they don't get the scores of others.
 */
export async function listComments(
  db: Database,
  { organisationId, ...user }: UserActor,
  applicationId: number,
): Promise<ApplicationComment[]> {
  const rows = await selectComments(db, organisationId)
    .innerJoin('applications', (join) =>
      join
        .onRef('applications.org_id', '=', 'comment.org_id')
        .onRef('applications.id', '=', 'comment.application_id'),
    )
    .where('comment.application_id', '=', applicationId)
    .where((eb) =>
      eb.or([
        eb('comment.author_id', '=', user.userId),
        eb.not(couldStillReview(personWith(user))),
      ]),
    )
    .orderBy('comment.id')
    .execute();
  const mentions = await loadMentions(
    db,
    organisationId,
    rows.map(({ id }) => id),
  );
  return rows.map(({ id, at, authorId, authorName, body }) => ({
    id,
    at: at.toISOString(),
    author: { id: authorId, name: authorName },
    body,
    mentions: mentions.get(id) ?? [],
  }));
}

/** One comment with its author, for the email about it. */
export function findComment(
  db: Database,
  organisationId: number,
  commentId: number,
): Promise<{ authorName: string; body: string } | undefined> {
  return selectComments(db, organisationId).where('comment.id', '=', commentId).executeTakeFirst();
}

function selectComments(db: Database, organisationId: number) {
  return db
    .selectFrom('application_comments as comment')
    .innerJoin('users as author', (join) =>
      join
        .onRef('author.org_id', '=', 'comment.org_id')
        .onRef('author.id', '=', 'comment.author_id'),
    )
    .select([
      'comment.id',
      'comment.created_at as at',
      'comment.body',
      'author.id as authorId',
      'author.name as authorName',
    ])
    .where('comment.org_id', '=', organisationId);
}

/** Whom each of these comments mentions, sorted by name. */
async function loadMentions(
  db: Database,
  organisationId: number,
  commentIds: readonly number[],
): Promise<Map<number, NamedRecord[]>> {
  if (commentIds.length === 0) return new Map();
  const rows = await db
    .selectFrom('comment_mentions as mention')
    .innerJoin('users', (join) =>
      join.onRef('users.org_id', '=', 'mention.org_id').onRef('users.id', '=', 'mention.user_id'),
    )
    .select(['mention.comment_id', 'users.id', 'users.name'])
    .where('mention.org_id', '=', organisationId)
    .where('mention.comment_id', 'in', commentIds)
    .orderBy('users.name')
    .orderBy('users.id')
    .execute();
  const mentions = new Map<number, NamedRecord[]>();
  for (const [commentId, people] of Map.groupBy(rows, ({ comment_id }) => comment_id)) {
    mentions.set(
      commentId,
      people.map(({ id, name }) => ({ id, name })),
    );
  }
  return mentions;
}

/**
 * Whom this person can mention on an application, sorted by name: everyone else who can sign in and
 * read all its comments. Nobody is called to something that is kept from them.
 */
export function listMentionable(
  db: Database,
  { organisationId, userId }: UserActor,
  applicationId: number,
): Promise<NamedRecord[]> {
  const eb = expressionBuilder<Tables, 'users' | 'roles'>();
  const person = { id: eb.ref('users.id'), role: eb.ref('roles.code') };
  return db
    .selectFrom('applications')
    .innerJoin('users', 'users.org_id', 'applications.org_id')
    .innerJoin('roles', (join) =>
      join.onRef('roles.org_id', '=', 'users.org_id').onRef('roles.id', '=', 'users.role_id'),
    )
    .select(['users.id', 'users.name'])
    .where('applications.org_id', '=', organisationId)
    .where('applications.id', '=', applicationId)
    .where('users.id', '!=', userId)
    .where('users.deactivated_at', 'is', null)
    .where(isVisibleToPerson(person))
    .where(eb.not(couldStillReview(person)))
    .orderBy('users.name')
    .orderBy('users.id')
    .execute();
}
