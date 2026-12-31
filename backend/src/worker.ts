/** Starts the worker, which does slow or unreliable work outside requests. */
import { randomBytes } from 'node:crypto';
import { loadConfig } from './config.js';
import { cleanUpSessions } from './features/auth/session-cleanup.js';
import { createEmailHandler } from './features/emails/send-email.js';
import { cleanUpExports } from './features/exports/export-cleanup.js';
import { createExportHandler } from './features/exports/export-handler.js';
import { createExtractionHandler } from './features/extraction/extraction.service.js';
import { announceChanges, createAnnouncer } from './features/live/announcements.js';
import { createWebhookHandler } from './features/webhooks/deliver-webhook.js';
import { systemClock } from './infrastructure/clock.js';
import { createDatabase } from './infrastructure/database.js';
import { createEncryption } from './infrastructure/encryption.js';
import { createS3Storage } from './infrastructure/file-storage.js';
import { createLogger } from './infrastructure/logger.js';
import { createMailer } from './infrastructure/mailer.js';
import { createRedis } from './infrastructure/redis.js';
import { stopOnSignal } from './infrastructure/stop-on-signal.js';
import { startJobWorker } from './jobs/job-worker.js';
import { startPeriodicTask } from './jobs/periodic-task.js';
import type { JobHandlers } from './jobs/process-job.js';

const SESSION_CLEANUP_INTERVAL_MS = 60 * 60_000;
const EXPORT_CLEANUP_INTERVAL_MS = 60 * 60_000;

/** The current job should finish. The container's stop period must be a little longer than this. */
const STOP_TIME_LIMIT_MS = 25_000;

const config = loadConfig();
const logger = createLogger({ level: config.logLevel, instanceName: config.instanceName });
const db = createDatabase(config.database);
const storage = createS3Storage(config.storage);
const redis = createRedis({ url: config.redisUrl, logger });
// Pages that show an application see its values as soon as its PDF has been read.
announceChanges(db, createAnnouncer(redis));

/** What does the work of each queue. */
const handlers: JobHandlers = new Map([
  ['extraction', createExtractionHandler({ db, storage, clock: systemClock })],
  ['export', createExportHandler({ db, storage, clock: systemClock })],
  [
    'email',
    createEmailHandler({ db, mailer: createMailer(config.email), appUrl: config.email.appUrl }),
  ],
  [
    'webhook',
    createWebhookHandler({
      db,
      encryption: createEncryption(config.encryptionKeys),
      clock: systemClock,
      allowedHosts: config.webhookAllowedHosts,
    }),
  ],
]);

const tasks = [
  startJobWorker({
    db,
    handlers,
    logger,
    clock: systemClock,
    // The random part keeps workers apart that were started with the same name.
    workerId: `${config.instanceName}-${randomBytes(4).toString('hex')}`,
  }),
  startPeriodicTask({
    name: 'session cleanup',
    intervalMs: SESSION_CLEANUP_INTERVAL_MS,
    run: () => cleanUpSessions(db, systemClock, logger),
    logger,
  }),
  startPeriodicTask({
    name: 'export cleanup',
    intervalMs: EXPORT_CLEANUP_INTERVAL_MS,
    run: () => cleanUpExports({ db, storage, clock: systemClock, logger }),
    logger,
  }),
];

stopOnSignal({
  logger,
  timeLimitMs: STOP_TIME_LIMIT_MS,
  async stop() {
    await Promise.all(tasks.map((task) => task.stop()));
    redis.disconnect();
    storage.close();
    await db.destroy();
  },
});
logger.info({ queues: [...handlers.keys()] }, 'Worker started');
