import styles from './Spinner.module.css';

/** A turning ring, as large as the text beside it, which has to say what is happening. */
export function Spinner() {
  return <span className={styles.spinner} aria-hidden="true" />;
}
