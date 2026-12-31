import { Link } from 'react-router';
import styles from './Tabs.module.css';

/** One way to look at a page, with its own address. */
interface View {
  label: string;
  to: string;
  isCurrent: boolean;
}

interface ViewLinksProps {
  /** What there is to choose from, for screen readers. */
  label: string;
  views: readonly View[];
}

/**
 * The views of a page that shows one at a time. They look like `Tabs`, but each has an address, so
 * the back button and a shared link lead to the same view. That makes them links.
 */
export function ViewLinks({ label, views }: ViewLinksProps) {
  return (
    <nav aria-label={label} className={`${styles.tabs} ${styles.views}`}>
      {views.map(({ label: viewLabel, to, isCurrent }) => (
        <Link key={to} to={to} className={styles.tab} aria-current={isCurrent ? 'page' : undefined}>
          {viewLabel}
        </Link>
      ))}
    </nav>
  );
}
