import type { ApplicationDetail, PayeeBankAccount, RecordPaymentInput } from '@heron/shared';
import { AppError } from '../../errors.js';
import type { Database, Transaction } from '../../infrastructure/database.js';
import type { Encryption } from '../../infrastructure/encryption.js';
import type { Logger } from '../../infrastructure/logger.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { getApplicant } from '../applicants/applicants.repository.js';
import {
  findCurrentBankAccount,
  type StoredBankAccount,
} from '../applicants/bank-accounts.repository.js';
import { recordAudit } from '../audit/record-audit.js';
import { can, requireCan, type Actor, type ApiKeyActor } from '../auth/permissions.js';
import { lockOrganisationForShare } from '../organisations/organisations.repository.js';
import { wrongState } from './application-actions.js';
import { lockForChange, lockVisibleApplication } from './application-changes.js';
import { getApplicationDetail } from './application-detail.js';
import type { LockedApplication } from './applications.repository.js';
import { changeState } from './change-state.js';
import { findPayment, insertPayment } from './payments.repository.js';

/** Paying the grants that were awarded. */
export interface PaymentsService {
  /**
   * The bank account to pay an Awarded application into. This is the only way to see an IBAN, and
   * every look at one is in the history (docs/decisions/012-bank-accounts.md).
   */
  viewBankAccount(
    actor: Actor,
    applicationId: number,
    requestId: string,
  ): Promise<PayeeBankAccount>;
  /**
   * Records that the grant was paid. The same reference again changes nothing and returns the
   * application, so that a request can be repeated safely after a timeout.
   */
  record(
    actor: Actor,
    applicationId: number,
    input: RecordPaymentInput,
    requestId: string,
  ): Promise<ApplicationDetail>;
  /**
   * The same for a partner, such as a finance system. It was never shown a version or a bank
   * account, so it can't say which ones it has seen. People always have to, so this is for keys only.
   */
  recordFromPartner(
    actor: ApiKeyActor,
    applicationId: number,
    reference: string,
    requestId: string,
  ): Promise<ApplicationDetail>;
}

interface PaymentsDependencies {
  db: Database;
  encryption: Encryption;
  logger: Logger;
}

/** Creates the service for payments. */
export function createPaymentsService({
  db,
  encryption,
  logger,
}: PaymentsDependencies): PaymentsService {
  function readIban(account: StoredBankAccount, context: object): string {
    try {
      return account.readIban();
    } catch (error) {
      logger.warn({ err: error, ...context }, 'A bank account can no longer be decrypted');
      throw new AppError(
        'conflict',
        'bank_account_unreadable',
        "This bank account can't be read any more. Enter the applicant's IBAN again.",
      );
    }
  }

  /** Records a payment. `seen` is what the payer looked at before, which a partner can't. */
  async function pay(
    actor: Actor,
    applicationId: number,
    reference: string,
    seen: Pick<RecordPaymentInput, 'version' | 'bankAccountVersion'> | undefined,
    requestId: string,
  ): Promise<ApplicationDetail> {
    requireCan(actor, 'payments.record');
    const { organisationId } = actor;
    return withTransaction(db, async (tx) => {
      // The organisation before the application, as everywhere.
      await lockOrganisationForShare(tx, organisationId);
      const { version } = await lockVisibleApplication(tx, actor, applicationId);
      // Before the version and the state are checked: the first payment changed both, so a
      // repeated request would never get past them.
      const earlier = await findPayment(tx, organisationId, applicationId);
      if (earlier) {
        if (earlier.reference !== reference) throw alreadyPaid();
        return getApplicationDetail(tx, actor, applicationId);
      }

      const application = await lockForChange(tx, {
        action: 'record_payment',
        actor,
        applicationId,
        version: seen ? seen.version : version,
        requestId,
      });
      const payeeId = payeeOf(application);
      const bankAccountId = seen
        ? await requireSameAccount(tx, actor, payeeId, seen.bankAccountVersion)
        : null;
      await insertPayment(tx, organisationId, {
        applicationId,
        reference,
        bankAccountId,
        recordedBy: actor,
      });
      const changes = { paymentReference: { from: null, to: reference } };
      await changeState(tx, application, { to: 'disbursed', changes }, { actor, requestId });
      return getApplicationDetail(tx, actor, applicationId);
    });
  }

  /**
   * The id of the account that the payer was shown, which must still be the current one. Swapping
   * an account just before a payment is a well-known kind of fraud. Null if there is no account.
   *
   * Someone who may not see bank accounts wasn't shown one. Then none is noted with the payment,
   * and nothing here tells them whether there is one.
   */
  async function requireSameAccount(
    tx: Transaction,
    actor: Actor,
    applicantId: number,
    shownVersion: number | null,
  ): Promise<number | null> {
    if (!can(actor, 'bank_accounts.view')) return null;
    const { organisationId } = actor;
    const current = await findCurrentBankAccount(tx, encryption, organisationId, applicantId);
    if ((current?.version ?? null) !== shownVersion) {
      throw new AppError(
        'conflict',
        'bank_account_changed',
        "The applicant's bank account has changed since you opened it. Look at it again before you pay.",
      );
    }
    return current?.id ?? null;
  }

  return {
    async viewBankAccount(actor, applicationId, requestId) {
      requireCan(actor, 'bank_accounts.view');
      const { organisationId } = actor;
      return withTransaction(db, async (tx) => {
        // The organisation before the application, as everywhere.
        await lockOrganisationForShare(tx, organisationId);
        const application = await lockVisibleApplication(tx, actor, applicationId);
        if (application.state !== 'awarded') {
          throw wrongState('A bank account is only shown for paying an awarded application');
        }

        const applicantId = payeeOf(application);
        const { name } = await getApplicant(tx, organisationId, applicantId);
        const account = await findCurrentBankAccount(tx, encryption, organisationId, applicantId);
        const payee = { id: applicantId, name };
        // There was nothing to see, so the history doesn't say that someone saw it.
        if (!account) return { payee, bankAccount: null };

        const bankAccount = {
          iban: readIban(account, { applicantId, requestId }),
          version: account.version,
          savedAt: account.savedAt.toISOString(),
          savedBy: account.savedBy,
        };
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'application.bank_account_viewed',
          entityType: 'application',
          entityId: applicationId,
          applicationId,
        });
        return { payee, bankAccount };
      });
    },

    record(actor, applicationId, { reference, ...seen }, requestId) {
      return pay(actor, applicationId, reference, seen, requestId);
    },

    recordFromPartner(actor, applicationId, reference, requestId) {
      return pay(actor, applicationId, reference, undefined, requestId);
    },
  };
}

/** The applicant that gets the money. */
function payeeOf({ id, applicantId }: LockedApplication): number {
  // The table has a CHECK that makes sure of it for every awarded application.
  if (applicantId === null) throw new Error(`Application ${id} has no applicant to pay`);
  return applicantId;
}

function alreadyPaid(): AppError {
  return new AppError(
    'conflict',
    'already_paid',
    'This grant has already been paid, with another payment reference',
  );
}
