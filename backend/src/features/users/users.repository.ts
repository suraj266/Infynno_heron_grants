import type { Role, User } from '@heron/shared';
import {
  insertedId,
  isDuplicateEntry,
  type Database,
  type Transaction,
} from '../../infrastructure/database.js';

interface NewUser {
  /** In lower case, as `emailSchema` returns it. */
  email: string;
  name: string;
  passwordHash: string;
  roleId: number;
  timezone: string;
}

/** Adds a user and returns their id. */
export async function insertUser(
  db: Database,
  organisationId: number,
  user: NewUser,
): Promise<number> {
  const result = await db
    .insertInto('users')
    .values({
      org_id: organisationId,
      email: user.email,
      name: user.name,
      password_hash: user.passwordHash,
      role_id: user.roleId,
      timezone: user.timezone,
    })
    .executeTakeFirstOrThrow();
  return insertedId(result);
}

/**
 * Whether adding a user failed because their email exists already, in any organisation. Asking the
 * database beforehand isn't enough: another request could add the same email just after that.
 */
export function isEmailTaken(error: unknown): boolean {
  return isDuplicateEntry(error);
}

/** Everyone in the organisation: active users first, and then by name. */
export async function listUsers(db: Database, organisationId: number): Promise<User[]> {
  const rows = await selectUsers(db, organisationId)
    .orderBy((eb) => eb('users.deactivated_at', 'is not', null))
    .orderBy('users.name')
    .orderBy('users.id')
    .execute();
  return rows.map(toUser);
}

/** A user who is known to exist, such as one who was just added. */
export async function getUser(db: Database, organisationId: number, userId: number): Promise<User> {
  return toUser(
    await selectUsers(db, organisationId).where('users.id', '=', userId).executeTakeFirstOrThrow(),
  );
}

/** Those of these users that the organisation has, whether they are active or not. */
export async function findUsers(
  db: Database,
  organisationId: number,
  userIds: readonly number[],
): Promise<User[]> {
  if (userIds.length === 0) return [];
  const rows = await selectUsers(db, organisationId).where('users.id', 'in', userIds).execute();
  return rows.map(toUser);
}

/**
 * Locks a user's row until the transaction ends, whether they are active or not. Undefined if they
 * don't exist or belong to another organisation.
 */
export async function lockUser(
  tx: Transaction,
  organisationId: number,
  userId: number,
): Promise<User | undefined> {
  const row = await selectUsers(tx, organisationId)
    .where('users.id', '=', userId)
    // Not the role's row, which every other user with that role needs too.
    .forUpdate('users')
    .executeTakeFirst();
  return row && toUser(row);
}

/** Whether anyone else in the organisation is active and has one of these roles. */
export async function hasOtherActiveUser(
  db: Database,
  organisationId: number,
  userId: number,
  roles: readonly Role[],
): Promise<boolean> {
  const row = await selectUsers(db, organisationId)
    .where('users.id', '!=', userId)
    .where('users.deactivated_at', 'is', null)
    .where('roles.code', 'in', roles)
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}

/** Everyone active in the organisation who has this role. */
export async function listActiveUserIds(
  db: Database,
  organisationId: number,
  role: Role,
): Promise<number[]> {
  const rows = await selectUsers(db, organisationId)
    .where('users.deactivated_at', 'is', null)
    .where('roles.code', '=', role)
    .orderBy('users.id')
    .execute();
  return rows.map(({ id }) => id);
}

/** The emails of everyone in the organisation, including deactivated users. */
export async function listUserEmails(db: Database, organisationId: number): Promise<string[]> {
  const rows = await db
    .selectFrom('users')
    .select('email')
    .where('org_id', '=', organisationId)
    .execute();
  return rows.map(({ email }) => email);
}

/** The password hash of an active user. Undefined if they are deactivated or don't exist. */
export async function findPasswordHash(
  db: Database,
  organisationId: number,
  userId: number,
): Promise<string | undefined> {
  const row = await db
    .selectFrom('users')
    .select('password_hash')
    .where('org_id', '=', organisationId)
    .where('id', '=', userId)
    .where('deactivated_at', 'is', null)
    .executeTakeFirst();
  return row?.password_hash;
}

/** The part of a user that a change may depend on, read while holding the row's lock. */
export interface LockedUser {
  passwordHash: string;
  timezone: string;
}

/**
 * Locks an active user's row until the transaction ends, so that nobody else can change it in
 * between. Undefined if they are deactivated or don't exist.
 */
export async function lockActiveUser(
  tx: Transaction,
  organisationId: number,
  userId: number,
): Promise<LockedUser | undefined> {
  const row = await tx
    .selectFrom('users')
    .select(['password_hash', 'timezone'])
    .where('org_id', '=', organisationId)
    .where('id', '=', userId)
    .where('deactivated_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  return row && { passwordHash: row.password_hash, timezone: row.timezone };
}

interface UserChanges {
  name?: string;
  roleId?: number;
  passwordHash?: string;
  timezone?: string;
  /** Null lets the user sign in again. */
  deactivatedAt?: Date | null;
}

/** Changes the given values of a user and leaves the others as they are. */
export async function updateUser(
  db: Database,
  organisationId: number,
  userId: number,
  changes: UserChanges,
): Promise<void> {
  await db
    .updateTable('users')
    .set({
      name: changes.name,
      role_id: changes.roleId,
      password_hash: changes.passwordHash,
      timezone: changes.timezone,
      deactivated_at: changes.deactivatedAt,
    })
    .where('org_id', '=', organisationId)
    .where('id', '=', userId)
    .execute();
}

function selectUsers(db: Database, organisationId: number) {
  return db
    .selectFrom('users')
    .innerJoin('roles', (join) =>
      join.onRef('roles.org_id', '=', 'users.org_id').onRef('roles.id', '=', 'users.role_id'),
    )
    .select([
      'users.id',
      'users.name',
      'users.email',
      'roles.code as role',
      'users.timezone',
      'users.deactivated_at',
      'users.created_at',
    ])
    .where('users.org_id', '=', organisationId);
}

type UserRow = Omit<User, 'deactivatedAt' | 'createdAt'> & {
  deactivated_at: Date | null;
  created_at: Date;
};

function toUser({ deactivated_at, created_at, ...user }: UserRow): User {
  return {
    ...user,
    deactivatedAt: deactivated_at?.toISOString() ?? null,
    createdAt: created_at.toISOString(),
  };
}
