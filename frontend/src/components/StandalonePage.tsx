import type { ReactNode } from 'react';
import { Brand } from './Brand';
import styles from './StandalonePage.module.css';

/** The frame around a page that is shown without the navigation. */
export function StandalonePage({ children }: { children: ReactNode }) {
  return (
    <main className={styles.page}>
      <Brand />
      <div className={styles.sheet}>{children}</div>
    </main>
  );
}
