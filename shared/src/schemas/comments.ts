import { z } from 'zod';
import { idSchema, textBlockSchema, type NamedRecord } from './common.js';

/** The longest comment, which is as much as its column in the database holds. */
const MAX_COMMENT_LENGTH = 2000;

/** Each of them gets an email, so nobody can write to a whole organisation by accident. */
const MAX_MENTIONS = 50;

/** Body of `POST /api/applications/{id}/comments` */
export const addCommentSchema = z.object({
  body: textBlockSchema({ maxLength: MAX_COMMENT_LENGTH, emptyMessage: 'Write a comment' }),
  /** Whom the text mentions, as "@" and their name. */
  mentionedUserIds: z
    .array(idSchema)
    .max(MAX_MENTIONS, `Mention at most ${MAX_MENTIONS} people`)
    .default([]),
});
export type AddCommentInput = z.infer<typeof addCommentSchema>;

/** What someone wrote about an application. */
export interface ApplicationComment {
  id: number;
  at: string;
  author: NamedRecord;
  body: string;
  mentions: NamedRecord[];
}

/** `GET /api/applications/{id}/comments`, the oldest first. */
export interface ApplicationComments {
  comments: ApplicationComment[];
  /**
   * True for someone who could still give a review: they get only their own comments, because those
   * of others can give away what a reviewer thinks.
   */
  areOthersHidden: boolean;
  /** Whom this person can mention: everyone else who can read all the comments. */
  mentionable: NamedRecord[];
}
