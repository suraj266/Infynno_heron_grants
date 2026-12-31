import type {
  Applicant,
  CreateApplicantInput,
  ListApplicantsInput,
  Page,
  SaveBankAccountInput,
  UpdateApplicantInput,
} from '@heron/shared';
import { recordNotFound, staleVersion } from '../../errors.js';
import type { Database } from '../../infrastructure/database.js';
import type { Encryption } from '../../infrastructure/encryption.js';
import { decodeCursor, toPage } from '../../infrastructure/keyset.js';
import type { Logger } from '../../infrastructure/logger.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { changesBetween, recordAudit } from '../audit/record-audit.js';
import type { Actor, UserActor } from '../auth/permissions.js';
import { emailAboutBankAccount } from '../emails/queue-emails.js';
import { lockOrganisationForShare } from '../organisations/organisations.repository.js';
import {
  findApplicant,
  getApplicant,
  insertApplicant,
  listApplicants,
  lockApplicant,
  updateApplicant,
} from './applicants.repository.js';
import {
  findCurrentBankAccount,
  insertBankAccounts,
  type StoredBankAccount,
} from './bank-accounts.repository.js';

/** The organisations that apply for grants, and the bank accounts they are paid into. */
export interface ApplicantsService {
  /** One page of applicants, sorted by name. */
  list(actor: Actor, input: ListApplicantsInput): Promise<Page<Applicant>>;
  get(actor: Actor, applicantId: number): Promise<Applicant>;
  create(actor: Actor, input: CreateApplicantInput, requestId: string): Promise<Applicant>;
  /** Changes the name, type or both. */
  update(
    actor: Actor,
    applicantId: number,
    input: UpdateApplicantInput,
    requestId: string,
  ): Promise<Applicant>;
  /**
   * Makes this the applicant's bank account and keeps the earlier ones. Saving the current account
   * again changes nothing, because nginx may send a PUT twice. One that can't be decrypted any more
   * is replaced, because entering the IBAN again is the only way to repair it.
   */
  saveBankAccount(
    actor: UserActor,
    applicantId: number,
    input: SaveBankAccountInput,
    requestId: string,
  ): Promise<Applicant>;
}

interface ApplicantsDependencies {
  db: Database;
  encryption: Encryption;
  logger: Logger;
}

/** Creates the service for applicants. */
export function createApplicantsService({
  db,
  encryption,
  logger,
}: ApplicantsDependencies): ApplicantsService {
  function isSameIban(account: StoredBankAccount, iban: string, context: object): boolean {
    try {
      return account.readIban() === iban;
    } catch (error) {
      logger.warn({ err: error, ...context }, 'A bank account can no longer be decrypted');
      return false;
    }
  }

  return {
    async list({ organisationId }, { search, cursor, limit }) {
      const applicants = await listApplicants(db, organisationId, {
        search,
        after: cursor === undefined ? undefined : toLastApplicant(cursor),
        limit: limit + 1,
      });
      return toPage(applicants, limit, ({ name, id }) => ({ value: name, id }));
    },

    async get({ organisationId }, applicantId) {
      const applicant = await findApplicant(db, organisationId, applicantId);
      if (!applicant) throw recordNotFound('applicant');
      return applicant;
    },

    create(actor, { name, type }, requestId) {
      const { organisationId } = actor;
      return withTransaction(db, async (tx) => {
        const applicantId = await insertApplicant(tx, organisationId, { name, type });
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'applicant.created',
          entityType: 'applicant',
          entityId: applicantId,
          changes: { name: { from: null, to: name }, type: { from: null, to: type } },
        });
        return getApplicant(tx, organisationId, applicantId);
      });
    },

    update(actor, applicantId, { version, name, type }, requestId) {
      const { organisationId } = actor;
      return withTransaction(db, async (tx) => {
        // The organisation before the applicant, as everywhere.
        await lockOrganisationForShare(tx, organisationId);
        const applicant = await lockApplicant(tx, organisationId, applicantId);
        if (!applicant) throw recordNotFound('applicant');
        if (applicant.version !== version) throw staleVersion();

        const changes = changesBetween(applicant, { name, type });
        if (changes) {
          await updateApplicant(tx, organisationId, applicantId, { name, type });
          await recordAudit(tx, {
            actor,
            requestId,
            action: 'applicant.updated',
            entityType: 'applicant',
            entityId: applicantId,
            changes,
          });
        }
        return getApplicant(tx, organisationId, applicantId);
      });
    },

    saveBankAccount(actor, applicantId, { iban }, requestId) {
      const { organisationId, userId } = actor;
      return withTransaction(db, async (tx) => {
        // The organisation before the applicant, as everywhere.
        await lockOrganisationForShare(tx, organisationId);
        const applicant = await lockApplicant(tx, organisationId, applicantId);
        if (!applicant) throw recordNotFound('applicant');

        const current = await findCurrentBankAccount(tx, encryption, organisationId, applicantId);
        if (!current || !isSameIban(current, iban, { applicantId, requestId })) {
          const version = (current?.version ?? 0) + 1;
          const account = { applicantId, iban, version, savedBy: userId };
          await insertBankAccounts(tx, encryption, organisationId, [account]);
          await recordAudit(tx, {
            actor,
            requestId,
            action: 'applicant.bank_account_changed',
            entityType: 'applicant',
            entityId: applicantId,
            // Which account it was is in that version's own row. An IBAN never gets into the history.
            changes: { bankAccountVersion: { from: current?.version ?? null, to: version } },
          });
          await emailAboutBankAccount(tx, { organisationId, applicantId, version });
        }
        return getApplicant(tx, organisationId, applicantId);
      });
    },
  };
}

/** Where the previous page ended. Our own cursors for this list always hold a name. */
function toLastApplicant(cursor: string): { name: string; id: number } {
  const { value, id } = decodeCursor(cursor);
  return { name: String(value), id };
}
