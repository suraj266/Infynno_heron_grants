import type { Permission } from '@heron/shared';
import type { LucideIcon } from 'lucide-react';
import { useId } from 'react';
import { NavLink } from 'react-router';
import styles from './Navigation.module.css';
import { SectionLabel } from './SectionLabel';

/** The groups that have a label, in the order they appear. */
const LABELLED_GROUPS = ['Work', 'Manage'] as const;

/** A page that people can go to from the navigation. */
export interface NavigationItem {
  path: string;
  title: string;
  icon: LucideIcon;
  /** Left out for pages above the groups, such as Home. `Account` is at the bottom. */
  group?: (typeof LABELLED_GROUPS)[number] | 'Account';
  /** Who sees it. Left out for pages that everyone who is signed in may open. */
  permission?: Permission;
  /** What people do there, in a few words. With it, the page is also a quick link on Home. */
  description?: string;
}

interface NavigationProps {
  /** Only what this person may open. */
  items: readonly NavigationItem[];
  /** Called when a link is chosen, also if it leads to the page that is already open. */
  onChoose: () => void;
}

/** The links to all pages, in groups. A group without any pages isn't shown. */
export function Navigation({ items, onChoose }: NavigationProps) {
  return (
    <nav aria-label="Main" className={styles.navigation}>
      <NavigationGroup
        items={items.filter(({ group }) => group === undefined)}
        onChoose={onChoose}
      />
      {LABELLED_GROUPS.map((label) => (
        <NavigationGroup
          key={label}
          label={label}
          items={items.filter(({ group }) => group === label)}
          onChoose={onChoose}
        />
      ))}
      <NavigationGroup
        items={items.filter(({ group }) => group === 'Account')}
        onChoose={onChoose}
      />
    </nav>
  );
}

function NavigationGroup({ label, items, onChoose }: NavigationProps & { label?: string }) {
  const labelId = useId();
  if (items.length === 0) return null;

  return (
    <div className={styles.group}>
      {label !== undefined && (
        <div className={styles.label}>
          <SectionLabel as="p" id={labelId}>
            {label}
          </SectionLabel>
        </div>
      )}
      <ul className={styles.links} aria-labelledby={label === undefined ? undefined : labelId}>
        {items.map(({ path, title, icon: Icon }) => (
          <li key={path}>
            <NavLink to={path} end={path === '/'} className={styles.link} onClick={onChoose}>
              <Icon />
              <span className={styles.title}>{title}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </div>
  );
}
