import { Router } from 'express';
import type { Redis } from 'ioredis';
import type { Database } from '../../infrastructure/database.js';
import { pendingMigrations } from '../../infrastructure/migrations.js';

/** A load balancer soon gives up, so a database that hangs must become "not ready" before that. */
const DATABASE_TIMEOUT_MS = 2_000;

interface HealthDependencies {
  db: Database;
  redis: Redis;
  isShuttingDown: () => boolean;
}

/** What the load balancer asks, to decide which copies get requests. */
export function healthRoutes({ db, redis, isShuttingDown }: HealthDependencies): Router {
  const router = Router();

  /**
   * The process answers, so there is no reason to restart it. This checks nothing else on
   * purpose: restarting every copy wouldn't repair the database.
   */
  router.get('/live', (_req, res) => {
    res.json({ status: 'ok' });
  });

  /** This copy can do useful work. Redis is only reported, because the app works without it. */
  router.get('/ready', async (req, res) => {
    const database = await checkDatabase(db).catch((error: unknown) => {
      req.log.warn({ err: error }, 'The readiness check could not reach the database');
      return 'unavailable' as const;
    });
    const isReady = database === 'ok' && !isShuttingDown();
    res.status(isReady ? 200 : 503).json({
      status: isShuttingDown() ? 'shutting_down' : isReady ? 'ok' : 'not_ready',
      database,
      redis: redis.status === 'ready' ? 'ok' : 'unavailable',
    });
  });

  return router;
}

async function checkDatabase(db: Database): Promise<'ok' | 'migrations_pending'> {
  const pending = await pendingMigrations(db, { signal: AbortSignal.timeout(DATABASE_TIMEOUT_MS) });
  return pending.length === 0 ? 'ok' : 'migrations_pending';
}
