import type { ReactNode } from 'react';
import styles from './SectionLabel.module.css';

interface SectionLabelProps {
  /** The heading level that fits the page, or `p` where it isn't a heading, as in the navigation. */
  as?: 'h2' | 'h3' | 'p';
  id?: string;
  children: ReactNode;
}

/** A small label above a group of things. */
export function SectionLabel({ as: Element = 'h2', id, children }: SectionLabelProps) {
  return (
    <Element id={id} className={styles.label}>
      {children}
    </Element>
  );
}
