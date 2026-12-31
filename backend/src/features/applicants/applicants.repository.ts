import type { Applicant, ApplicantType, NamedRecord } from '@heron/shared';
import type { Selectable } from 'kysely';
import { insertedId, type Database, type Transaction } from '../../infrastructure/database.js';
import type { Tables } from '../../infrastructure/database-tables.js';
import { isAfter } from '../../infrastructure/keyset.js';

/** What people enter about an applicant. The bank account is kept apart from it. */
export interface ApplicantDetails {
  name: string;
  type: ApplicantType;
}

interface ApplicantFilter {
  /** Part of the name. Capitals and accents make no difference. */
  search?: string;
  /** Continue after this applicant. */
  after?: { name: string; id: number };
  limit: number;
}

/** Applicants sorted by name, and by id where names are equal. */
export async function listApplicants(
  db: Database,
  organisationId: number,
  { search, after, limit }: ApplicantFilter,
): Promise<Applicant[]> {
  let query = selectApplicants(db, organisationId);
  if (search) query = query.where('applicants.name', 'like', `%${escapeLike(search)}%`);
  if (after) {
    query = query.where((eb) =>
      isAfter(
        eb,
        { column: 'applicants.name', id: 'applicants.id' },
        { value: after.name, id: after.id },
        'asc',
      ),
    );
  }
  const rows = await query
    .orderBy('applicants.name')
    .orderBy('applicants.id')
    .limit(limit)
    .execute();
  return rows.map(toApplicant);
}

/** One applicant of the organisation. Undefined if it doesn't exist or belongs to another one. */
export async function findApplicant(
  db: Database,
  organisationId: number,
  applicantId: number,
): Promise<Applicant | undefined> {
  const row = await selectApplicants(db, organisationId)
    .where('applicants.id', '=', applicantId)
    .executeTakeFirst();
  return row && toApplicant(row);
}

/** An applicant that must exist, such as one that this transaction has just changed. */
export async function getApplicant(
  db: Database,
  organisationId: number,
  applicantId: number,
): Promise<Applicant> {
  const row = await selectApplicants(db, organisationId)
    .where('applicants.id', '=', applicantId)
    .executeTakeFirstOrThrow();
  return toApplicant(row);
}

/** Whether the organisation has this applicant. Applicants are never deleted, so it stays true. */
export async function hasApplicant(
  db: Database,
  organisationId: number,
  applicantId: number,
): Promise<boolean> {
  const row = await db
    .selectFrom('applicants')
    .select('id')
    .where('org_id', '=', organisationId)
    .where('id', '=', applicantId)
    .executeTakeFirst();
  return row !== undefined;
}

/** The names of these applicants, by their id. One that the organisation doesn't have is missing. */
export async function findApplicantNames(
  db: Database,
  organisationId: number,
  ids: readonly number[],
): Promise<Map<number, NamedRecord>> {
  if (ids.length === 0) return new Map();
  const applicants = await db
    .selectFrom('applicants')
    .select(['id', 'name'])
    .where('org_id', '=', organisationId)
    .where('id', 'in', ids)
    .execute();
  return new Map(applicants.map((applicant) => [applicant.id, applicant]));
}

/** Adds an applicant and returns its id. */
export async function insertApplicant(
  db: Database,
  organisationId: number,
  { name, type }: ApplicantDetails,
): Promise<number> {
  const result = await db
    .insertInto('applicants')
    .values({ org_id: organisationId, name, type })
    .executeTakeFirstOrThrow();
  return insertedId(result);
}

/**
 * Locks an applicant's row until the transaction ends, so that nobody else can change it or its
 * bank account in between. Undefined if it doesn't exist in this organisation.
 */
export async function lockApplicant(
  tx: Transaction,
  organisationId: number,
  applicantId: number,
): Promise<(ApplicantDetails & { version: number }) | undefined> {
  return tx
    .selectFrom('applicants')
    .select(['name', 'type', 'version'])
    .where('org_id', '=', organisationId)
    .where('id', '=', applicantId)
    .forUpdate()
    .executeTakeFirst();
}

/** Changes the given values of an applicant, leaves the others as they are, and counts a version. */
export async function updateApplicant(
  tx: Transaction,
  organisationId: number,
  applicantId: number,
  { name, type }: Partial<ApplicantDetails>,
): Promise<void> {
  await tx
    .updateTable('applicants')
    .set((eb) => ({ name, type, version: eb('version', '+', 1) }))
    .where('org_id', '=', organisationId)
    .where('id', '=', applicantId)
    .execute();
}

/** Applicants with who saved their current bank account and when, but never the account itself. */
function selectApplicants(db: Database, organisationId: number) {
  return db
    .selectFrom('applicants')
    .leftJoin('applicant_bank_accounts as account', (join) =>
      join
        .onRef('account.org_id', '=', 'applicants.org_id')
        .onRef('account.applicant_id', '=', 'applicants.id')
        // Older versions stay in the table, and only the newest is the current account.
        .on('account.version', '=', (eb) =>
          eb
            .selectFrom('applicant_bank_accounts as any_version')
            .select(({ fn }) => fn.max('any_version.version').as('newest'))
            .whereRef('any_version.org_id', '=', 'applicants.org_id')
            .whereRef('any_version.applicant_id', '=', 'applicants.id'),
        ),
    )
    .leftJoin('users', (join) =>
      join
        .onRef('users.org_id', '=', 'account.org_id')
        .onRef('users.id', '=', 'account.created_by_user_id'),
    )
    .select([
      'applicants.id',
      'applicants.name',
      'applicants.type',
      'applicants.version',
      'account.created_at as account_saved_at',
      'users.name as account_saved_by',
    ])
    .where('applicants.org_id', '=', organisationId);
}

type ApplicantRow = Pick<Selectable<Tables['applicants']>, 'id' | 'name' | 'type' | 'version'> & {
  account_saved_at: Date | null;
  account_saved_by: string | null;
};

function toApplicant({
  account_saved_at,
  account_saved_by,
  ...applicant
}: ApplicantRow): Applicant {
  return {
    ...applicant,
    bankAccount:
      account_saved_at && account_saved_by !== null
        ? { savedAt: account_saved_at.toISOString(), savedBy: account_saved_by }
        : null,
  };
}

/** Makes `%` and `_` ordinary characters, so that searching for "100%" finds just that. */
export function escapeLike(text: string): string {
  return text.replaceAll(/[\\%_]/g, (character) => `\\${character}`);
}
