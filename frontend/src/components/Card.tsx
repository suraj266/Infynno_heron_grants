import { useId, type ReactNode } from 'react';
import styles from './Card.module.css';

interface CardProps {
  title?: string;
  /** Buttons or links at the right of the title. */
  actions?: ReactNode;
  children: ReactNode;
}

/** A box that keeps together what belongs together. */
export function Card({ title, actions, children }: CardProps) {
  const titleId = useId();
  if (title === undefined) return <div className={styles.card}>{children}</div>;

  return (
    <section className={styles.card} aria-labelledby={titleId}>
      <div className={styles.heading}>
        <h2 className={styles.title} id={titleId}>
          {title}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  );
}
