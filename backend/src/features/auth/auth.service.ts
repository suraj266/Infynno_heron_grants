import { ROLE_PERMISSIONS, type CurrentUser, type SignInInput } from '@heron/shared';
import { AppError } from '../../errors.js';
import type { Clock } from '../../infrastructure/clock.js';
import type { Database } from '../../infrastructure/database.js';
import type { RateLimiter } from '../../infrastructure/rate-limiter.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { lockActiveUser } from '../users/users.repository.js';
import {
  deleteSession,
  findActiveAccount,
  findSessionUser,
  insertSession,
  type Account,
  type UserWithOrganisation,
} from './auth.repository.js';
import { addressLimit, emailLimit, limitWrongGuesses } from './guess-limits.js';
import { isCorrectPassword } from './password.js';
import { actorOf, type UserActor } from './permissions.js';
import { createSessionToken, hashSessionToken } from './session-token.js';

const HOUR_MS = 3_600_000;

/** A valid session, and the person it belongs to. */
export interface ActiveSession {
  tokenHash: Buffer;
  actor: UserActor;
  user: CurrentUser;
}

/** The result of signing in. The token goes into the cookie and is never stored or logged. */
export interface SignedIn {
  token: string;
  user: CurrentUser;
}

/** Signing in, signing out, and finding out who is signed in (docs/decisions/011-sign-in.md). */
export interface AuthService {
  signIn(input: SignInInput, address: string): Promise<SignedIn>;
  signOut(token: string): Promise<void>;
  /** The session with this token, or undefined if it is unknown, expired or of a deactivated user. */
  findSession(token: string): Promise<ActiveSession | undefined>;
}

interface AuthDependencies {
  db: Database;
  limiter: RateLimiter;
  clock: Clock;
  sessionHours: number;
}

/** Creates the sign-in service. */
export function createAuthService({
  db,
  limiter,
  clock,
  sessionHours,
}: AuthDependencies): AuthService {
  async function verifyCredentials({ email, password }: SignInInput): Promise<Account | undefined> {
    const account = await findActiveAccount(db, email);
    return (await isCorrectPassword(password, account?.passwordHash)) ? account : undefined;
  }

  async function startSession({ user, passwordHash }: Account): Promise<string> {
    const token = createSessionToken();
    const now = clock();
    await withTransaction(db, async (tx) => {
      // Checking a password takes a moment. If the user was deactivated or got a new password
      // meanwhile, a session created now would survive that change.
      const current = await lockActiveUser(tx, user.organisation.id, user.id);
      if (current?.passwordHash !== passwordHash) throw invalidCredentials();
      await insertSession(tx, user.organisation.id, {
        userId: user.id,
        tokenHash: hashSessionToken(token),
        createdAt: now,
        expiresAt: new Date(now.getTime() + sessionHours * HOUR_MS),
      });
    });
    return token;
  }

  return {
    async signIn(input, address) {
      const accountLimit = emailLimit(input.email);
      const account = await limitWrongGuesses(limiter, [accountLimit, addressLimit(address)], () =>
        verifyCredentials(input),
      );
      if (!account) throw invalidCredentials();

      const token = await startSession(account);
      await limiter.reset([accountLimit]);
      return { token, user: toCurrentUser(account.user) };
    },

    async signOut(token) {
      await deleteSession(db, hashSessionToken(token));
    },

    async findSession(token) {
      const tokenHash = hashSessionToken(token);
      const user = await findSessionUser(db, tokenHash, clock());
      return (
        user && { tokenHash, actor: actorOf(user.organisation.id, user), user: toCurrentUser(user) }
      );
    },
  };
}

/** The same for an unknown email, a wrong password and a deactivated user. */
function invalidCredentials(): AppError {
  return new AppError('unauthenticated', 'invalid_credentials', 'The email or password is wrong');
}

function toCurrentUser(user: UserWithOrganisation): CurrentUser {
  return { ...user, permissions: ROLE_PERMISSIONS[user.role] };
}
