import type { Permission } from '@heron/shared';
import type { ReactNode } from 'react';
import { ButtonLink } from '../../components/ButtonLink';
import { MessagePage } from '../../components/MessagePage';
import { can, useCurrentUser } from './currentUser';

interface RequirePermissionProps {
  /** Left out for pages that everyone who is signed in may open. */
  permission?: Permission;
  children: ReactNode;
}

/** Shows a page only to people who may open it. Others are told why they don't see it. */
export function RequirePermission({ permission, children }: RequirePermissionProps) {
  const user = useCurrentUser();
  if (permission === undefined || can(user, permission)) return children;

  return (
    <MessagePage
      title="You can't open this page"
      explanation="Your role doesn't include it. If you need it for your work, ask an Admin in your organisation."
      action={<ButtonLink to="/">Go to Dashboard</ButtonLink>}
    />
  );
}
