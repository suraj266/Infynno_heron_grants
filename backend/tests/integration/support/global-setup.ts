import { createMigratedDatabase } from './databases.js';
import { testDatabaseConfig } from './settings.js';

/** Runs once before all integration tests: they start with an empty, migrated database. */
export default async function setup(): Promise<void> {
  const db = await createMigratedDatabase(testDatabaseConfig());
  await db.destroy();
}
