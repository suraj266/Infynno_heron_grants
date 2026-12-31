import type { Logger } from '../infrastructure/logger.js';
import type { BackgroundTask } from './job-worker.js';
import { pause } from './pause.js';

interface PeriodicTask {
  /** Says in the logs which task failed. */
  name: string;
  intervalMs: number;
  run: () => Promise<void>;
  logger: Logger;
}

/**
 * Runs something now and then again after each interval. A failure is logged, and the next run
 * tries again. Every worker does this, so running twice at the same moment must do no harm.
 */
export function startPeriodicTask({ name, intervalMs, run, logger }: PeriodicTask): BackgroundTask {
  const stopping = new AbortController();

  async function repeat(): Promise<void> {
    while (!stopping.signal.aborted) {
      await run().catch((error: unknown) => {
        logger.error({ err: error, task: name }, 'A periodic task failed');
      });
      await pause(intervalMs, stopping.signal);
    }
  }

  const finished = repeat();
  return {
    async stop() {
      stopping.abort();
      await finished;
    },
  };
}
