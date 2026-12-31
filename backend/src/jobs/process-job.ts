import type { Clock } from '../infrastructure/clock.js';
import type { Database } from '../infrastructure/database.js';
import type { JobQueue } from '../infrastructure/database-tables.js';
import type { Logger } from '../infrastructure/logger.js';
import { buryJob, claimJob, completeJob, retryJob, type ClaimedJob } from './jobs.repository.js';

/** Far longer than any job should take. An attempt that takes longer counts as failed. */
const TIME_LIMIT_MS = 4 * 60_000;

/**
 * After this long, the job's worker is assumed to have crashed. The minute on top of the time limit
 * leaves a worker that is still alive enough time to save the result.
 */
const LEASE_MS = TIME_LIMIT_MS + 60_000;

/**
 * How often a handler is told that its job was given up, if telling it fails. Each time waits for
 * the lease to end, so this covers a database that is away for about 20 minutes.
 */
const MAX_GIVEN_UP_REPORTS = 5;

const FIRST_RETRY_MS = 5_000;
const RETRY_GROWTH = 5;

/** Does the work of one kind of job. */
export interface JobHandler {
  /**
   * How many jobs of its queue each worker does at the same time. Left out, it is one after
   * another. For jobs that mostly wait for others, such as a webhook's receiver.
   */
  concurrency?: number;
  /**
   * Does the work, and throws if it failed. A job can run twice, if its worker crashes after the
   * work but before saving that, so running it again must do no harm.
   *
   * The signal is aborted when the time limit has passed. The attempt has then failed, whatever the
   * handler still does, and the queue goes on with its next job. So a handler must pass the signal
   * to everything slow that it waits for. Work that goes on anyway could overlap with the next
   * attempt.
   */
  run(job: ClaimedJob, signal: AbortSignal): Promise<void>;
  /**
   * Called when there will be no further attempt, so that whatever waits for this job can be told.
   * Like the work itself it can run twice, and it runs again later if it fails. It should be quick,
   * because nothing limits its time.
   */
  onGivenUp?(job: ClaimedJob, error: Error): Promise<void>;
}

/** The handler of each queue. A worker leaves queues without a handler alone. */
export type JobHandlers = ReadonlyMap<JobQueue, JobHandler>;

/** What a worker needs to process jobs. */
export interface JobWorkerDependencies {
  db: Database;
  handlers: JobHandlers;
  logger: Logger;
  clock: Clock;
  /** Different for every worker process, so that each knows which claims are its own. */
  workerId: string;
}

/** Runs the next job that is due in a queue. Returns false if there was none. */
export async function processNextJob(
  dependencies: JobWorkerDependencies,
  queue: JobQueue,
): Promise<boolean> {
  const job = await claimNextJob(dependencies, queue);
  if (!job) return false;
  await processJob(dependencies, job);
  return true;
}

/** Takes the next job that is due in a queue, for `processJob`. Undefined if there is none. */
export async function claimNextJob(
  { db, handlers, clock, workerId }: JobWorkerDependencies,
  queue: JobQueue,
): Promise<ClaimedJob | undefined> {
  if (!handlers.has(queue)) return undefined;
  return claimJob(db, { queue, workerId, now: clock(), leaseMs: LEASE_MS });
}

/** Runs a job that this worker has claimed, and saves how it ended. */
export async function processJob(
  { db, handlers, logger, clock }: JobWorkerDependencies,
  job: ClaimedJob,
): Promise<void> {
  const { queue } = job;
  const handler = handlers.get(queue);
  if (!handler) throw new Error(`Nothing handles jobs of the queue ${queue}`);

  const log = logger.child({ jobId: job.id, queue, attempt: job.attempt });
  const failure = await runHandler(handler, job);
  let isOurs: boolean;
  if (!failure) {
    isOurs = await completeJob(db, job);
    if (isOurs) log.info('Job done');
  } else if (job.attempt < job.maxAttempts) {
    const runAt = new Date(clock().getTime() + retryDelayMs(job.attempt));
    // A failure is logged before it is saved. If saving fails too, the reason is known only here.
    log.warn({ err: failure, runAt }, 'Job failed and will be tried again');
    isOurs = await retryJob(db, job, runAt, failure.message);
  } else {
    log.error({ err: failure }, 'Job failed for the last time');
    // Before the job is buried: if this worker crashes in between, another one finds the job again.
    const isReported = await reportGivenUp(handler, job, failure, log);
    // The job stays claimed, so that a worker takes it over when the lease ends and reports again.
    // Otherwise whatever waits for this job would wait for ever.
    if (!isReported && job.attempt < job.maxAttempts + MAX_GIVEN_UP_REPORTS - 1) return;
    isOurs = await buryJob(db, job, failure.message);
  }
  if (!isOurs) log.warn('The job outlasted its lease, and another worker has taken it over');
}

/** Returns what went wrong, or undefined if the job is done. */
async function runHandler(handler: JobHandler, job: ClaimedJob): Promise<Error | undefined> {
  // The last attempt has begun, but its end was never saved. The job may be what crashes workers.
  if (job.attempt > job.maxAttempts) return new Error('The end of its last attempt was not saved');
  try {
    await runWithinTimeLimit(handler, job);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

/** Tells the handler that there will be no further attempt. Returns false if that failed. */
async function reportGivenUp(
  handler: JobHandler,
  job: ClaimedJob,
  failure: Error,
  log: Logger,
): Promise<boolean> {
  try {
    await handler.onGivenUp?.(job, failure);
    return true;
  } catch (error) {
    log.error({ err: error }, 'The handler could not finish a job that was given up');
    return false;
  }
}

/** Throws when the time is up, even if the handler ignores the signal and never ends. */
async function runWithinTimeLimit(handler: JobHandler, job: ClaimedJob): Promise<void> {
  const controller = new AbortController();
  const timeIsUp = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    const error = new Error(`The job was not done after ${TIME_LIMIT_MS / 1_000} seconds`);
    // Before the signal, so that we save this reason and not how the handler reacts to the signal.
    timeIsUp.reject(error);
    controller.abort(error);
  }, TIME_LIMIT_MS);
  try {
    await Promise.race([handler.run(job, controller.signal), timeIsUp.promise]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * How long to wait after the given attempt has failed: 5 seconds, then 25, about 2 minutes, and so
 * on. With the default of eight attempts, the last one comes after about a day.
 */
export function retryDelayMs(attempt: number): number {
  return FIRST_RETRY_MS * RETRY_GROWTH ** (attempt - 1);
}
