import type { CurrentUser, UpdateProfileInput } from '@heron/shared';
import { invalidFields, notSignedIn } from '../../errors.js';
import type { Database } from '../../infrastructure/database.js';
import type { RateLimiter } from '../../infrastructure/rate-limiter.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { recordAudit } from '../audit/record-audit.js';
import { lockOrganisationForShare } from '../organisations/organisations.repository.js';
import { findPasswordHash, lockActiveUser, updateUser } from '../users/users.repository.js';
import { deleteOtherSessions } from './auth.repository.js';
import type { ActiveSession } from './auth.service.js';
import { currentPasswordLimit, limitWrongGuesses } from './guess-limits.js';
import { hashPassword, isCorrectPassword } from './password.js';

/** What users can change about themselves. */
export interface ProfileService {
  /**
   * Changes the user's timezone, password or both, and returns the user as they are now. A new
   * password needs the current one, and signs the user out everywhere else.
   */
  update(
    session: ActiveSession,
    input: UpdateProfileInput,
    requestId: string,
  ): Promise<CurrentUser>;
}

/** A password change whose current password was right. */
interface VerifiedPasswordChange {
  previousHash: string;
  newHash: string;
}

/** Creates the profile service. */
export function createProfileService(db: Database, limiter: RateLimiter): ProfileService {
  async function verifyPasswordChange(
    { actor }: ActiveSession,
    password: { current: string; next: string },
  ): Promise<VerifiedPasswordChange> {
    const limits = [currentPasswordLimit(actor.userId)];
    const previousHash = await limitWrongGuesses(limiter, limits, async () => {
      const hash = await findPasswordHash(db, actor.organisationId, actor.userId);
      return (await isCorrectPassword(password.current, hash)) ? hash : undefined;
    });
    if (previousHash === undefined) throw wrongCurrentPassword();
    await limiter.reset(limits);
    return { previousHash, newHash: await hashPassword(password.next) };
  }

  return {
    async update(session, input, requestId) {
      // Hashing is slow on purpose, so it is done before the transaction locks the user.
      const passwordChange =
        input.password && (await verifyPasswordChange(session, input.password));
      const { actor, tokenHash } = session;
      const { organisationId, userId } = actor;
      const entry = { actor, requestId, entityType: 'user', entityId: userId } as const;

      await withTransaction(db, async (tx) => {
        // The organisation before the user, as everywhere.
        await lockOrganisationForShare(tx, organisationId);
        const user = await lockActiveUser(tx, organisationId, userId);
        if (!user) throw notSignedIn();

        if (input.timezone !== undefined && input.timezone !== user.timezone) {
          await updateUser(tx, organisationId, userId, { timezone: input.timezone });
          await recordAudit(tx, {
            ...entry,
            action: 'user.updated',
            changes: { timezone: { from: user.timezone, to: input.timezone } },
          });
        }

        if (passwordChange) {
          // Changed by another request since we checked it.
          if (user.passwordHash !== passwordChange.previousHash) throw wrongCurrentPassword();
          await updateUser(tx, organisationId, userId, { passwordHash: passwordChange.newHash });
          await deleteOtherSessions(tx, organisationId, userId, tokenHash);
          await recordAudit(tx, { ...entry, action: 'user.password_changed' });
        }
      });

      return { ...session.user, timezone: input.timezone ?? session.user.timezone };
    },
  };
}

function wrongCurrentPassword() {
  return invalidFields({ 'password.current': 'This is not your current password' });
}
