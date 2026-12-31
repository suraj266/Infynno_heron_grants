import { CornerDownRight } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './OutcomeLine.module.css';

/** What happens to an application that a rule decides about, in words. */
export function OutcomeLine({ children }: { children: ReactNode }) {
  return (
    <p className={styles.outcome}>
      <CornerDownRight className={styles.icon} />
      <span className={styles.text}>{children}</span>
    </p>
  );
}
