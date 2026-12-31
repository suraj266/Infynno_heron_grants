import type { Round } from '@heron/shared';
import type { Selectable } from 'kysely';
import { insertedId, type Database, type Transaction } from '../../infrastructure/database.js';
import type { Tables } from '../../infrastructure/database-tables.js';

/** A round as it is stored. Whether it is closed depends on the time, so that isn't part of it. */
export type StoredRound = Omit<Round, 'closesAt' | 'isClosed'> & { closesAt: Date };

/** Every round of the organisation, the one that closes last first. */
export async function listRounds(db: Database, organisationId: number): Promise<StoredRound[]> {
  const rows = await selectRounds(db, organisationId)
    .orderBy('closes_at', 'desc')
    .orderBy('id', 'desc')
    .execute();
  return rows.map(toStoredRound);
}

/** One round that is known to exist, such as one that this transaction has just changed. */
export async function getRound(
  db: Database,
  organisationId: number,
  roundId: number,
): Promise<StoredRound> {
  const row = await selectRounds(db, organisationId)
    .where('id', '=', roundId)
    .executeTakeFirstOrThrow();
  return toStoredRound(row);
}

/** One round of the organisation. Undefined if it doesn't exist or belongs to another one. */
export async function findRound(
  db: Database,
  organisationId: number,
  roundId: number,
): Promise<StoredRound | undefined> {
  const row = await selectRounds(db, organisationId).where('id', '=', roundId).executeTakeFirst();
  return row && toStoredRound(row);
}

/** Like `findRound`, and locks the round so that nobody else can change it or award from it. */
export async function lockRound(
  tx: Transaction,
  organisationId: number,
  roundId: number,
): Promise<StoredRound | undefined> {
  const row = await selectRounds(tx, organisationId)
    .where('id', '=', roundId)
    .forUpdate()
    .executeTakeFirst();
  return row && toStoredRound(row);
}

/** Locks every round that is still open at this moment, in the order of their ids. */
export async function lockOpenRounds(
  tx: Transaction,
  organisationId: number,
  now: Date,
): Promise<StoredRound[]> {
  const rows = await selectRounds(tx, organisationId)
    .where('closes_at', '>', now)
    .orderBy('id')
    .forUpdate()
    .execute();
  return rows.map(toStoredRound);
}

/** Adds a round without any awards and returns its id. */
export async function insertRound(
  db: Database,
  organisationId: number,
  round: Omit<StoredRound, 'id' | 'awardedMinor' | 'version'>,
): Promise<number> {
  const result = await db
    .insertInto('funding_rounds')
    .values({ org_id: organisationId, currency: round.currency, ...toChangeableColumns(round) })
    .executeTakeFirstOrThrow();
  return insertedId(result);
}

/**
 * Saves a round's name, budget and closing time, and counts a version. Its currency never changes,
 * and its awarded total belongs to the awards.
 */
export async function updateRound(
  tx: Transaction,
  organisationId: number,
  roundId: number,
  round: ChangeableRound,
): Promise<void> {
  await tx
    .updateTable('funding_rounds')
    .set((eb) => ({ ...toChangeableColumns(round), version: eb('version', '+', 1) }))
    .where('org_id', '=', organisationId)
    .where('id', '=', roundId)
    .execute();
}

/**
 * Adds an award to the total of a round, unless that takes it over the budget. Returns whether it
 * did.
 *
 * The limit is part of the UPDATE, because MySQL checks it while it holds the lock on the round.
 * With a check before the UPDATE, two awards at the same moment could both take the same money
 * (docs/decisions/007-concurrency.md).
 */
export async function addAward(
  tx: Transaction,
  organisationId: number,
  roundId: number,
  amountMinor: number,
): Promise<boolean> {
  const { numUpdatedRows } = await tx
    .updateTable('funding_rounds')
    .set((eb) => ({ awarded_minor: eb('awarded_minor', '+', amountMinor) }))
    .where('org_id', '=', organisationId)
    .where('id', '=', roundId)
    .where((eb) => eb(eb('awarded_minor', '+', amountMinor), '<=', eb.ref('budget_minor')))
    .executeTakeFirstOrThrow();
  return numUpdatedRows > 0n;
}

function selectRounds(db: Database, organisationId: number) {
  return db
    .selectFrom('funding_rounds')
    .select([
      'id',
      'name',
      'currency',
      'budget_minor',
      'awarded_minor',
      'closes_local',
      'closes_at',
      'version',
    ])
    .where('org_id', '=', organisationId);
}

type ChangeableRound = Pick<
  StoredRound,
  'name' | 'budgetMinor' | 'closesOn' | 'closesTime' | 'closesAt'
>;

function toChangeableColumns(round: ChangeableRound) {
  return {
    name: round.name,
    budget_minor: round.budgetMinor,
    // Not really UTC: the Z only puts what the Admin typed into the Date's UTC fields.
    closes_local: new Date(`${round.closesOn}T${round.closesTime}:00.000Z`),
    closes_at: round.closesAt,
  };
}

type RoundRow = Omit<Selectable<Tables['funding_rounds']>, 'org_id' | 'created_at' | 'updated_at'>;

function toStoredRound(row: RoundRow): StoredRound {
  const closesLocal = row.closes_local.toISOString();
  return {
    id: row.id,
    name: row.name,
    currency: row.currency,
    budgetMinor: row.budget_minor,
    awardedMinor: row.awarded_minor,
    closesOn: closesLocal.slice(0, 'YYYY-MM-DD'.length),
    closesTime: closesLocal.slice('YYYY-MM-DDT'.length, 'YYYY-MM-DDTHH:MM'.length),
    closesAt: row.closes_at,
    version: row.version,
  };
}
