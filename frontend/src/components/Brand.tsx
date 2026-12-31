import styles from './Brand.module.css';

/** The product's name, with an optional line below it, such as the organisation. */
export function Brand({ caption }: { caption?: string }) {
  return (
    <span className={styles.brand}>
      <span className={styles.name}>Heron Grants</span>
      {caption !== undefined && <span className={styles.caption}>{caption}</span>}
    </span>
  );
}
