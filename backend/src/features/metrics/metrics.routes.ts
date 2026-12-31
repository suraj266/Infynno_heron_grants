import { Router } from 'express';
import type { Database } from '../../infrastructure/database.js';
import { writeGauge } from '../../infrastructure/prometheus.js';
import { writeQueueMetrics } from './queue-metrics.js';
import type { RequestMetrics } from './request-metrics.js';

/** Prometheus gives up after 10 seconds, and by then we should have said what is wrong. */
const DATABASE_TIMEOUT_MS = 2_000;

const CONTENT_TYPE = 'text/plain; version=0.0.4; charset=utf-8';

interface MetricsDependencies {
  db: Database;
  requests: Pick<RequestMetrics, 'write'>;
}

/**
 * `/metrics`: numbers for monitoring. They are about all organisations together and name none.
 * There is no sign-in, because nginx only hands on `/api` and `/health`: whoever asks is already
 * inside our own network.
 */
export function metricsRoutes({ db, requests }: MetricsDependencies): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    // Without the database there are still the requests to report, and that it is away.
    const signal = AbortSignal.timeout(DATABASE_TIMEOUT_MS);
    const queues = await writeQueueMetrics(db, signal).catch((error: unknown) => {
      req.log.warn({ err: error }, 'The metrics of the queues could not be read');
      return undefined;
    });
    const database = writeGauge(
      { name: 'heron_database_up', help: 'Whether this copy of the API can use the database.' },
      [{ value: queues === undefined ? 0 : 1 }],
    );
    res.set('Content-Type', CONTENT_TYPE).send(requests.write() + database + (queues ?? ''));
  });

  return router;
}
