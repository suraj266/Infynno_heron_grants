import {
  ROLE_PERMISSIONS,
  ROLES,
  type CreateUserInput,
  type UpdateUserInput,
  type User,
} from '@heron/shared';
import { AppError, invalidFields, recordNotFound } from '../../errors.js';
import type { Clock } from '../../infrastructure/clock.js';
import type { Database, Transaction } from '../../infrastructure/database.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { changesBetween, recordAudit } from '../audit/record-audit.js';
import { deleteAllSessions } from '../auth/auth.repository.js';
import { hashPassword } from '../auth/password.js';
import type { Actor } from '../auth/permissions.js';
import {
  getRoleId,
  getSettings,
  lockOrganisation,
} from '../organisations/organisations.repository.js';
import { releaseReviews } from '../reviews/release-reviews.js';
import {
  getUser,
  hasOtherActiveUser,
  insertUser,
  isEmailTaken,
  listUsers,
  lockUser,
  updateUser,
} from './users.repository.js';

/** The roles that can manage users. Someone active always has one of them. */
const USER_MANAGER_ROLES = ROLES.filter((role) => ROLE_PERMISSIONS[role].includes('users.manage'));

/** The people of the organisation, as Admins manage them. */
export interface UsersService {
  /** Everyone, including deactivated users, who come last. */
  list(actor: Actor): Promise<User[]>;
  /** Adds a user who can sign in at once, with the organisation's timezone. */
  create(actor: Actor, input: CreateUserInput, requestId: string): Promise<User>;
  /**
   * Changes a user's name or role, or deactivates or reactivates them. It works from the user's
   * next request, because every request reads the user again.
   *
   * Someone who leaves or gets another role won't give the reviews they have taken, so those
   * places open again. The reviews they have submitted keep counting.
   */
  update(actor: Actor, userId: number, input: UpdateUserInput, requestId: string): Promise<User>;
}

/** Creates the users service. */
export function createUsersService(db: Database, clock: Clock): UsersService {
  return {
    list({ organisationId }) {
      return listUsers(db, organisationId);
    },

    async create(actor, { name, email, role, password }, requestId) {
      const { organisationId } = actor;
      // Hashing is slow on purpose, so it is done before the transaction starts.
      const passwordHash = await hashPassword(password);
      try {
        return await withTransaction(db, async (tx) => {
          const { timezone } = await getSettings(tx, organisationId);
          const roleId = await getRoleId(tx, organisationId, role);
          const id = await insertUser(tx, organisationId, {
            name,
            email,
            passwordHash,
            roleId,
            timezone,
          });
          await recordAudit(tx, {
            actor,
            requestId,
            action: 'user.created',
            entityType: 'user',
            entityId: id,
            changes: {
              name: { from: null, to: name },
              email: { from: null, to: email },
              role: { from: null, to: role },
            },
          });
          return getUser(tx, organisationId, id);
        });
      } catch (error) {
        if (isEmailTaken(error)) throw emailNotAvailable();
        throw error;
      }
    },

    update(actor, userId, input, requestId) {
      const { organisationId } = actor;
      return withTransaction(db, async (tx) => {
        // One change at a time in each organisation. Otherwise the last two Admins could demote
        // each other at the same moment, each still seeing the other as an Admin.
        await lockOrganisation(tx, organisationId);
        const before = await lockUser(tx, organisationId, userId);
        if (!before) throw recordNotFound('user');

        const after = withChanges(before, input, clock());
        if (canManageUsers(before) && !canManageUsers(after)) {
          await requireAnotherManager(tx, organisationId, userId);
        }

        await saveUser(tx, organisationId, after);
        // Kept sessions would work again after reactivating the user.
        if (isActive(before) && !isActive(after)) {
          await deleteAllSessions(tx, organisationId, userId);
        }
        const origin = { actor, requestId };
        await recordChanges(tx, origin, before, after);
        if (!isActive(after) || after.role !== before.role) {
          const pending = { reviewerId: userId, statuses: ['pending'] } as const;
          await releaseReviews(tx, pending, 'reviewer_removed', origin);
        }
        return after;
      });
    },
  };
}

function isActive(user: User): boolean {
  return user.deactivatedAt === null;
}

function canManageUsers(user: User): boolean {
  return isActive(user) && USER_MANAGER_ROLES.includes(user.role);
}

/** The user as they will be. Deactivating someone who already is keeps the time it happened. */
function withChanges(user: User, { active, ...details }: UpdateUserInput, now: Date): User {
  const after = { ...user, ...details };
  if (active === true) after.deactivatedAt = null;
  if (active === false) after.deactivatedAt ??= now.toISOString();
  return after;
}

/** Without this, nobody in the organisation could manage users, or give anyone access again. */
async function requireAnotherManager(
  tx: Transaction,
  organisationId: number,
  userId: number,
): Promise<void> {
  if (await hasOtherActiveUser(tx, organisationId, userId, USER_MANAGER_ROLES)) return;
  throw new AppError(
    'conflict',
    'last_admin',
    'This is the only active Admin. Make someone else an Admin first.',
  );
}

async function saveUser(tx: Transaction, organisationId: number, user: User): Promise<void> {
  await updateUser(tx, organisationId, user.id, {
    name: user.name,
    roleId: await getRoleId(tx, organisationId, user.role),
    deactivatedAt: user.deactivatedAt === null ? null : new Date(user.deactivatedAt),
  });
}

/** Writes one entry for the changed values, and one for deactivating or reactivating. */
async function recordChanges(
  tx: Transaction,
  origin: { actor: Actor; requestId: string },
  before: User,
  after: User,
): Promise<void> {
  const entry = { ...origin, entityType: 'user', entityId: after.id } as const;
  const changes = changesBetween(before, { name: after.name, role: after.role });
  if (changes) await recordAudit(tx, { ...entry, action: 'user.updated', changes });
  if (isActive(before) !== isActive(after)) {
    const action = isActive(after) ? 'user.reactivated' : 'user.deactivated';
    await recordAudit(tx, { ...entry, action });
  }
}

/** Doesn't say where the email is used, because that could be in another organisation. */
function emailNotAvailable() {
  return invalidFields({ email: "This email address can't be used. Enter a different one" });
}
