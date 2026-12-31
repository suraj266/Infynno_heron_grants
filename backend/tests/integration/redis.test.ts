import { once } from 'node:events';
import { expect, it, vi } from 'vitest';
import { createRedis } from '../../src/infrastructure/redis.js';
import { createMemoryLog } from '../support/memory-log.js';
import { CLOSED_PORT, redisUrl } from './support/settings.js';

it('keeps trying to connect, but logs only once that Redis is away', async () => {
  const log = createMemoryLog();
  const redis = createRedis({ url: `redis://127.0.0.1:${CLOSED_PORT}`, logger: log.logger });
  const onReconnecting = vi.fn();
  redis.on('reconnecting', onReconnecting);
  await expect.poll(() => onReconnecting.mock.calls.length).toBeGreaterThanOrEqual(3);

  // Commands must fail at once instead of waiting for Redis to come back.
  await expect(redis.get('anything')).rejects.toThrow();
  redis.disconnect();

  expect(log.entries()).toMatchObject([
    { level: 'warn', msg: 'Redis is unavailable, continuing without it' },
  ]);
});

it('logs when Redis is there', async () => {
  const log = createMemoryLog();
  const redis = createRedis({ url: redisUrl, logger: log.logger });
  await once(redis, 'ready');
  redis.disconnect();
  expect(log.entries()).toMatchObject([{ level: 'info', msg: 'Redis is available' }]);
});
