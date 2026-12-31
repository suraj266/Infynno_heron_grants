import type { Conflict, NamedRecord } from '@heron/shared';
import type { Database, Transaction } from '../../infrastructure/database.js';
import { escapeLike } from '../applicants/applicants.repository.js';

/** Who has a conflict of interest, and with which applicant. */
interface ConflictKey {
  userId: number;
  applicantId: number;
}

/** Everything this person has declared, sorted by the name of the applicant. */
export async function listConflicts(
  db: Database,
  organisationId: number,
  userId: number,
): Promise<Conflict[]> {
  const rows = await selectConflicts(db, organisationId, userId)
    .orderBy('applicants.name')
    .orderBy('applicants.id')
    .execute();
  return rows.map(toConflict);
}

/** One conflict of interest. Undefined if it isn't declared. */
export async function findConflict(
  db: Database,
  organisationId: number,
  { userId, applicantId }: ConflictKey,
): Promise<Conflict | undefined> {
  const row = await selectConflicts(db, organisationId, userId)
    .where('applicants.id', '=', applicantId)
    .executeTakeFirst();
  return row && toConflict(row);
}

/** One conflict of interest that is known to exist, such as one that was just declared. */
export async function getConflict(
  db: Database,
  organisationId: number,
  { userId, applicantId }: ConflictKey,
): Promise<Conflict> {
  return toConflict(
    await selectConflicts(db, organisationId, userId)
      .where('applicants.id', '=', applicantId)
      .executeTakeFirstOrThrow(),
  );
}

/** Saves a conflict of interest that isn't declared yet. */
export async function insertConflict(
  tx: Transaction,
  organisationId: number,
  { userId, applicantId }: ConflictKey,
): Promise<void> {
  await tx
    .insertInto('reviewer_conflicts')
    .values({ org_id: organisationId, user_id: userId, applicant_id: applicantId })
    .execute();
}

/** Removes a conflict of interest, and returns whether there was one. */
export async function deleteConflict(
  tx: Transaction,
  organisationId: number,
  { userId, applicantId }: ConflictKey,
): Promise<boolean> {
  const { numDeletedRows } = await tx
    .deleteFrom('reviewer_conflicts')
    .where('org_id', '=', organisationId)
    .where('user_id', '=', userId)
    .where('applicant_id', '=', applicantId)
    .executeTakeFirstOrThrow();
  return numDeletedRows > 0;
}

/** Applicants that this person has no conflict with, by part of their name and sorted by name. */
export function findApplicantsWithoutConflict(
  db: Database,
  organisationId: number,
  { userId, search, limit }: { userId: number; search: string; limit: number },
): Promise<NamedRecord[]> {
  return db
    .selectFrom('applicants')
    .select(['id', 'name'])
    .where('org_id', '=', organisationId)
    .where('name', 'like', `%${escapeLike(search)}%`)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('reviewer_conflicts as conflict')
            .select('conflict.applicant_id')
            .whereRef('conflict.org_id', '=', 'applicants.org_id')
            .where('conflict.user_id', '=', userId)
            .whereRef('conflict.applicant_id', '=', 'applicants.id'),
        ),
      ),
    )
    .orderBy('name')
    .orderBy('id')
    .limit(limit)
    .execute();
}

function selectConflicts(db: Database, organisationId: number, userId: number) {
  return db
    .selectFrom('reviewer_conflicts as conflict')
    .innerJoin('applicants', (join) =>
      join
        .onRef('applicants.org_id', '=', 'conflict.org_id')
        .onRef('applicants.id', '=', 'conflict.applicant_id'),
    )
    .select(['applicants.id', 'applicants.name', 'conflict.created_at'])
    .where('conflict.org_id', '=', organisationId)
    .where('conflict.user_id', '=', userId);
}

function toConflict({ id, name, created_at }: NamedRecord & { created_at: Date }): Conflict {
  return { applicant: { id, name }, declaredAt: created_at.toISOString() };
}
