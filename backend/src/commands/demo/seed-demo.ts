import type { Config } from '../../config.js';
import { insertApiKey, listApiKeys } from '../../features/api-keys/api-keys.repository.js';
import { hashSecretKey, prefixOf } from '../../features/api-keys/secret-key.js';
import { hashPassword } from '../../features/auth/password.js';
import {
  createOrganisation,
  findOrganisationId,
  getRoleId,
} from '../../features/organisations/organisations.repository.js';
import { insertUser, listUserEmails, listUsers } from '../../features/users/users.repository.js';
import { createDatabase, type Database, type Transaction } from '../../infrastructure/database.js';
import { createEncryption } from '../../infrastructure/encryption.js';
import type { FileStorage } from '../../infrastructure/file-storage.js';
import type { Logger } from '../../infrastructure/logger.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { DEMO_ORGANISATIONS, DEMO_PASSWORD, type DemoOrganisation } from './organisations.js';
import { playStory, silence } from './play-story.js';

interface SeedDependencies {
  config: Pick<Config, 'database' | 'encryptionKeys'>;
  storage: FileStorage;
  logger: Logger;
}

/**
 * Adds the demo data that isn't there yet and changes nothing that is, so it can be run again: a
 * password that someone changed stays as it is. An organisation that already has an API key is in
 * use, and gets no more rounds or applications: the key is added right before the story begins.
 */
export async function seedDemo({ config, storage, logger }: SeedDependencies): Promise<void> {
  // Of its own, because the stories change what their connection believes about the time.
  const db = createDatabase({ ...config.database, poolSize: 1 });
  try {
    await silence(db);
    const encryption = createEncryption(config.encryptionKeys);
    for (const organisation of DEMO_ORGANISATIONS) {
      const organisationId = await addOrganisation(db, organisation);
      if ((await listApiKeys(db, organisationId)).length > 0) {
        await checkStoryWasFinished(db, organisationId, organisation);
        continue;
      }

      const people = await findPeople(db, organisationId);
      const apiKeyId = await addApiKey(db, organisationId, organisation.apiKey);
      const stage = { ...organisation, organisationId, people, apiKeyId };
      await playStory({ db, storage, encryption, logger }, stage, organisation.story);
    }
  } finally {
    await db.destroy();
  }
}

/**
 * A story can't go on where it stopped, because its steps depend on each other. Applications are
 * never deleted, so with fewer than the story has, an earlier run was interrupted.
 */
async function checkStoryWasFinished(
  db: Database,
  organisationId: number,
  { name, story }: DemoOrganisation,
): Promise<void> {
  const { count } = await db
    .selectFrom('applications')
    .select(({ fn }) => fn.countAll<number>().as('count'))
    .where('org_id', '=', organisationId)
    .executeTakeFirstOrThrow();
  if (count >= story.applications.length) return;
  throw new Error(
    `The demo data of ${name} is incomplete, because an earlier run was interrupted. ` +
      'Empty the database with "docker compose down -v" and start again.',
  );
}

/** Creates the organisation and its users, or whatever of them is missing. Returns its id. */
function addOrganisation(db: Database, organisation: DemoOrganisation): Promise<number> {
  const { name, timezone, currency } = organisation;
  // All or nothing: emails are unique, so of two seeds at the same moment only one can succeed.
  return withTransaction(db, async (tx) => {
    const id =
      (await findOrganisationId(tx, name)) ??
      (await createOrganisation(tx, { name, timezone, currency }));
    await addMissingUsers(tx, id, organisation);
    return id;
  });
}

async function addMissingUsers(
  tx: Transaction,
  organisationId: number,
  { users, timezone }: DemoOrganisation,
): Promise<void> {
  const existing = new Set(await listUserEmails(tx, organisationId));
  for (const user of users) {
    if (existing.has(user.email)) continue;
    await insertUser(tx, organisationId, {
      email: user.email,
      name: user.name,
      passwordHash: await hashPassword(DEMO_PASSWORD),
      roleId: await getRoleId(tx, organisationId, user.role),
      timezone: user.timezone ?? timezone,
    });
  }
}

/**
 * Adds the API key of a partner system. Unlike every other key, its text is chosen here, so that the
 * README can say what it is.
 */
async function addApiKey(db: Database, organisationId: number, key: string): Promise<number> {
  const [admin] = (await listUsers(db, organisationId)).filter(({ role }) => role === 'admin');
  if (!admin) throw new Error('An API key needs an Admin who made it');
  return withTransaction(db, (tx) =>
    insertApiKey(tx, organisationId, {
      name: 'Partner portal (demo)',
      prefix: prefixOf(key),
      keyHash: hashSecretKey(key),
      access: 'read_write',
      createdBy: admin.id,
    }),
  );
}

/** The users of an organisation by the first part of their email, as the stories call them. */
async function findPeople(db: Database, organisationId: number) {
  const users = await listUsers(db, organisationId);
  return new Map(
    users.map(({ id, email, role }) => [email.split('@')[0] ?? email, { userId: id, role }]),
  );
}
