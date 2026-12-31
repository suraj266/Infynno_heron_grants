import { randomUUID } from 'node:crypto';
import type { Role } from '@heron/shared';
import { hashPassword } from '../../../src/features/auth/password.js';
import {
  createOrganisation,
  getRoleId,
} from '../../../src/features/organisations/organisations.repository.js';
import { insertUser } from '../../../src/features/users/users.repository.js';
import type { Database } from '../../../src/infrastructure/database.js';
import { withTransaction } from '../../../src/infrastructure/transaction.js';

/** The password of every user these functions create. */
export const TEST_PASSWORD = 'correct horse battery';

const passwordHash = await hashPassword(TEST_PASSWORD);

export interface TestUser {
  id: number;
  organisationId: number;
  email: string;
  name: string;
  role: Role;
}

/**
 * Creates an organisation with its roles and no users. Every test makes its own, so tests can run
 * side by side and never have to clean up.
 */
export function createTestOrganisation(db: Database): Promise<number> {
  return withTransaction(db, (tx) =>
    createOrganisation(tx, {
      name: `Test organisation ${randomUUID()}`,
      timezone: 'Europe/London',
      currency: 'GBP',
    }),
  );
}

/** Adds a user with an email that nobody else has. Without an organisation they get a new one. */
export async function createTestUser(
  db: Database,
  role: Role = 'officer',
  organisationId?: number,
): Promise<TestUser> {
  const orgId = organisationId ?? (await createTestOrganisation(db));
  const user = { email: `${role}-${randomUUID()}@test.example`, name: `Test ${role}` };
  const id = await insertUser(db, orgId, {
    ...user,
    passwordHash,
    roleId: await getRoleId(db, orgId, role),
    timezone: 'Europe/London',
  });
  return { ...user, id, organisationId: orgId, role };
}

/** Ends someone's access, without anything that follows from it. */
export async function deactivateTestUser(db: Database, userId: number): Promise<void> {
  await db
    .updateTable('users')
    .set({ deactivated_at: new Date() })
    .where('id', '=', userId)
    .execute();
}
