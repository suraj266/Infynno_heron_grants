import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { usePageTitle } from '../lib/usePageTitle';
import styles from './PageHeader.module.css';

interface PageHeaderProps {
  title: string;
  /** Names the browser tab when the title doesn't, such as when it is a greeting. */
  tabTitle?: string;
  description?: ReactNode;
  /** Buttons for the page as a whole, at the top right. */
  actions?: ReactNode;
  /** A drawer with an address of its own is open on top. That then names the tab and has focus. */
  isBehindDrawer?: boolean;
}

/** The key React Router gives the page that was open when the app started. */
const FIRST_LOCATION_KEY = 'default';

/** The heading of a page. It also names the browser tab, and takes focus after navigation. */
export function PageHeader({
  title,
  tabTitle = title,
  description,
  actions,
  isBehindDrawer = false,
}: PageHeaderProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { key } = useLocation();
  // Kept from when the page opened: changing a filter in the address must not move focus.
  const [takesFocus] = useState(key !== FIRST_LOCATION_KEY && !isBehindDrawer);
  usePageTitle(isBehindDrawer ? undefined : tabTitle);

  // The browser announces the first page by itself, but not one that a script draws later.
  useEffect(() => {
    if (takesFocus) headingRef.current?.focus();
  }, [takesFocus]);

  // Closing a drawer gives focus back to what opened it. If that was on another page, or there was
  // nothing because the address was opened directly, keyboard users would start at the top again.
  useEffect(() => {
    if (!isBehindDrawer) return;
    const heading = headingRef.current;
    return () => {
      if (document.activeElement === document.body) heading?.focus();
    };
  }, [isBehindDrawer]);

  return (
    <header className={styles.header}>
      <div className={styles.text}>
        <h1 className={styles.title} ref={headingRef} tabIndex={-1}>
          {title}
        </h1>
        {description && <p className={styles.description}>{description}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
