import type { ApplicationComment } from '@heron/shared';
import { Avatar } from '../../components/Avatar';
import { formatDateTime } from '../../lib/dates';
import { useCurrentUser } from '../auth/currentUser';
import styles from './CommentList.module.css';
import { splitByMentions } from './mentions';

/** What people wrote, one below the other: who, when and what. */
export function CommentList({ comments }: { comments: readonly ApplicationComment[] }) {
  const { timezone } = useCurrentUser();
  return (
    <ol className={styles.comments} aria-label="Comments">
      {comments.map((comment) => (
        <li key={comment.id} className={styles.comment}>
          <Avatar name={comment.author.name} />
          <div className={styles.content}>
            <div className={styles.heading}>
              <strong className={styles.author}>{comment.author.name}</strong>
              <time className={styles.time} dateTime={comment.at}>
                {formatDateTime(comment.at, timezone)}
              </time>
            </div>
            <p className={styles.body}>
              <CommentText comment={comment} />
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The text, with the people it mentions standing out. */
function CommentText({ comment: { body, mentions } }: { comment: ApplicationComment }) {
  return splitByMentions(body, mentions).map(({ text, isMention }, index) =>
    isMention ? (
      // The text of a comment never changes, so neither does the place of its parts.
      <span key={index} className={styles.mention}>
        {text}
      </span>
    ) : (
      text
    ),
  );
}
