import type { OrganisationSettings, UpdateSettingsInput } from '@heron/shared';
import { staleVersion } from '../../errors.js';
import type { Clock } from '../../infrastructure/clock.js';
import type { Database } from '../../infrastructure/database.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { changesBetween, recordAudit } from '../audit/record-audit.js';
import type { Actor } from '../auth/permissions.js';
import { moveOpenRounds } from '../rounds/move-open-rounds.js';
import { getSettings, lockOrganisation, updateSettings } from './organisations.repository.js';

/** The organisation's timezone, currency and default closing time. */
export interface SettingsService {
  get(actor: Actor): Promise<OrganisationSettings>;
  /**
   * Changes the given settings. A new timezone moves the open rounds with it. A new currency or
   * default closing time is only for rounds created from now on.
   */
  update(
    actor: Actor,
    input: UpdateSettingsInput,
    requestId: string,
  ): Promise<OrganisationSettings>;
}

/** Creates the settings service. */
export function createSettingsService(db: Database, clock: Clock): SettingsService {
  return {
    get({ organisationId }) {
      return getSettings(db, organisationId);
    },

    update(actor, { version, ...values }, requestId) {
      const { organisationId } = actor;
      return withTransaction(db, async (tx) => {
        const before = await lockOrganisation(tx, organisationId);
        if (before.version !== version) throw staleVersion();
        const changes = changesBetween(before, values);
        if (!changes) return before;

        if (values.timezone !== undefined && values.timezone !== before.timezone) {
          await moveOpenRounds(tx, organisationId, values.timezone, clock());
        }
        await updateSettings(tx, organisationId, values);
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'settings.updated',
          entityType: 'organisation',
          entityId: organisationId,
          changes,
        });
        return getSettings(tx, organisationId);
      });
    },
  };
}
