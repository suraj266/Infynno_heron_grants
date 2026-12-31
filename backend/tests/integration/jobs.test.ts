import { sql } from 'kysely';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import type { JobQueue } from '../../src/infrastructure/database-tables.js';
import { withTransaction } from '../../src/infrastructure/transaction.js';
import { startJobWorker } from '../../src/jobs/job-worker.js';
import { claimJob, enqueueJob } from '../../src/jobs/jobs.repository.js';
import {
  processNextJob,
  retryDelayMs,
  type JobHandler,
  type JobWorkerDependencies,
} from '../../src/jobs/process-job.js';
import { createFakeClock, type FakeClock } from '../support/fake-clock.js';
import { createMemoryLog } from '../support/memory-log.js';
import { openDatabase, openOwnDatabase } from './support/resources.js';
import { testDatabaseConfig } from './support/settings.js';

const TIME_LIMIT_MS = 4 * 60_000;
const LEASE_MS = 5 * 60_000;

/** Jobs have no organisation to keep tests apart, so this file has a database of its own. */
let db: Database;

beforeAll(async () => {
  db = await openOwnDatabase('jobs');
});

/** What one worker process needs. Several of these behave like several containers. */
function createWorker(
  queue: JobQueue,
  run: JobHandler['run'],
  time: FakeClock = createFakeClock(soon()),
  workerId = 'worker-1',
): JobWorkerDependencies {
  const { logger } = createMemoryLog();
  return { db, handlers: new Map([[queue, { run }]]), logger, clock: time.clock, workerId };
}

/** A moment after the database's default for run_at, so that new jobs are already due. */
function soon(): Date {
  return new Date(Date.now() + 60_000);
}

function addJob(queue: JobQueue, payload: Record<string, unknown> = {}, maxAttempts?: number) {
  return withTransaction(db, (tx) => enqueueJob(tx, { queue, payload, maxAttempts }));
}

function jobsIn(queue: JobQueue) {
  return db.selectFrom('jobs').selectAll().where('queue', '=', queue).orderBy('id').execute();
}

/** Empties a queue that an earlier test used, by doing its jobs. */
async function finishAll(worker: JobWorkerDependencies, queue: JobQueue): Promise<number> {
  let done = 0;
  while (await processNextJob(worker, queue)) done += 1;
  return done;
}

describe('adding a job', () => {
  it('happens together with the change it belongs to, or not at all', async () => {
    const failing = withTransaction(db, async (tx) => {
      await enqueueJob(tx, { queue: 'maintenance', payload: {} });
      throw new Error('The change failed');
    });
    await expect(failing).rejects.toThrow('The change failed');
    expect(await jobsIn('maintenance')).toEqual([]);
  });

  it('can delay it', async () => {
    const time = createFakeClock(soon());
    const handler = vi.fn(() => Promise.resolve());
    const worker = createWorker('maintenance', handler, time);
    const runAt = new Date(time.clock().getTime() + 1_000);
    await withTransaction(db, (tx) => enqueueJob(tx, { queue: 'maintenance', payload: {}, runAt }));

    expect(await processNextJob(worker, 'maintenance')).toBe(false);
    time.advance(1_000);
    expect(await processNextJob(worker, 'maintenance')).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe('processing jobs', () => {
  it('hands over the payload and removes the job when it is done', async () => {
    const handler = vi.fn<JobHandler['run']>(() => Promise.resolve());
    await addJob('email', { userId: 42 });
    expect(await processNextJob(createWorker('email', handler), 'email')).toBe(true);
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ queue: 'email', payload: { userId: 42 }, attempt: 1 }),
      expect.any(AbortSignal),
    );
    expect(await jobsIn('email')).toEqual([]);
  });

  it('gives each job to only one of several workers', async () => {
    const handled: unknown[] = [];
    const handler: JobHandler['run'] = (job) => {
      handled.push(job.payload.number);
      return Promise.resolve();
    };
    const numbers = Array.from({ length: 40 }, (_, index) => index);
    await Promise.all(numbers.map((number) => addJob('email', { number })));

    const workers = [1, 2, 3, 4, 5].map((id) =>
      createWorker('email', handler, undefined, `worker-${id}`),
    );
    await Promise.all(workers.map((worker) => finishAll(worker, 'email')));

    expect(handled).toHaveLength(numbers.length);
    expect(new Set(handled)).toEqual(new Set(numbers));
    expect(await jobsIn('email')).toEqual([]);
  });

  it('locks only the job it claims, however many are due', async () => {
    await Promise.all(Array.from({ length: 20 }, () => addJob('extraction')));
    // MySQL plans a query with its statistics, which don't yet know about jobs added just now.
    await sql`ANALYZE TABLE jobs`.execute(db);
    const claim = { queue: 'extraction', workerId: 'worker-1', now: soon(), leaseMs: 0 } as const;
    const hasLocked = Promise.withResolvers<undefined>();
    const canCommit = Promise.withResolvers<undefined>();
    const pausingDb = db.withPlugin({
      transformQuery: ({ node }) => node,
      async transformResult({ result }) {
        if (result.rows.length > 0) {
          hasLocked.resolve(undefined);
          await canCommit.promise;
        }
        return result;
      },
    });

    const first = claimJob(pausingDb, claim);
    await hasLocked.promise;
    const second = await claimJob(db, claim);
    canCommit.resolve(undefined);

    const firstId = (await first)?.id;
    expect(second).toBeDefined();
    expect(second?.id).not.toBe(firstId);
    await finishAll(
      createWorker('extraction', () => Promise.resolve()),
      'extraction',
    );
  });

  it('leaves the queues alone for which it has no handler', async () => {
    await addJob('export');
    const worker = createWorker('email', () => Promise.resolve());
    expect(await processNextJob(worker, 'export')).toBe(false);
    expect(await jobsIn('export')).toMatchObject([{ status: 'ready', attempts: 0 }]);
  });
});

describe('several jobs at the same time', () => {
  it('run up to the number that their handler allows', async () => {
    const { logger } = createMemoryLog();
    const canFinish = Promise.withResolvers<undefined>();
    let running = 0;
    let most = 0;
    const handler: JobHandler = {
      concurrency: 3,
      async run() {
        running += 1;
        most = Math.max(most, running);
        await canFinish.promise;
        running -= 1;
      },
    };
    for (let count = 0; count < 5; count += 1) await addJob('maintenance');

    const worker = startJobWorker({
      ...createWorker('maintenance', () => Promise.resolve()),
      handlers: new Map([['maintenance', handler]]),
      logger,
    });
    await vi.waitFor(() => {
      expect(running).toBe(3);
    });
    expect(await jobsIn('maintenance')).toMatchObject([
      { status: 'running' },
      { status: 'running' },
      { status: 'running' },
      { status: 'ready' },
      { status: 'ready' },
    ]);
    canFinish.resolve(undefined);
    await vi.waitFor(async () => {
      expect(await jobsIn('maintenance')).toEqual([]);
    });
    await worker.stop();

    expect(most).toBe(3);
  });
});

describe('a job that fails', () => {
  it('runs again after a growing delay, and is kept as dead after the last attempt', async () => {
    const time = createFakeClock(soon());
    const handler = vi.fn(() => Promise.reject(new Error('The mail server is away')));
    const worker = createWorker('webhook', handler, time);
    await addJob('webhook', {}, 3);

    for (const attempt of [1, 2]) {
      expect(await processNextJob(worker, 'webhook')).toBe(true);
      expect(await jobsIn('webhook')).toMatchObject([
        {
          status: 'ready',
          attempts: attempt,
          locked_by: null,
          last_error: 'The mail server is away',
          run_at: new Date(time.clock().getTime() + retryDelayMs(attempt)),
        },
      ]);
      time.advance(retryDelayMs(attempt) - 1);
      expect(await processNextJob(worker, 'webhook')).toBe(false);
      time.advance(1);
    }
    expect(await processNextJob(worker, 'webhook')).toBe(true);

    expect(await jobsIn('webhook')).toMatchObject([
      { status: 'dead', attempts: 3, last_error: 'The mail server is away' },
    ]);
    time.advance(365 * 24 * 3_600_000);
    expect(await processNextJob(worker, 'webhook')).toBe(false);
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it.each([
    { maxAttempts: 2, msg: 'Job failed and will be tried again' },
    { maxAttempts: 1, msg: 'Job failed for the last time' },
  ])('logs the reason even if it cannot be saved: $msg', async ({ maxAttempts, msg }) => {
    const ownDb = openDatabase(testDatabaseConfig('jobs'));
    const log = createMemoryLog();
    const worker = createWorker('webhook', async () => {
      await ownDb.destroy();
      throw new Error('The mail server is away');
    });
    await addJob('webhook', {}, maxAttempts);

    const result = processNextJob({ ...worker, db: ownDb, logger: log.logger }, 'webhook');

    await expect(result).rejects.toThrow('driver has already been destroyed');
    expect(log.entries()).toMatchObject([{ msg, err: { message: 'The mail server is away' } }]);
  });
});

describe('a job that is given up', () => {
  /** A worker whose handler also wants to know about the end of its jobs. */
  function createReportingWorker(handler: JobHandler, time?: FakeClock) {
    const log = createMemoryLog();
    const worker = createWorker('export', (job, signal) => handler.run(job, signal), time);
    return {
      log,
      worker: { ...worker, logger: log.logger, handlers: new Map([['export', handler]] as const) },
    };
  }

  beforeEach(async () => {
    await db.deleteFrom('jobs').where('queue', '=', 'export').execute();
  });

  it('is reported to its handler once, after the last attempt', async () => {
    const time = createFakeClock(soon());
    const failure = new Error('The storage is away');
    const onGivenUp = vi.fn(() => Promise.resolve());
    const { worker } = createReportingWorker(
      { run: () => Promise.reject(failure), onGivenUp },
      time,
    );
    await addJob('export', { exportId: 7 }, 2);

    await processNextJob(worker, 'export');
    expect(onGivenUp).not.toHaveBeenCalled();
    time.advance(retryDelayMs(1));
    await processNextJob(worker, 'export');

    expect(onGivenUp).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ payload: { exportId: 7 }, attempt: 2 }),
      failure,
    );
    expect(await jobsIn('export')).toMatchObject([{ status: 'dead' }]);
  });

  it('is reported too when every attempt was used up by workers that crashed', async () => {
    const run = vi.fn(() => Promise.resolve());
    const onGivenUp = vi.fn(() => Promise.resolve());
    const { worker } = createReportingWorker({ run, onGivenUp });
    await db
      .insertInto('jobs')
      .values({ queue: 'export', payload: '{}', status: 'running', attempts: 8, locked_by: 'gone' })
      .execute();

    await processNextJob(worker, 'export');

    expect(run).not.toHaveBeenCalled();
    expect(onGivenUp).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ queue: 'export' }),
      new Error('The end of its last attempt was not saved'),
    );
  });

  it('is reported again when the lease ends, if its handler could not be told', async () => {
    const time = createFakeClock(soon());
    const run = vi.fn(() => Promise.reject(new Error('The storage is away')));
    const onGivenUp = vi
      .fn(() => Promise.resolve())
      .mockRejectedValueOnce(new Error('The database is away'));
    const { worker, log } = createReportingWorker({ run, onGivenUp }, time);
    await addJob('export', {}, 1);

    expect(await processNextJob(worker, 'export')).toBe(true);

    expect(await jobsIn('export')).toMatchObject([{ status: 'running' }]);
    expect(log.entries()).toMatchObject([
      { msg: 'Job failed for the last time', err: { message: 'The storage is away' } },
      {
        msg: 'The handler could not finish a job that was given up',
        err: { message: 'The database is away' },
      },
    ]);
    time.advance(LEASE_MS - 1);
    expect(await processNextJob(worker, 'export')).toBe(false);
    time.advance(1);
    expect(await processNextJob(worker, 'export')).toBe(true);
    expect(onGivenUp).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenCalledTimes(1);
    expect(await jobsIn('export')).toMatchObject([{ status: 'dead' }]);
  });

  it('is buried in the end, even if its handler can never be told', async () => {
    const time = createFakeClock(soon());
    const onGivenUp = vi.fn(() => Promise.reject(new Error('A mistake in our code')));
    const { worker } = createReportingWorker(
      { run: () => Promise.reject(new Error()), onGivenUp },
      time,
    );
    await addJob('export', {}, 1);

    while (await processNextJob(worker, 'export')) time.advance(LEASE_MS);

    expect(onGivenUp).toHaveBeenCalledTimes(5);
    expect(await jobsIn('export')).toMatchObject([{ status: 'dead' }]);
  });
});

describe('a job that takes too long', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['ignores the signal', () => new Promise<void>(() => undefined)],
    [
      'stops at the signal',
      (signal: AbortSignal) =>
        new Promise<void>((_, reject) => {
          signal.addEventListener('abort', () => {
            reject(new Error('Stopped halfway'));
          });
        }),
    ],
  ])('has failed and runs again later, if its handler %s', async (_name, work) => {
    const time = createFakeClock(soon());
    const started = Promise.withResolvers<AbortSignal>();
    const handler = vi
      .fn<JobHandler['run']>(() => Promise.resolve())
      .mockImplementationOnce((_job, signal) => {
        started.resolve(signal);
        return work(signal);
      });
    const worker = createWorker('extraction', handler, time);
    await addJob('extraction');

    const result = processNextJob(worker, 'extraction');
    const signal = await started.promise;
    await vi.advanceTimersByTimeAsync(TIME_LIMIT_MS - 1);
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal.aborted).toBe(true);
    expect(await result).toBe(true);
    expect(await jobsIn('extraction')).toMatchObject([
      { status: 'ready', attempts: 1, last_error: 'The job was not done after 240 seconds' },
    ]);

    time.advance(retryDelayMs(1));
    expect(await processNextJob(worker, 'extraction')).toBe(true);
    expect(await jobsIn('extraction')).toEqual([]);
  });
});

describe('a job whose worker does not finish', () => {
  it.each([
    ['succeeds', () => Promise.resolve()],
    ['fails', () => Promise.reject(new Error('Too late'))],
  ])('is taken over, and is not touched when the first worker still %s', async (_name, end) => {
    const time = createFakeClock(soon());
    const started = Promise.withResolvers<undefined>();
    const canEnd = Promise.withResolvers<undefined>();
    const slowLog = createMemoryLog();
    const slow = createWorker(
      'extraction',
      async () => {
        started.resolve(undefined);
        await canEnd.promise;
        await end();
      },
      time,
      'slow',
    );
    await addJob('extraction');
    const slowResult = processNextJob({ ...slow, logger: slowLog.logger }, 'extraction');
    await started.promise;

    // While the lease lasts, nobody else gets the job.
    const secondStarted = Promise.withResolvers<undefined>();
    const secondCanEnd = Promise.withResolvers<undefined>();
    const second = createWorker(
      'extraction',
      async () => {
        secondStarted.resolve(undefined);
        await secondCanEnd.promise;
      },
      time,
      'second',
    );
    time.advance(LEASE_MS - 1);
    expect(await processNextJob(second, 'extraction')).toBe(false);
    time.advance(1);
    const secondResult = processNextJob(second, 'extraction');
    await secondStarted.promise;

    canEnd.resolve(undefined);
    await slowResult;
    expect(await jobsIn('extraction')).toMatchObject([
      { status: 'running', locked_by: 'second', attempts: 2, last_error: null },
    ]);
    const messages = slowLog.entries().map(({ msg }) => msg);
    expect(messages).toContain('The job outlasted its lease, and another worker has taken it over');
    expect(messages).not.toContain('Job done');

    secondCanEnd.resolve(undefined);
    await secondResult;
    expect(await jobsIn('extraction')).toEqual([]);
  });

  it('is given up when that was the last attempt', async () => {
    const handler = vi.fn(() => Promise.resolve());
    await db
      .insertInto('jobs')
      .values({
        queue: 'maintenance',
        payload: '{}',
        status: 'running',
        attempts: 8,
        locked_by: 'crashed',
      })
      .execute();
    expect(await processNextJob(createWorker('maintenance', handler), 'maintenance')).toBe(true);
    expect(handler).not.toHaveBeenCalled();
    expect(await jobsIn('maintenance')).toMatchObject([
      { status: 'dead', last_error: 'The end of its last attempt was not saved' },
    ]);
  });
});

describe('the worker loop', () => {
  it('finishes the current job when it is stopped, and starts no other', async () => {
    const started = Promise.withResolvers<undefined>();
    const canEnd = Promise.withResolvers<undefined>();
    const handler = vi.fn(async () => {
      started.resolve(undefined);
      await canEnd.promise;
    });
    await addJob('email');
    await addJob('email');
    const worker = startJobWorker(createWorker('email', handler));
    await started.promise;

    const stopped = worker.stop();
    canEnd.resolve(undefined);
    await stopped;

    expect(handler).toHaveBeenCalledTimes(1);
    expect(await jobsIn('email')).toMatchObject([{ status: 'ready', attempts: 0 }]);
  });

  it('runs without any handler', async () => {
    const worker = startJobWorker({
      ...createWorker('email', () => Promise.resolve()),
      handlers: new Map(),
    });
    await worker.stop();
  });
});
