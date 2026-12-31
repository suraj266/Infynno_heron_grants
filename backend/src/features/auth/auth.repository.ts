/**
 * SQL for signing in. Every other repository asks for an organisation id. Here two lookups can't,
 * because they are what tells us the organisation: a user by email, and a session by its token.
 */
import type { CurrentUser } from '@heron/shared';
import type { Selectable } from 'kysely';
import type { Database } from '../../infrastructure/database.js';
import type { Tables } from '../../infrastructure/database-tables.js';

/** Who is signed in, before their permissions are worked out. */
export type UserWithOrganisation = Omit<CurrentUser, 'permissions'>;

/** What signing in needs to know about an account. */
export interface Account {
  user: UserWithOrganisation;
  passwordHash: string;
}

/**
 * Finds an account by its email, in any organisation. A deactivated account isn't found, so
 * signing in to it looks exactly like signing in to one that doesn't exist.
 */
export async function findActiveAccount(db: Database, email: string): Promise<Account | undefined> {
  const row = await selectUsers(db)
    .select('users.password_hash')
    .where('users.email', '=', email)
    .where('users.deactivated_at', 'is', null)
    .executeTakeFirst();
  return row && { user: toUser(row), passwordHash: row.password_hash };
}

/**
 * Finds the user of a session that is still valid. The role, the deactivation and the expiry are
 * read again each time, so a change by an Admin works on the user's very next request.
 */
export async function findSessionUser(
  db: Database,
  tokenHash: Buffer,
  now: Date,
): Promise<UserWithOrganisation | undefined> {
  const row = await selectUsers(db)
    .innerJoin('sessions', (join) =>
      join.onRef('sessions.org_id', '=', 'users.org_id').onRef('sessions.user_id', '=', 'users.id'),
    )
    .where('sessions.token_hash', '=', tokenHash)
    .where('sessions.expires_at', '>', now)
    .where('users.deactivated_at', 'is', null)
    .executeTakeFirst();
  return row && toUser(row);
}

interface NewSession {
  userId: number;
  tokenHash: Buffer;
  createdAt: Date;
  expiresAt: Date;
}

/** Stores a new session. */
export async function insertSession(
  db: Database,
  organisationId: number,
  session: NewSession,
): Promise<void> {
  await db
    .insertInto('sessions')
    .values({
      org_id: organisationId,
      user_id: session.userId,
      token_hash: session.tokenHash,
      created_at: session.createdAt,
      expires_at: session.expiresAt,
    })
    .execute();
}

/** Ends the session with this token, if there is one. */
export async function deleteSession(db: Database, tokenHash: Buffer): Promise<void> {
  await db.deleteFrom('sessions').where('token_hash', '=', tokenHash).execute();
}

/** Signs a user out everywhere except in the session that asked for it. */
export async function deleteOtherSessions(
  db: Database,
  organisationId: number,
  userId: number,
  keptTokenHash: Buffer,
): Promise<void> {
  await db
    .deleteFrom('sessions')
    .where('org_id', '=', organisationId)
    .where('user_id', '=', userId)
    .where('token_hash', '!=', keptTokenHash)
    .execute();
}

/** Signs a user out everywhere, for when they are deactivated. */
export async function deleteAllSessions(
  db: Database,
  organisationId: number,
  userId: number,
): Promise<void> {
  await db
    .deleteFrom('sessions')
    .where('org_id', '=', organisationId)
    .where('user_id', '=', userId)
    .execute();
}

/** Deletes up to `limit` expired sessions of all organisations. Returns how many it deleted. */
export async function deleteExpiredSessions(
  db: Database,
  now: Date,
  limit: number,
): Promise<number> {
  const result = await db
    .deleteFrom('sessions')
    .where('expires_at', '<=', now)
    .orderBy('expires_at')
    .limit(limit)
    .executeTakeFirst();
  return Number(result.numDeletedRows);
}

/** Users with their role and organisation, for both ways of finding one. */
function selectUsers(db: Database) {
  return db
    .selectFrom('users')
    .innerJoin('roles', (join) =>
      join.onRef('roles.org_id', '=', 'users.org_id').onRef('roles.id', '=', 'users.role_id'),
    )
    .innerJoin('organisations', 'organisations.id', 'users.org_id')
    .select([
      'users.id',
      'users.name',
      'users.email',
      'users.timezone',
      'roles.code as role',
      'organisations.id as organisation_id',
      'organisations.name as organisation_name',
      'organisations.timezone as organisation_timezone',
      'organisations.currency as organisation_currency',
    ]);
}

type UserRow = Pick<Selectable<Tables['users']>, 'id' | 'name' | 'email' | 'timezone'> & {
  role: Selectable<Tables['roles']>['code'];
  organisation_id: number;
  organisation_name: string;
  organisation_timezone: string;
  organisation_currency: string;
};

function toUser(row: UserRow): UserWithOrganisation {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    timezone: row.timezone,
    organisation: {
      id: row.organisation_id,
      name: row.organisation_name,
      timezone: row.organisation_timezone,
      currency: row.organisation_currency,
    },
  };
}
