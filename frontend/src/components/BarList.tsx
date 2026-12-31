import { Link } from 'react-router';
import { formatCount } from '../lib/numbers';
import styles from './BarList.module.css';

export interface Bar {
  label: string;
  count: number;
  /** The list with exactly these things. */
  to: string;
}

/**
 * Compares a few counts with horizontal bars from one baseline. Every bar has its number beside
 * it, so the bars themselves aren't read out. They have one colour, because the labels already say
 * which is which.
 */
export function BarList({ bars }: { bars: readonly Bar[] }) {
  const longest = Math.max(...bars.map(({ count }) => count), 1);
  return (
    <ul className={styles.list}>
      {bars.map(({ label, count, to }) => (
        <li key={label}>
          <Link to={to} className={styles.row}>
            <span>{label}</span>{' '}
            <span className={styles.track} aria-hidden="true">
              <span className={styles.bar} style={{ width: `${(count / longest) * 100}%` }} />
            </span>
            <span className={styles.count}>{formatCount(count)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
