import { useQuery } from '@tanstack/react-query';
import { MessageSquare } from 'lucide-react';
import { commentsQuery } from '../../api/comments';
import { EmptyState } from '../../components/EmptyState';
import { Loading } from '../../components/Loading';
import { LoadingFailed } from '../../components/LoadingFailed';
import { CommentForm } from './CommentForm';
import { CommentList } from './CommentList';
import styles from './CommentsTab.module.css';

/** What people write to each other about one application, and a field to join in. */
export function CommentsTab({ applicationId }: { applicationId: number }) {
  const { data, error, refetch } = useQuery({
    ...commentsQuery(applicationId),
    // Shown in the tab, so that the rest of the application stays usable.
    throwOnError: false,
  });

  if (!data) {
    return error ? <LoadingFailed error={error} onRetry={() => void refetch()} /> : <Loading />;
  }
  const { comments, areOthersHidden, mentionable } = data;
  return (
    <div className={styles.tab}>
      {areOthersHidden && (
        <p className={styles.note}>
          Comments by others are left out until you have given your review.
        </p>
      )}
      {comments.length > 0 && <CommentList comments={comments} />}
      {comments.length === 0 && !areOthersHidden && (
        <EmptyState icon={MessageSquare}>Nobody has commented on this application yet.</EmptyState>
      )}
      <CommentForm applicationId={applicationId} mentionable={mentionable} />
    </div>
  );
}
