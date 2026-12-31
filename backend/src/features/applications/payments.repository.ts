import type { Payment } from '@heron/shared';
import type { Database, Transaction } from '../../infrastructure/database.js';
import type { Actor } from '../auth/permissions.js';

/** A payment that someone records. */
interface NewPayment {
  applicationId: number;
  reference: string;
  /** The exact version of the account that the money went to. Null if none was known. */
  bankAccountId: number | null;
  recordedBy: Actor;
}

/** The payment of an application, if it has been paid. */
export async function findPayment(
  db: Database,
  organisationId: number,
  applicationId: number,
): Promise<Payment | undefined> {
  const row = await db
    .selectFrom('payments')
    .leftJoin('users', (join) =>
      join
        .onRef('users.org_id', '=', 'payments.org_id')
        .onRef('users.id', '=', 'payments.recorded_by_user_id'),
    )
    .leftJoin('api_keys', (join) =>
      join
        .onRef('api_keys.org_id', '=', 'payments.org_id')
        .onRef('api_keys.id', '=', 'payments.recorded_by_api_key_id'),
    )
    .select([
      'payments.reference',
      'payments.paid_at',
      'users.name as user_name',
      'api_keys.name as api_key_name',
    ])
    .where('payments.org_id', '=', organisationId)
    .where('payments.application_id', '=', applicationId)
    .executeTakeFirst();
  if (!row) return undefined;

  const recordedBy = row.user_name ?? row.api_key_name;
  // The table has a CHECK that makes sure of one of the two.
  if (recordedBy === null) throw new Error(`Nobody recorded the payment of ${applicationId}`);
  return { reference: row.reference, paidAt: row.paid_at.toISOString(), recordedBy };
}

/** Saves the payment of an application. There can only be one, which the primary key ensures. */
export async function insertPayment(
  tx: Transaction,
  organisationId: number,
  { applicationId, reference, bankAccountId, recordedBy }: NewPayment,
): Promise<void> {
  await tx
    .insertInto('payments')
    .values({
      org_id: organisationId,
      application_id: applicationId,
      reference,
      bank_account_id: bankAccountId,
      recorded_by_user_id: recordedBy.type === 'user' ? recordedBy.userId : null,
      recorded_by_api_key_id: recordedBy.type === 'api_key' ? recordedBy.apiKeyId : null,
    })
    .execute();
}
