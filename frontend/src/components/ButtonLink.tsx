import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { buttonClass, type ButtonLook } from './buttonClass';

interface ButtonLinkProps extends ButtonLook {
  /** A path inside the app. */
  to: string;
  /** What the browser's history keeps with that page, such as the way back to this one. */
  state?: unknown;
  icon?: LucideIcon;
  children: ReactNode;
}

/** A link that looks like a button, for an action that starts on a page of its own. */
export function ButtonLink({ to, state, icon: Icon, children, ...look }: ButtonLinkProps) {
  return (
    <Link to={to} state={state} className={buttonClass(look)}>
      {Icon && <Icon />}
      {children}
    </Link>
  );
}
