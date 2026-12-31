import type { Applicant } from '@heron/shared';
import { Drawer } from '../../components/Drawer';
import { useToast } from '../../components/toastContext';
import { NewApplicantForm } from './NewApplicantForm';

interface NewApplicantDrawerProps {
  onAdded: (applicant: Applicant) => void;
  onClose: () => void;
}

/** Adds an applicant. */
export function NewApplicantDrawer({ onAdded, onClose }: NewApplicantDrawerProps) {
  const showToast = useToast();

  function handleAdded(applicant: Applicant) {
    showToast(`${applicant.name} added.`);
    onAdded(applicant);
  }

  return (
    <Drawer title="New applicant" onClose={onClose}>
      <NewApplicantForm onAdded={handleAdded} onCancel={onClose} />
    </Drawer>
  );
}
