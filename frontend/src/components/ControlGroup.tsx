import type { ReactNode, Ref } from 'react';
import styles from './ControlGroup.module.css';

interface ControlGroupProps {
  /** Such as a currency symbol or a search icon. */
  before?: ReactNode;
  /** Such as a button to clear the field. */
  after?: ReactNode;
  ref?: Ref<HTMLDivElement>;
  /** The `<input>` or `<select>` itself. */
  children: ReactNode;
}

/** A control with something beside it inside the same frame. */
export function ControlGroup({ before, after, ref, children }: ControlGroupProps) {
  return (
    <div className={styles.group} ref={ref}>
      {before !== undefined && <span className={styles.before}>{before}</span>}
      {children}
      {after !== undefined && <span className={styles.after}>{after}</span>}
    </div>
  );
}
