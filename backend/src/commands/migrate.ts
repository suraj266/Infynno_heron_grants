/** Brings the database up to date. The API and the worker start after this has succeeded. */
import { runMigrations } from '../infrastructure/migrations.js';
import { runCommand } from './run-command.js';

await runCommand(async ({ db, logger }) => {
  const applied = await runMigrations(db, logger);
  logger.info({ applied: applied.length }, 'The database is up to date');
});
