import type { Review } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { UserRoundX } from 'lucide-react';
import { moveReviewMutation } from '../../api/reviews';
import { EmptyState } from '../../components/EmptyState';
import { useToast } from '../../components/toastContext';
import { PersonForm } from './PersonForm';
import { ReviewerDialog } from './ReviewerDialog';

interface MoveReviewDialogProps {
  applicationId: number;
  /** A pending one. */
  review: Review;
  onClose: () => void;
}

/** Asks someone else for a review that hasn't been given yet. */
export function MoveReviewDialog({ applicationId, review, onClose }: MoveReviewDialogProps) {
  const showToast = useToast();
  const { mutateAsync: move } = useMutation(moveReviewMutation);

  return (
    <ReviewerDialog title="Move review" applicationId={applicationId} onClose={onClose}>
      {({ available }) =>
        available.length === 0 ? (
          <EmptyState icon={UserRoundX}>
            Nobody else can give this review. Everyone in the group already has a review here, sent
            the application to review, or has a conflict of interest.
          </EmptyState>
        ) : (
          <PersonForm
            candidates={available}
            label="Move to"
            hint={`Now with ${review.reviewer.name}, who hasn't given any scores yet.`}
            submitLabel="Move review"
            busyLabel="Moving"
            onChoose={async ({ id, name }) => {
              await move({ reviewId: review.id, reviewerId: id });
              showToast(`Review moved to ${name}.`);
            }}
            onClose={onClose}
          />
        )
      }
    </ReviewerDialog>
  );
}
