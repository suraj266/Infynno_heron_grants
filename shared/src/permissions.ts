import type { ApiKeyAccess, Role } from './enums.js';

/**
 * Everything a person or API key can be allowed to do.
 *
 * Code asks "may they do this?" and never "are they an Admin?". Custom roles can then be
 * added later without touching the checks (docs/decisions/018-roles-and-permissions.md).
 */
export const PERMISSIONS = [
  /** See every application, not only those to review. */
  'applications.view_all',
  'applications.upload',
  /** Pick up, correct, link an applicant, send to review, decline as ineligible. */
  'applications.process',
  /** Process an application assigned to someone else, assign it, accept a late one. */
  'applications.manage_any',
  /** Award or decline a Scored application. */
  'applications.decide',
  'applications.export',
  'applicants.manage',
  'bank_accounts.change',
  'bank_accounts.view',
  'payments.record',
  /** Take a review place in a group they belong to, and declare conflicts. */
  'reviews.take',
  /** Move a pending review, or add a person to an application's named group. */
  'reviews.move',
  'rounds.manage',
  'rules.manage',
  'users.manage',
  'settings.manage',
  'api_keys.manage',
  'webhooks.manage',
  'reports.view',
  /** See what failed in the background, and run it again. */
  'failures.manage',
  'audit.view',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const OFFICER: readonly Permission[] = [
  'applications.view_all',
  'applications.upload',
  'applications.process',
  'applications.export',
  'applicants.manage',
  'bank_accounts.change',
];

/** What each built-in role may do. An Admin may do everything, including all an Officer can. */
export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  officer: OFFICER,
  reviewer: ['reviews.take'],
  admin: PERMISSIONS,
};

/** Whether an application can be assigned to this user: they can sign in, and may work on it. */
export function canProcessApplications(user: {
  role: Role;
  deactivatedAt: string | null;
}): boolean {
  return (
    user.deactivatedAt === null && ROLE_PERMISSIONS[user.role].includes('applications.process')
  );
}

/** Whether this user can be asked for a review: they can sign in, and may take review places. */
export function canGiveReviews(user: { role: Role; deactivatedAt: string | null }): boolean {
  return user.deactivatedAt === null && ROLE_PERMISSIONS[user.role].includes('reviews.take');
}

/** What a partner system may do with each kind of API key. */
export const API_KEY_PERMISSIONS: Readonly<Record<ApiKeyAccess, readonly Permission[]>> = {
  read: ['applications.view_all'],
  read_write: ['applications.view_all', 'applications.upload', 'payments.record'],
};
