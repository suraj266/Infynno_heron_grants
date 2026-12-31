import styles from './Brand.module.css';

/** The heron mark and the product's name. The mark is also in `public/favicon.svg`. */
export function Brand({ caption }: { caption?: string }) {
  return (
    <span className={styles.brand}>
      <svg className={styles.mark} viewBox="0 0 40 40" aria-hidden="true">
        <rect className={styles.tile} width="40" height="40" rx="11" />
        <g transform="translate(8.5 5.5)">
          <path className={styles.neck} d="M4 28c-2-8 9-9 9-16 0-4-5-4-5-7.5C8 3 9.5 2.2 11 2.2" />
          <path
            className={styles.bill}
            d="M10 .5c3-.4 5 .5 5.8 2L24 7 14.5 6.2C12.5 6 10.5 5 10 3.9Z"
          />
        </g>
      </svg>
      <span className={styles.text}>
        <span className={styles.name}>Heron Grants</span>
        {caption !== undefined && <span className={styles.caption}>{caption}</span>}
      </span>
    </span>
  );
}
