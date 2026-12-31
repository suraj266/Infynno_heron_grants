import { useId, type ReactNode } from 'react';
import { CloseButton } from './CloseButton';
import styles from './Drawer.module.css';
import { Modal } from './Modal';

interface DrawerProps {
  title: string;
  /** `wide` is for much detail, and `full` for two things beside each other. */
  size?: 'medium' | 'wide' | 'full';
  /** Has to take the drawer off the page. Isn't called while a `Form` inside has to be kept. */
  onClose: () => void;
  children: ReactNode;
}

/** The details of one thing, beside the list it was opened from. Open while it is on the page. */
export function Drawer({ title, size = 'medium', onClose, children }: DrawerProps) {
  const titleId = useId();
  return (
    <Modal labelledBy={titleId} className={`${styles.drawer} ${styles[size]}`} onClose={onClose}>
      <div className={styles.bar}>
        <CloseButton />
      </div>
      <div className={styles.content}>
        {/* Read out again when it changes, such as from "Application" to what the drawer loaded. */}
        <h2 className={styles.title} id={titleId} tabIndex={-1} aria-live="polite">
          {title}
        </h2>
        {children}
      </div>
    </Modal>
  );
}
