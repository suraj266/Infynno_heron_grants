import styles from './Loading.module.css';
import { Spinner } from './Spinner';

/** Stands in for content on its way. Invisible at first, so that fast answers don't flicker. */
export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <p className={styles.loading} role="status">
      <Spinner />
      {label}
    </p>
  );
}
