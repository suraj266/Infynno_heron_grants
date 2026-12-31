import {
  API_KEY_PERMISSIONS,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  type Permission,
  type Role,
} from '@heron/shared';
import { describe, expect, it } from 'vitest';
import { can, requireCan, type Actor } from '../../src/features/auth/permissions.js';

/**
 * The table of docs/decisions/018-roles-and-permissions.md, written out again on purpose. Changing
 * who may do what then takes two deliberate edits, and can't happen by accident.
 */
const ALLOWED: Readonly<Record<Permission, readonly Role[]>> = {
  'applications.view_all': ['officer', 'admin'],
  'applications.upload': ['officer', 'admin'],
  'applications.process': ['officer', 'admin'],
  'applications.manage_any': ['admin'],
  'applications.decide': ['admin'],
  'applications.export': ['officer', 'admin'],
  'applicants.manage': ['officer', 'admin'],
  'bank_accounts.change': ['officer', 'admin'],
  'bank_accounts.view': ['admin'],
  'payments.record': ['admin'],
  'reviews.take': ['reviewer', 'admin'],
  'reviews.move': ['admin'],
  'rounds.manage': ['admin'],
  'rules.manage': ['admin'],
  'users.manage': ['admin'],
  'settings.manage': ['admin'],
  'api_keys.manage': ['admin'],
  'webhooks.manage': ['admin'],
  'reports.view': ['admin'],
  'failures.manage': ['admin'],
  'audit.view': ['admin'],
};

describe.each<Role>(['officer', 'reviewer', 'admin'])('the role %s', (role) => {
  const actor: Actor = {
    type: 'user',
    organisationId: 1,
    userId: 1,
    role,
    permissions: ROLE_PERMISSIONS[role],
  };

  it.each(PERMISSIONS)('is checked for %s', (permission) => {
    expect(can(actor, permission)).toBe(ALLOWED[permission].includes(role));
  });
});

it.each([
  ['read', ['applications.view_all']],
  ['read_write', ['applications.view_all', 'applications.upload', 'payments.record']],
] as const)('an API key with %s access may do only its few things', (access, allowed) => {
  const actor: Actor = {
    type: 'api_key',
    organisationId: 1,
    apiKeyId: 1,
    permissions: API_KEY_PERMISSIONS[access],
  };
  expect(PERMISSIONS.filter((permission) => can(actor, permission)).sort()).toEqual(
    [...allowed].sort(),
  );
});

it('one of several permissions is enough, and without any the request is refused', () => {
  const actor: Actor = {
    type: 'api_key',
    organisationId: 1,
    apiKeyId: 1,
    permissions: ['payments.record'],
  };
  expect(() => {
    requireCan(actor, 'applications.decide', 'payments.record');
  }).not.toThrow();
  expect(() => {
    requireCan(actor, 'applications.decide', 'reviews.move');
  }).toThrow(expect.objectContaining({ kind: 'forbidden', code: 'not_allowed' }));
});
