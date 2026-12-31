import { Redis } from 'ioredis';
import type { Logger } from './logger.js';

const CONNECT_TIMEOUT_MS = 2_000;
const COMMAND_TIMEOUT_MS = 500;

interface RedisOptions {
  url: string;
  logger: Logger;
  /** Put in front of every key. Tests use their own, so they never touch real data. */
  keyPrefix?: string;
}

/**
 * Connects to Redis in the background and keeps trying. The app works without Redis, so while it
 * is away every command fails quickly, and each caller must be ready for that.
 */
export function createRedis({ url, logger, keyPrefix = 'heron:' }: RedisOptions): Redis {
  const redis = new Redis(url, {
    keyPrefix,
    connectTimeout: CONNECT_TIMEOUT_MS,
    commandTimeout: COMMAND_TIMEOUT_MS,
    // By default commands wait until Redis is back, which would hold up requests.
    enableOfflineQueue: false,
    maxRetriesPerRequest: 0,
  });

  // Every attempt to reconnect reports an error. Only the change is worth a log line.
  let isAvailable: boolean | undefined;
  redis.on('ready', () => {
    isAvailable = true;
    logger.info('Redis is available');
  });
  redis.on('error', (error) => {
    if (isAvailable === false) return;
    isAvailable = false;
    logger.warn({ err: error }, 'Redis is unavailable, continuing without it');
  });
  return redis;
}
