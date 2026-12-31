import type { Permission } from '@heron/shared';
import type { RequestHandler } from 'express';
import { notSignedIn } from '../errors.js';
import { requireCan } from '../features/auth/permissions.js';

/**
 * Lets a request through only if whoever makes it has this permission, or any one of several. It
 * comes after the middleware that finds out who that is.
 */
export function requirePermission(...permissions: readonly Permission[]): RequestHandler {
  return (req, _res, next) => {
    const { actor } = req;
    if (!actor) throw notSignedIn();
    requireCan(actor, ...permissions);
    next();
  };
}
