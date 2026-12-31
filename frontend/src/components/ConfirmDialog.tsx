import { useState, type ReactNode } from 'react';
import { describeError } from '../api/errors';
import { Alert } from './Alert';
import { Button } from './Button';
import styles from './ConfirmDialog.module.css';
import { Dialog } from './Dialog';

interface ConfirmDialogProps {
  /** The question, such as "Deactivate Priya Nair?". */
  title: string;
  /** What the button does, in the same words as the question. */
  confirmLabel: string;
  /** Replaces the label while the request is on its way, such as "Deactivating". */
  busyLabel: string;
  /** Primary for what people came to do. Danger, the default, for what takes something away. */
  variant?: 'primary' | 'danger';
  /** Sends the request. The dialog closes when it is done, and shows why if it is refused. */
  onConfirm: () => Promise<unknown>;
  /** Has to take the dialog off the page. */
  onClose: () => void;
  /** What will happen, and whether it can be undone. */
  children: ReactNode;
}

/** Asks before something that is hard to undo. */
export function ConfirmDialog({
  title,
  confirmLabel,
  busyLabel,
  variant = 'danger',
  onConfirm,
  onClose,
  children,
}: ConfirmDialogProps) {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function confirm() {
    setIsBusy(true);
    setError(undefined);
    try {
      await onConfirm();
      onClose();
    } catch (refusal) {
      setError(describeError(refusal));
      setIsBusy(false);
    }
  }

  /** Not while the request is on its way: it goes on, and a refusal needs a place to be shown. */
  function close() {
    if (!isBusy) onClose();
  }

  return (
    <Dialog title={title} onClose={close}>
      <div className={styles.content}>
        <div>{children}</div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className={styles.buttons}>
          <Button
            variant={variant}
            isBusy={isBusy}
            busyLabel={busyLabel}
            onClick={() => void confirm()}
          >
            {confirmLabel}
          </Button>
          <Button variant="secondary" isDisabled={isBusy} onClick={close}>
            Cancel
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
