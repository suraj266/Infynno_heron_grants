import { useMutation } from '@tanstack/react-query';
import { UserRoundX } from 'lucide-react';
import { addReviewerMutation } from '../../api/reviews';
import { EmptyState } from '../../components/EmptyState';
import { useToast } from '../../components/toastContext';
import { PersonForm } from './PersonForm';
import { ReviewerDialog } from './ReviewerDialog';

interface AddReviewerDialogProps {
  applicationId: number;
  onClose: () => void;
}

/** Adds a person to the named people who can review one application. */
export function AddReviewerDialog({ applicationId, onClose }: AddReviewerDialogProps) {
  const showToast = useToast();
  const { mutateAsync: add } = useMutation(addReviewerMutation);

  return (
    <ReviewerDialog title="Add a person" applicationId={applicationId} onClose={onClose}>
      {({ addable }) =>
        addable.length === 0 ? (
          <EmptyState icon={UserRoundX}>
            There is nobody to add. Every other Reviewer and Admin can already review this
            application, sent it to review, has a conflict of interest, or may have seen the scores
            of others. Add a new user first.
          </EmptyState>
        ) : (
          <PersonForm
            candidates={addable}
            label="Person"
            hint="They can review this application only. The rule itself doesn't change."
            submitLabel="Add person"
            busyLabel="Adding"
            onChoose={async ({ id, name }) => {
              await add({ applicationId, userId: id });
              showToast(`${name} can now review this.`);
            }}
            onClose={onClose}
          />
        )
      }
    </ReviewerDialog>
  );
}
