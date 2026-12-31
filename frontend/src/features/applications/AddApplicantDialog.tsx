import type { Applicant } from '@heron/shared';
import { Dialog } from '../../components/Dialog';
import { NewApplicantForm } from '../applicants/NewApplicantForm';

interface AddApplicantDialogProps {
  /** What the name field starts with. */
  name: string;
  /** Has to take the dialog off the page, like `onClose`. */
  onAdded: (applicant: Applicant) => void;
  onClose: () => void;
}

/** Adds an applicant without leaving the application that is from them. */
export function AddApplicantDialog({ name, onAdded, onClose }: AddApplicantDialogProps) {
  return (
    <Dialog title="New applicant" onClose={onClose}>
      <NewApplicantForm name={name} onAdded={onAdded} onCancel={onClose} />
    </Dialog>
  );
}
