/**
 * Who belongs to the groups that a review rule can name. The brief defines two of them by role, so
 * this is one of the few places that look at roles and not at permissions
 * (docs/decisions/018-roles-and-permissions.md).
 */
import { ROLE_PERMISSIONS, ROLES, type ReviewGroup, type Role } from '@heron/shared';

/** The role that everyone in a group has. Named users are listed one by one instead. */
export const ROLE_OF_GROUP: Readonly<Record<Exclude<ReviewGroup, 'users'>, Role>> = {
  reviewers: 'reviewer',
  admins: 'admin',
};

/** The roles that can give reviews at all, and so can be named one by one. */
export const REVIEWING_ROLES: readonly Role[] = ROLES.filter((role) =>
  ROLE_PERMISSIONS[role].includes('reviews.take'),
);

/** The roles that see every application with its reviews, whether or not they review it. */
export const OVERSEEING_ROLES: readonly Role[] = ROLES.filter((role) =>
  ROLE_PERMISSIONS[role].includes('applications.view_all'),
);
