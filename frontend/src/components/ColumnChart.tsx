import { formatCompact, formatCount } from '../lib/numbers';
import { axisTop } from './axisTop';
import styles from './ColumnChart.module.css';

export interface Column {
  /** Below the column, such as "Dec". */
  shortLabel: string;
  /** With everything that the short label leaves out, such as "Dec 2026". */
  label: string;
  count: number;
}

interface ColumnChartProps {
  columns: readonly Column[];
  /** What the columns stand for and what is counted, as headings of the table. */
  headings: readonly [label: string, count: string];
}

/**
 * Shows how a count changes over time. A column says its number under the pointer. The same
 * numbers are in a table for those who can't point at it or see it.
 */
export function ColumnChart({ columns, headings: [labelHeading, countHeading] }: ColumnChartProps) {
  const top = axisTop(Math.max(...columns.map(({ count }) => count)));
  return (
    <>
      <div className={styles.chart} aria-hidden="true">
        <div className={styles.axis}>
          {[top, top / 2, 0].map((tick) => (
            <span key={tick} className={styles.tick}>
              {formatCompact(tick)}
            </span>
          ))}
        </div>
        <div className={styles.columns}>
          {columns.map(({ shortLabel, label, count }) => (
            <div key={label} className={styles.column}>
              <div className={styles.slot}>
                <div className={styles.bar} style={{ height: `${(count / top) * 100}%` }} />
              </div>
              <span className={styles.shortLabel}>{shortLabel}</span>
              <span className={styles.tooltip}>
                <strong>{formatCount(count)}</strong> {label}
              </span>
            </div>
          ))}
        </div>
      </div>
      <details className={styles.details}>
        <summary>Show as a table</summary>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{labelHeading}</th>
              <th scope="col">{countHeading}</th>
            </tr>
          </thead>
          <tbody>
            {columns.map(({ label, count }) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{formatCount(count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}
