import type { JobQueue } from '../infrastructure/database-tables.js';
import { pause } from './pause.js';
import { claimNextJob, processJob, type JobWorkerDependencies } from './process-job.js';

/** How long an idle queue waits before it looks for work again. */
const POLL_INTERVAL_MS = 1_000;

/** Work that goes on in the background until it is stopped. */
export interface BackgroundTask {
  /** Starts nothing new, and resolves once the current piece of work is finished. */
  stop(): Promise<void>;
}

/**
 * Works through every queue that has a handler, side by side. In each, one loop looks for jobs and
 * starts as many at a time as the handler allows.
 */
export function startJobWorker(dependencies: JobWorkerDependencies): BackgroundTask {
  const { handlers, logger } = dependencies;
  const stopping = new AbortController();

  /** Runs `work`, and logs an error instead of throwing it. */
  async function attempt<Result>(
    queue: JobQueue,
    work: () => Promise<Result>,
  ): Promise<Result | undefined> {
    try {
      return await work();
    } catch (error) {
      // Most likely MySQL is away. The job's lease will end, and then it runs again.
      logger.error({ err: error, queue }, 'Could not process jobs');
      return undefined;
    }
  }

  async function workThrough(queue: JobQueue, concurrency: number): Promise<void> {
    const running = new Set<Promise<void>>();
    while (!stopping.signal.aborted) {
      if (running.size >= concurrency) {
        await Promise.race(running);
        continue;
      }
      const job = await attempt(queue, () => claimNextJob(dependencies, queue));
      if (!job) {
        await pause(POLL_INTERVAL_MS, stopping.signal);
        continue;
      }
      const work = attempt(queue, () => processJob(dependencies, job)).finally(() => {
        running.delete(work);
      });
      running.add(work);
    }
    await Promise.all(running);
  }

  const finished = Promise.all(
    [...handlers].map(([queue, { concurrency = 1 }]) => workThrough(queue, concurrency)),
  );
  return {
    async stop() {
      stopping.abort();
      await finished;
    },
  };
}
