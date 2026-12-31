import { Button } from './Button';
import { Dialog } from './Dialog';
import styles from './UnsavedChangesDialog.module.css';

interface UnsavedChangesDialogProps {
  onDiscard: () => void;
  onKeep: () => void;
}

/** The question before typed text is lost. */
export function UnsavedChangesDialog({ onDiscard, onKeep }: UnsavedChangesDialogProps) {
  return (
    <Dialog title="Discard your changes?" onClose={onKeep}>
      <p>What you entered hasn&apos;t been saved yet.</p>
      <div className={styles.buttons}>
        <Button variant="danger" onClick={onDiscard}>
          Discard changes
        </Button>
        <Button variant="secondary" onClick={onKeep}>
          Keep editing
        </Button>
      </div>
    </Dialog>
  );
}
