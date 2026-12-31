import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './DescriptionList.module.css';

/** One fact, such as the amount an application asks for. */
export interface Description {
  icon?: LucideIcon;
  /** Different for every row. */
  label: string;
  value: ReactNode;
}

/** Facts about one thing, each with its name. */
export function DescriptionList({ items }: { items: readonly Description[] }) {
  return (
    <div className={styles.container}>
      <dl className={styles.list}>
        {items.map(({ icon: Icon, label, value }) => (
          <div key={label} className={styles.row}>
            <dt className={styles.label}>
              {Icon && <Icon />}
              {label}
            </dt>
            <dd className={styles.value}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
