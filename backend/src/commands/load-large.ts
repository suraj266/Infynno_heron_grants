/** Loads 200,000 applications into the first demo organisation, and says how long it took. */
import {
  findOrganisationId,
  getSettings,
} from '../features/organisations/organisations.repository.js';
import { listUsers } from '../features/users/users.repository.js';
import { createDatabase } from '../infrastructure/database.js';
import { createEncryption } from '../infrastructure/encryption.js';
import { createS3Storage } from '../infrastructure/file-storage.js';
import { DEMO_ORGANISATIONS } from './demo/organisations.js';
import { seedDemo } from './demo/seed-demo.js';
import { FULL_SIZE, loadApplications } from './large/load-applications.js';
import { runCommand } from './run-command.js';

await runCommand(async ({ config, logger }) => {
  const startedAt = Date.now();
  const print = (text: string) => {
    const seconds = Math.round((Date.now() - startedAt) / 1000);
    process.stdout.write(`${String(seconds).padStart(4)} s  ${text}\n`);
  };

  const storage = createS3Storage(config.storage);
  const db = createDatabase({ ...config.database, poolSize: 1 });
  try {
    // Harmless if it was done before.
    await seedDemo({ config, storage, logger });
    const name = DEMO_ORGANISATIONS[0]?.name ?? '';
    const organisationId = await findOrganisationId(db, name);
    if (organisationId === undefined) throw new Error('The demo has no organisation');
    print(`Loading ${FULL_SIZE.applications.toLocaleString('en-GB')} applications into ${name}`);

    const { timezone, currency } = await getSettings(db, organisationId);
    const people = (await listUsers(db, organisationId)).filter((user) => !user.deactivatedAt);
    const encryption = createEncryption(config.encryptionKeys);
    await loadApplications(
      {
        db,
        storage,
        encryption,
        onProgress: (loaded) => print(`${loaded.toLocaleString('en-GB')} applications`),
      },
      { organisationId, timezone, currency, people },
    );
    print('Done');
  } finally {
    storage.close();
    await db.destroy();
  }
});
