import type { ReviewerChoices } from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { reviewerChoicesQuery } from '../../api/reviews';
import { Dialog } from '../../components/Dialog';
import { Loading } from '../../components/Loading';
import { LoadingFailed } from '../../components/LoadingFailed';

interface ReviewerDialogProps {
  title: string;
  applicationId: number;
  onClose: () => void;
  /** The form, or why there is nobody to choose. */
  children: (choices: ReviewerChoices) => ReactNode;
}

/** The dialog around the choice of a reviewer. It first asks the API who that can be. */
export function ReviewerDialog({ title, applicationId, onClose, children }: ReviewerDialogProps) {
  const {
    data: choices,
    error,
    refetch,
  } = useQuery({
    ...reviewerChoicesQuery(applicationId),
    // Shown in the dialog, so that the application behind it stays.
    throwOnError: false,
  });

  return (
    <Dialog title={title} onClose={onClose}>
      {choices && children(choices)}
      {!choices && !error && <Loading />}
      {!choices && error && <LoadingFailed error={error} onRetry={() => void refetch()} />}
    </Dialog>
  );
}
