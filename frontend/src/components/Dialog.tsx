import { useId, type ReactNode } from 'react';
import { CloseButton } from './CloseButton';
import styles from './Dialog.module.css';
import { Modal } from './Modal';

interface DialogProps {
  title: string;
  /** Has to take the dialog off the page. Isn't called while a `Form` inside has to be kept. */
  onClose: () => void;
  children: ReactNode;
}

/**
 * A short task on top of the page, such as adding a round. Open while it is on the page, so its
 * form starts afresh each time. Focus starts at the first field, if there is one.
 */
export function Dialog({ title, onClose, children }: DialogProps) {
  const titleId = useId();
  return (
    <Modal labelledBy={titleId} startsAtFirstField className={styles.dialog} onClose={onClose}>
      <div className={styles.header}>
        <h2 className={styles.title} id={titleId} tabIndex={-1}>
          {title}
        </h2>
        <CloseButton />
      </div>
      <div className={styles.content}>{children}</div>
    </Modal>
  );
}
