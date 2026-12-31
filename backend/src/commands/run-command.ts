import { loadConfig, type Config } from '../config.js';
import { createDatabase, type Database } from '../infrastructure/database.js';
import { createLogger, type Logger } from '../infrastructure/logger.js';

/** What a command can use. */
export interface CommandContext {
  config: Config;
  db: Database;
  logger: Logger;
}

/**
 * Runs a one-shot command and closes its connections. The exit code is 0 if it succeeded and 1 if
 * not, which is how Compose knows whether the containers that wait for it may start.
 */
export async function runCommand(work: (context: CommandContext) => Promise<void>): Promise<void> {
  const config = loadConfig();
  const logger = createLogger({ level: config.logLevel, instanceName: config.instanceName });
  const db = createDatabase(config.database);
  try {
    await work({ config, db, logger });
  } catch (error) {
    logger.fatal({ err: error }, 'The command failed');
    process.exitCode = 1;
  } finally {
    await db.destroy();
  }
}
