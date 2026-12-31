import { ROLE_PERMISSIONS, type Permission, type Role } from '@heron/shared';
import { AppError } from '../../errors.js';

interface ActorBase {
  organisationId: number;
  /**
   * Everything they may do, worked out once when the session or API key is loaded. The checks only
   * read this list, so custom roles would change where it comes from and not the checks
   * (docs/decisions/018-roles-and-permissions.md).
   */
  permissions: readonly Permission[];
}

/** A signed-in person. */
export interface UserActor extends ActorBase {
  type: 'user';
  userId: number;
  /** Only for finding out which review groups they are in. Everything else asks `can`. */
  role: Role;
}

/** A partner system using one of the organisation's API keys. */
export interface ApiKeyActor extends ActorBase {
  type: 'api_key';
  apiKeyId: number;
}

/** Who is making a request. Services take this instead of a user, so partners can call them too. */
export type Actor = UserActor | ApiKeyActor;

/** Someone of an organisation, with the permissions that their role has now. */
export function actorOf(organisationId: number, user: { id: number; role: Role }): UserActor {
  const { id: userId, role } = user;
  return { type: 'user', organisationId, userId, role, permissions: ROLE_PERMISSIONS[role] };
}

/**
 * The one check behind every permission: whether they have it, or any one of several. It is only
 * the first: whether someone may act on this particular application, for example, is up to the
 * service.
 */
export function can(actor: Actor, ...permissions: readonly Permission[]): boolean {
  return permissions.some((permission) => actor.permissions.includes(permission));
}

/**
 * Refuses whoever `can` says no to. The routes ask before they read the request. The services ask
 * again, because one day something else than those routes could call them.
 */
export function requireCan(actor: Actor, ...permissions: readonly Permission[]): void {
  if (!can(actor, ...permissions)) throw notAllowed();
}

/** They don't have the permission for this. */
export function notAllowed(message = 'You are not allowed to do this'): AppError {
  return new AppError('forbidden', 'not_allowed', message);
}
