/** Starts the API. */
import { loadConfig } from './config.js';
import { systemClock } from './infrastructure/clock.js';
import { createDatabase } from './infrastructure/database.js';
import { createS3Storage } from './infrastructure/file-storage.js';
import { createLogger } from './infrastructure/logger.js';
import { createRedis } from './infrastructure/redis.js';
import { stopOnSignal } from './infrastructure/stop-on-signal.js';
import { startServer } from './server.js';

/** Docker waits 10 seconds before it kills a container. */
const STOP_TIME_LIMIT_MS = 8_000;

const config = loadConfig();
const logger = createLogger({ level: config.logLevel, instanceName: config.instanceName });
const db = createDatabase(config.database);
const redis = createRedis({ url: config.redisUrl, logger });
const storage = createS3Storage(config.storage);

const server = await startServer(
  { config, db, redis, storage, logger, clock: systemClock },
  config.port,
);
stopOnSignal({ logger, stop: () => server.stop(), timeLimitMs: STOP_TIME_LIMIT_MS });
logger.info({ port: server.port, environment: config.environment }, 'API started');
