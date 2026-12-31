import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './EmptyState.module.css';
import { IconTile } from './IconTile';

interface EmptyStateProps {
  icon: LucideIcon;
  /** One sentence: why there is nothing, or what will appear here. */
  children: ReactNode;
  /** A button or link to change that. */
  action?: ReactNode;
}

/** Takes the place of a list that has nothing in it. */
export function EmptyState({ icon, children, action }: EmptyStateProps) {
  return (
    <div className={styles.empty}>
      <IconTile icon={icon} tone="neutral" />
      <p className={styles.text}>{children}</p>
      {action}
    </div>
  );
}
