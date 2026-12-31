import { invalidFields } from '../../errors.js';
import type { Transaction } from '../../infrastructure/database.js';
import { toInstant } from '../../infrastructure/local-time.js';
import { lockOpenRounds, updateRound } from './rounds.repository.js';

/**
 * Follows a change of the organisation's timezone. Open rounds keep the closing time that the
 * Admin typed, which is now a different moment. Closed rounds stay as they are, so an application
 * that was on time can't become late.
 *
 * The caller must hold the organisation's lock. Otherwise a round could be created with the old
 * timezone at the same moment, and be missed here.
 */
export async function moveOpenRounds(
  tx: Transaction,
  organisationId: number,
  timezone: string,
  now: Date,
): Promise<void> {
  for (const round of await lockOpenRounds(tx, organisationId, now)) {
    const closesAt = toInstant(round.closesOn, round.closesTime, timezone);
    if (closesAt <= now) {
      throw invalidFields({
        timezone: `In this timezone, the round "${round.name}" would already be closed. Change its closing time first`,
      });
    }
    await updateRound(tx, organisationId, round.id, { ...round, closesAt });
  }
}
