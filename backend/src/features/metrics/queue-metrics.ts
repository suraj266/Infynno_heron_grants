import type { Database } from '../../infrastructure/database.js';
import { writeGauge } from '../../infrastructure/prometheus.js';
import { countJobs, JOB_STATUSES } from '../../jobs/jobs.repository.js';

/**
 * How the background work is going. Every copy of the API reads this from the same table, so all of
 * them say the same. The workers need no address of their own for it.
 */
export async function writeQueueMetrics(db: Database, signal: AbortSignal): Promise<string> {
  const queues = await countJobs(db, signal);
  return [
    writeGauge(
      {
        name: 'heron_jobs',
        help: 'Background jobs by queue: ready to run or to be tried again, running, or dead, which means given up on.',
      },
      queues.flatMap(({ queue, counts }) =>
        JOB_STATUSES.map((status) => ({ labels: { queue, status }, value: counts[status] })),
      ),
    ),
    writeGauge(
      {
        name: 'heron_job_wait_seconds',
        help: 'How long the oldest job that is due has been waiting for a worker.',
      },
      queues.map(({ queue, waitSeconds }) => ({ labels: { queue }, value: waitSeconds })),
    ),
  ].join('');
}
