import { Menu, X } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Link, Outlet } from 'react-router';
import { Account } from '../features/auth/Account';
import { can, useCurrentUser } from '../features/auth/currentUser';
import styles from './AppLayout.module.css';
import { Brand } from './Brand';
import { Button } from './Button';
import { Navigation, type NavigationItem } from './Navigation';
import { ToastProvider } from './ToastProvider';

interface AppLayoutProps {
  navigation: readonly NavigationItem[];
  /** The one thing people come to do, as a `ButtonLink` or `Button` above the navigation. */
  mainAction?: ReactNode;
}

const CONTENT_ID = 'content';

/** The frame around every signed-in page: navigation, who is signed in, and the page itself. */
export function AppLayout({ navigation, mainAction }: AppLayoutProps) {
  const user = useCurrentUser();
  const menuId = useId();
  // Only narrow screens have a menu to open. On wide ones it is always in view.
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const reachablePages = navigation.filter(
    ({ permission }) => permission === undefined || can(user, permission),
  );

  return (
    <ToastProvider>
      <div className={styles.layout}>
        <a className={styles.skipLink} href={`#${CONTENT_ID}`}>
          Skip to content
        </a>

        <header className={styles.sidebar}>
          <div className={styles.topBar}>
            <Link to="/" className={styles.home}>
              <Brand caption={user.organisation.name} />
            </Link>
            <div className={styles.menuButton}>
              <Button
                variant="secondary"
                size="small"
                icon={isMenuOpen ? X : Menu}
                aria-expanded={isMenuOpen}
                aria-controls={menuId}
                onClick={() => setIsMenuOpen(!isMenuOpen)}
              >
                Menu
              </Button>
            </div>
          </div>

          <div id={menuId} className={styles.menu} data-open={isMenuOpen}>
            {/* On a phone, the menu would otherwise still be open behind what the action opens. */}
            <div className={styles.mainAction} onClick={() => setIsMenuOpen(false)}>
              {mainAction}
            </div>
            <div className={styles.links}>
              <Navigation items={reachablePages} onChoose={() => setIsMenuOpen(false)} />
            </div>
            <div className={styles.account}>
              <Account />
            </div>
          </div>
        </header>

        <main id={CONTENT_ID} className={styles.content} tabIndex={-1}>
          <Outlet context={reachablePages} />
        </main>
      </div>
    </ToastProvider>
  );
}
