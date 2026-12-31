import type { CurrentUser, Permission } from '@heron/shared';
import { createContext, useContext } from 'react';

/** Filled in by `RequireSession`, so every page inside it has a user. */
export const CurrentUserContext = createContext<CurrentUser | null>(null);

/** The signed-in user. Works on every page that needs signing in. */
export function useCurrentUser(): CurrentUser {
  const user = useContext(CurrentUserContext);
  if (user === null) throw new Error('useCurrentUser was called outside RequireSession');
  return user;
}

/**
 * Whether the user may do something, for deciding what to show.
 *
 * Ask this instead of looking at the role. It only hides what wouldn't work: the API checks
 * every request itself.
 */
export function can(user: CurrentUser, permission: Permission): boolean {
  return user.permissions.includes(permission);
}
