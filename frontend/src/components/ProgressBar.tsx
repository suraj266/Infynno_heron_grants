import type { ReactNode } from 'react';
import styles from './ProgressBar.module.css';

interface ProgressBarProps {
  value: number;
  /** The value at which the bar is full. */
  max: number;
  /** The same in words, such as "£12,000 of £50,000 awarded". The bar itself isn't read out. */
  children: ReactNode;
}

/** How much of something is used or done. */
export function ProgressBar({ value, max, children }: ProgressBarProps) {
  const share = max > 0 ? Math.min(Math.max(value / max, 0), 1) : 0;
  return (
    <div className={styles.progress}>
      <p className={styles.text}>{children}</p>
      <div className={styles.track} aria-hidden="true">
        <div className={styles.bar} style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  );
}
