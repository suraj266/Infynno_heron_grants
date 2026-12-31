import { useId } from 'react';
import { Link } from 'react-router';
import { IconTile } from '../../components/IconTile';
import { useReachablePages } from '../../components/reachablePages';
import { SectionLabel } from '../../components/SectionLabel';
import styles from './HomePage.module.css';

/** The pages this person may open, with what they can do there. Pages need a description for it. */
export function QuickLinks() {
  const titleId = useId();
  const pages = useReachablePages().filter(({ description }) => description !== undefined);

  return (
    <section aria-labelledby={titleId}>
      <SectionLabel id={titleId}>Go to</SectionLabel>
      <ul className={styles.quickLinks}>
        {pages.map(({ path, title, icon, description }) => (
          <li key={path}>
            <Link to={path} className={styles.quickLink}>
              <IconTile icon={icon} />
              <span>
                <span className={styles.quickLinkTitle}>{title}</span>{' '}
                <span className={styles.quickLinkDescription}>{description}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
