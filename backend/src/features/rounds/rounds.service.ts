import {
  formatMoney,
  type CreateRoundInput,
  type Round,
  type UpdateRoundInput,
} from '@heron/shared';
import { invalidFields, recordNotFound, staleVersion } from '../../errors.js';
import type { Clock } from '../../infrastructure/clock.js';
import type { Database } from '../../infrastructure/database.js';
import { toInstant } from '../../infrastructure/local-time.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { changesBetween, recordAudit } from '../audit/record-audit.js';
import type { Actor } from '../auth/permissions.js';
import { lockOrganisationForShare } from '../organisations/organisations.repository.js';
import {
  getRound,
  insertRound,
  listRounds,
  lockRound,
  updateRound,
  type StoredRound,
} from './rounds.repository.js';

/** The organisation's funding rounds. */
export interface RoundsService {
  /** Every round, the one that closes last first. */
  list(actor: Actor): Promise<Round[]>;
  /** Adds a round in the organisation's currency, which it then keeps. */
  create(actor: Actor, input: CreateRoundInput, requestId: string): Promise<Round>;
  /** Changes the given values. A changed closing time must be in the future. */
  update(actor: Actor, roundId: number, input: UpdateRoundInput, requestId: string): Promise<Round>;
}

/** Creates the rounds service. */
export function createRoundsService(db: Database, clock: Clock): RoundsService {
  return {
    async list({ organisationId }) {
      const rounds = await listRounds(db, organisationId);
      const now = clock();
      return rounds.map((round) => toRound(round, now));
    },

    create(actor, { name, budgetMinor, closesOn, closesTime }, requestId) {
      const { organisationId } = actor;
      return withTransaction(db, async (tx) => {
        const settings = await lockOrganisationForShare(tx, organisationId);
        const now = clock();
        const closing = { closesOn, closesTime: closesTime ?? settings.defaultClosingTime };
        const round = {
          name,
          budgetMinor,
          currency: settings.currency,
          ...closing,
          closesAt: futureClosingMoment(closing, settings.timezone, now),
        };
        const id = await insertRound(tx, organisationId, round);
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'round.created',
          entityType: 'round',
          entityId: id,
          changes: {
            name: { from: null, to: name },
            budgetMinor: { from: null, to: budgetMinor },
            currency: { from: null, to: settings.currency },
            closesOn: { from: null, to: closing.closesOn },
            closesTime: { from: null, to: closing.closesTime },
          },
        });
        return toRound({ ...round, id, awardedMinor: 0, version: 1 }, now);
      });
    },

    update(actor, roundId, { version, ...values }, requestId) {
      const { organisationId } = actor;
      return withTransaction(db, async (tx) => {
        const { timezone } = await lockOrganisationForShare(tx, organisationId);
        const before = await lockRound(tx, organisationId, roundId);
        if (!before) throw recordNotFound('round');
        if (before.version !== version) throw staleVersion();

        const now = clock();
        const changes = changesBetween(before, values);
        if (!changes) return toRound(before, now);

        const after = { ...before, ...values };
        // Only a new closing time has to be in the future, so a closed round can be renamed.
        if (after.closesOn !== before.closesOn || after.closesTime !== before.closesTime) {
          after.closesAt = futureClosingMoment(after, timezone, now);
        }
        if (after.budgetMinor < after.awardedMinor) throw budgetBelowAwards(after);

        await updateRound(tx, organisationId, roundId, after);
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'round.updated',
          entityType: 'round',
          entityId: roundId,
          changes,
        });
        return toRound(await getRound(tx, organisationId, roundId), now);
      });
    },
  };
}

/** The moment in UTC at which a round closes. An Admin can't close a round in the past. */
function futureClosingMoment(
  { closesOn, closesTime }: Pick<StoredRound, 'closesOn' | 'closesTime'>,
  timezone: string,
  now: Date,
): Date {
  const closesAt = toInstant(closesOn, closesTime, timezone);
  if (closesAt <= now) {
    throw invalidFields({ closesOn: 'Choose a closing date and time in the future' });
  }
  return closesAt;
}

function budgetBelowAwards({ awardedMinor, currency }: StoredRound) {
  const awarded = formatMoney(awardedMinor, currency);
  return invalidFields({
    budgetMinor: `The budget can't be less than the ${awarded} already awarded`,
  });
}

function toRound({ closesAt, ...round }: StoredRound, now: Date): Round {
  return { ...round, closesAt: closesAt.toISOString(), isClosed: closesAt <= now };
}
