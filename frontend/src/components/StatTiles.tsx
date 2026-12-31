import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { SectionLabel } from './SectionLabel';
import styles from './StatTiles.module.css';

export interface Stat {
  label: string;
  /** The number itself, already written out, such as "1,284" or "9.5 days". */
  value: string;
  /** What puts the number into perspective. */
  note?: ReactNode;
  /** Where the things are that were counted. */
  to?: string;
}

/** A few numbers side by side, for a first look at how things are. */
export function StatTiles({ title, stats }: { title: string; stats: readonly Stat[] }) {
  return (
    <section aria-label={title}>
      <SectionLabel>{title}</SectionLabel>
      <dl className={styles.tiles}>
        {stats.map(({ label, value, note, to }) => (
          <div key={label} className={styles.tile}>
            <dt className={styles.label}>
              {to ? (
                <Link to={to} className={styles.link}>
                  {label}
                </Link>
              ) : (
                label
              )}
            </dt>
            <dd className={styles.value}>{value}</dd>
            {note !== undefined && <dd className={styles.note}>{note}</dd>}
          </div>
        ))}
      </dl>
    </section>
  );
}
