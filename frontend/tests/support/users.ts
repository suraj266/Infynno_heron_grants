import { ROLE_PERMISSIONS, type CurrentUser } from '@heron/shared';

const organisation = {
  id: 1,
  name: 'Riverside Community Foundation',
  timezone: 'Europe/London',
  currency: 'GBP',
};

/** An Officer who works in another timezone than her organisation. */
export const officer: CurrentUser = {
  id: 1,
  name: 'Amara Okafor',
  email: 'amara@riverside.example',
  role: 'officer',
  permissions: ROLE_PERMISSIONS.officer,
  timezone: 'Asia/Tokyo',
  organisation,
};

/** An Admin of the same organisation. */
export const admin: CurrentUser = {
  id: 2,
  name: 'Tom Whitfield',
  email: 'tom@riverside.example',
  role: 'admin',
  permissions: ROLE_PERMISSIONS.admin,
  timezone: 'Europe/London',
  organisation,
};

/** A Reviewer of the same organisation, who doesn't see every application. */
export const reviewer: CurrentUser = {
  id: 3,
  name: 'Priya Shah',
  email: 'priya@riverside.example',
  role: 'reviewer',
  permissions: ROLE_PERMISSIONS.reviewer,
  timezone: 'Europe/London',
  organisation,
};
