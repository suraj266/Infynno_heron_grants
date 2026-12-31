import {
  ROLES,
  type OrganisationSettings,
  type Role,
  type UpdateSettingsInput,
} from '@heron/shared';
import type { Selectable } from 'kysely';
import { insertedId, type Database, type Transaction } from '../../infrastructure/database.js';
import type { Tables } from '../../infrastructure/database-tables.js';

/** What people see for each built-in role. */
const ROLE_NAMES: Readonly<Record<Role, string>> = {
  officer: 'Officer',
  reviewer: 'Reviewer',
  admin: 'Admin',
};

interface NewOrganisation {
  name: string;
  timezone: string;
  currency: string;
}

/**
 * Creates an organisation with its three built-in roles, and returns its id. It needs a
 * transaction, because an organisation without its roles couldn't have any users.
 */
export async function createOrganisation(
  tx: Transaction,
  organisation: NewOrganisation,
): Promise<number> {
  const result = await tx
    .insertInto('organisations')
    .values(organisation)
    .executeTakeFirstOrThrow();
  const id = insertedId(result);
  await tx
    .insertInto('roles')
    .values(ROLES.map((code) => ({ org_id: id, code, name: ROLE_NAMES[code] })))
    .execute();
  return id;
}

/** The id of the oldest organisation with this name, if there is one. */
export async function findOrganisationId(db: Database, name: string): Promise<number | undefined> {
  const row = await db
    .selectFrom('organisations')
    .select('id')
    .where('name', '=', name)
    .orderBy('id')
    .executeTakeFirst();
  return row?.id;
}

/** The id of one of the organisation's built-in roles, which is what a user row points at. */
export async function getRoleId(db: Database, organisationId: number, role: Role): Promise<number> {
  const row = await db
    .selectFrom('roles')
    .select('id')
    .where('org_id', '=', organisationId)
    .where('code', '=', role)
    .executeTakeFirstOrThrow();
  return row.id;
}

/** The organisation's settings, for showing or copying them. */
export async function getSettings(
  db: Database,
  organisationId: number,
): Promise<OrganisationSettings> {
  return toSettings(await selectSettings(db, organisationId).executeTakeFirstOrThrow());
}

/**
 * Locks the organisation until the transaction ends, and returns its settings. For changes that
 * must happen one at a time in each organisation. It is the first lock a transaction takes.
 */
export async function lockOrganisation(
  tx: Transaction,
  organisationId: number,
): Promise<OrganisationSettings> {
  return toSettings(await selectSettings(tx, organisationId).forUpdate().executeTakeFirstOrThrow());
}

/**
 * Returns the settings and keeps them as they are until the transaction ends. Many transactions
 * can hold this lock at once. Only `lockOrganisation` has to wait for them, and they for it.
 *
 * Every history entry takes this lock too, because it refers to the organisation. So a transaction
 * that locks something else and then writes history must take it first, to keep the order of locks
 * (docs/decisions/007-concurrency.md).
 */
export async function lockOrganisationForShare(
  tx: Transaction,
  organisationId: number,
): Promise<OrganisationSettings> {
  return toSettings(await selectSettings(tx, organisationId).forShare().executeTakeFirstOrThrow());
}

/** Changes the given settings, leaves the others as they are, and counts a version. */
export async function updateSettings(
  tx: Transaction,
  organisationId: number,
  { timezone, currency, defaultClosingTime }: Omit<UpdateSettingsInput, 'version'>,
): Promise<void> {
  await tx
    .updateTable('organisations')
    .set((eb) => ({
      timezone,
      currency,
      default_closing_time: defaultClosingTime,
      version: eb('version', '+', 1),
    }))
    .where('id', '=', organisationId)
    .execute();
}

function selectSettings(db: Database, organisationId: number) {
  return db
    .selectFrom('organisations')
    .select(['name', 'timezone', 'currency', 'default_closing_time', 'version'])
    .where('id', '=', organisationId);
}

type SettingsRow = Pick<
  Selectable<Tables['organisations']>,
  'name' | 'timezone' | 'currency' | 'default_closing_time' | 'version'
>;

function toSettings(row: SettingsRow): OrganisationSettings {
  return {
    name: row.name,
    timezone: row.timezone,
    currency: row.currency,
    // The database adds seconds, which nobody can choose.
    defaultClosingTime: row.default_closing_time.slice(0, 'HH:MM'.length),
    version: row.version,
  };
}
