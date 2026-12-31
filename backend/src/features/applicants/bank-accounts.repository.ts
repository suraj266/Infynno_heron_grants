/**
 * The only file that can store or read an IBAN (docs/decisions/012-bank-accounts.md). It is
 * encrypted on its way into the database and decrypted on its way out, so nobody can forget to.
 */
import type { Database, Transaction } from '../../infrastructure/database.js';
import type { Encryption } from '../../infrastructure/encryption.js';

/** An applicant's bank account as it is stored. */
export interface StoredBankAccount {
  /** The row of exactly this version, which a payment points to. */
  id: number;
  /** Counts the applicant's bank accounts, starting at 1. The highest is the current one. */
  version: number;
  savedAt: Date;
  /** The name of the user who entered it. */
  savedBy: string;
  /**
   * Decrypts the IBAN, which must never reach a log, the history or an error message. Throws if its
   * key is gone or the stored value was changed.
   */
  readIban(): string;
}

/** A new version of an applicant's bank account. */
interface NewBankAccount {
  applicantId: number;
  iban: string;
  version: number;
  /** The user who entered it. */
  savedBy: number;
}

/**
 * The applicant's current bank account, if there is one. Whoever calls this decides who may see
 * its IBAN.
 */
export async function findCurrentBankAccount(
  db: Database,
  encryption: Encryption,
  organisationId: number,
  applicantId: number,
): Promise<StoredBankAccount | undefined> {
  const row = await db
    .selectFrom('applicant_bank_accounts as account')
    .innerJoin('users', (join) =>
      join
        .onRef('users.org_id', '=', 'account.org_id')
        .onRef('users.id', '=', 'account.created_by_user_id'),
    )
    .select([
      'account.id',
      'account.version',
      'account.iban_encrypted',
      'account.encryption_key_id',
      'account.created_at',
      'users.name as saved_by',
    ])
    .where('account.org_id', '=', organisationId)
    .where('account.applicant_id', '=', applicantId)
    .orderBy('account.version', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (!row) return undefined;

  return {
    id: row.id,
    version: row.version,
    savedAt: row.created_at,
    savedBy: row.saved_by,
    readIban: () =>
      encryption.decrypt(
        { data: row.iban_encrypted, keyId: row.encryption_key_id },
        encryptionContext(organisationId, applicantId),
      ),
  };
}

/** That someone saved a bank account. Without the IBAN, for telling others about it. */
export interface BankAccountChange {
  applicantName: string;
  version: number;
  savedAt: Date;
  /** The name of the user who entered it. */
  savedBy: string;
}

/** Who saved this version of an applicant's bank account, and when. */
export function findBankAccountChange(
  db: Database,
  organisationId: number,
  { applicantId, version }: { applicantId: number; version: number },
): Promise<BankAccountChange | undefined> {
  return db
    .selectFrom('applicant_bank_accounts as account')
    .innerJoin('applicants', (join) =>
      join
        .onRef('applicants.org_id', '=', 'account.org_id')
        .onRef('applicants.id', '=', 'account.applicant_id'),
    )
    .innerJoin('users', (join) =>
      join
        .onRef('users.org_id', '=', 'account.org_id')
        .onRef('users.id', '=', 'account.created_by_user_id'),
    )
    .select([
      'applicants.name as applicantName',
      'account.version',
      'account.created_at as savedAt',
      'users.name as savedBy',
    ])
    .where('account.org_id', '=', organisationId)
    .where('account.applicant_id', '=', applicantId)
    .where('account.version', '=', version)
    .executeTakeFirst();
}

/**
 * Adds bank accounts next to the earlier ones, which stay as they are. The caller holds the lock on
 * each applicant, because two people could otherwise get the same version number.
 */
export async function insertBankAccounts(
  tx: Transaction,
  encryption: Encryption,
  organisationId: number,
  accounts: readonly NewBankAccount[],
): Promise<void> {
  const rows = accounts.map(({ applicantId, iban, version, savedBy }) => {
    const { data, keyId } = encryption.encrypt(
      iban,
      encryptionContext(organisationId, applicantId),
    );
    return {
      org_id: organisationId,
      applicant_id: applicantId,
      version,
      iban_encrypted: data,
      encryption_key_id: keyId,
      created_by_user_id: savedBy,
    };
  });
  await tx.insertInto('applicant_bank_accounts').values(rows).execute();
}

/**
 * Ties an encrypted IBAN to its applicant. Someone who can write to the database still can't have
 * an applicant paid into another one's account by copying the row.
 */
function encryptionContext(organisationId: number, applicantId: number): string {
  return `bank-account:${organisationId}:${applicantId}`;
}
