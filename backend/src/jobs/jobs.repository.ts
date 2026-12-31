/**
 * SQL for the background queue (docs/decisions/006-job-queue-in-mysql.md). Jobs belong to no
 * organisation, because workers take them for all. The payload says which one a job is about.
 */
import { sql } from 'kysely';
import type { Database, Transaction } from '../infrastructure/database.js';
import type { JobQueue } from '../infrastructure/database-tables.js';
import { withTransaction } from '../infrastructure/transaction.js';

const MAX_ERROR_LENGTH = 1000;

/** A job to add. */
export interface NewJob {
  queue: JobQueue;
  payload: Record<string, unknown>;
  /** The earliest moment to run it. Left out, it runs as soon as a worker is free. */
  runAt?: Date;
  /** How often it may fail before we give up. Left out, the table's default applies. */
  maxAttempts?: number;
}

/**
 * Adds a background job. It asks for a transaction so that a job is saved together with the
 * change it belongs to: never lost, and never run for a change that was rolled back.
 */
export async function enqueueJob(tx: Transaction, job: NewJob): Promise<void> {
  await tx
    .insertInto('jobs')
    .values({
      queue: job.queue,
      payload: JSON.stringify(job.payload),
      run_at: job.runAt,
      max_attempts: job.maxAttempts,
    })
    .execute();
}

/**
 * Adds a job for work that was given up on before. The old job goes, so that the dead ones that are
 * left are those that still need someone.
 */
export async function enqueueAgain(tx: Transaction, job: NewJob): Promise<void> {
  await tx
    .deleteFrom('jobs')
    .where('queue', '=', job.queue)
    .where('status', '=', 'dead')
    .where('payload', '=', sql<never>`CAST(${JSON.stringify(job.payload)} AS JSON)`)
    .execute();
  await enqueueJob(tx, job);
}

/**
 * Locks a job that was given up on until the transaction ends, and returns what it is about.
 * Undefined if there is none with this id in this queue, or it runs again already.
 */
export async function lockDeadJob(
  tx: Transaction,
  queue: JobQueue,
  jobId: number,
): Promise<Record<string, unknown> | undefined> {
  const row = await tx
    .selectFrom('jobs')
    .select('payload')
    .where('id', '=', jobId)
    .where('queue', '=', queue)
    .where('status', '=', 'dead')
    .forUpdate()
    .executeTakeFirst();
  return row?.payload;
}

/** Lets a job run again as if it were new. */
export async function restartJob(tx: Transaction, jobId: number): Promise<void> {
  await tx
    .updateTable('jobs')
    .set({ status: 'ready', attempts: 0, run_at: sql`CURRENT_TIMESTAMP(3)`, last_error: null })
    .where('id', '=', jobId)
    .execute();
}

const JOB_QUEUES = [
  'extraction',
  'email',
  'webhook',
  'export',
  'maintenance',
] as const satisfies readonly JobQueue[];

/** Waiting, or waiting to be tried again. Being worked on. Given up on. */
export const JOB_STATUSES = ['ready', 'running', 'dead'] as const;

/** How one queue is doing. */
export interface QueueLength {
  queue: JobQueue;
  counts: Record<(typeof JOB_STATUSES)[number], number>;
  /** How long the oldest job that is due has been waiting for a worker. */
  waitSeconds: number;
}

/** How long every queue is, also those that are empty. The index has everything this reads. */
export async function countJobs(db: Database, signal?: AbortSignal): Promise<QueueLength[]> {
  const rows = await db
    .selectFrom('jobs')
    .select(['queue', 'status'])
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .select(
      sql<number>`TIMESTAMPDIFF(MICROSECOND, MIN(run_at), CURRENT_TIMESTAMP(3)) / 1e6`.as('age'),
    )
    .groupBy(['queue', 'status'])
    .execute({ signal });
  return JOB_QUEUES.map((queue) => {
    const rowOf = (status: string) =>
      rows.find((row) => row.queue === queue && row.status === status);
    const ready = rowOf('ready');
    return {
      queue,
      counts: {
        ready: ready?.count ?? 0,
        running: rowOf('running')?.count ?? 0,
        dead: rowOf('dead')?.count ?? 0,
      },
      // Below zero while the next job is only due later.
      waitSeconds: Math.max(0, Number(ready?.age ?? 0)),
    };
  });
}

/** A job that one worker holds until its lease ends. */
export interface ClaimedJob {
  id: number;
  queue: JobQueue;
  payload: Record<string, unknown>;
  /** 1 the first time. Together with the worker, it proves whose lease this is. */
  attempt: number;
  maxAttempts: number;
  workerId: string;
}

interface Claim {
  queue: JobQueue;
  workerId: string;
  now: Date;
  leaseMs: number;
}

/** Takes the next job that is due, or returns undefined if there is none. */
export async function claimJob(db: Database, claim: Claim): Promise<ClaimedJob | undefined> {
  const { queue, workerId, now, leaseMs } = claim;
  return withTransaction(db, async (tx) => {
    // A running job whose lease has ended was left behind by a worker that crashed.
    const row =
      (await lockNextJob(tx, queue, 'running', now)) ??
      (await lockNextJob(tx, queue, 'ready', now));
    if (!row) return undefined;

    const attempt = row.attempts + 1;
    await tx
      .updateTable('jobs')
      .set({
        status: 'running',
        attempts: attempt,
        run_at: new Date(now.getTime() + leaseMs),
        locked_by: workerId,
      })
      .where('id', '=', row.id)
      .execute();
    return {
      id: row.id,
      queue,
      payload: row.payload,
      attempt,
      maxAttempts: row.max_attempts,
      workerId,
    };
  });
}

/**
 * SKIP LOCKED makes workers pass over a job that another one is claiming, instead of waiting for
 * it. The two statuses are separate queries, so that each reads one row in index order. A single
 * query for both would have to sort, and would lock every job that is due.
 *
 * The hint is needed for the same reason. With more than a few jobs due, MySQL may find it cheaper
 * to read the whole table and sort, and other workers would then find nothing to claim.
 */
function lockNextJob(tx: Transaction, queue: JobQueue, status: 'ready' | 'running', now: Date) {
  return tx
    .selectFrom('jobs')
    .modifyFront(sql`/*+ INDEX(jobs ix_jobs_claim) */`)
    .select(['id', 'payload', 'attempts', 'max_attempts'])
    .where('queue', '=', queue)
    .where('status', '=', status)
    .where('run_at', '<=', now)
    .orderBy('run_at')
    .orderBy('id')
    .limit(1)
    .forUpdate()
    .skipLocked()
    .executeTakeFirst();
}

/**
 * The next three functions end a claim. Each changes nothing and returns false if the lease ended
 * and another worker has taken the job over, because then the result is no longer ours to write.
 */

/** Removes a job that is done. */
export async function completeJob(db: Database, job: ClaimedJob): Promise<boolean> {
  const result = await db
    .deleteFrom('jobs')
    .where('id', '=', job.id)
    .where('locked_by', '=', job.workerId)
    .where('attempts', '=', job.attempt)
    .executeTakeFirst();
  return result.numDeletedRows > 0n;
}

/** Lets a failed job run again later. */
export function retryJob(
  db: Database,
  job: ClaimedJob,
  runAt: Date,
  error: string,
): Promise<boolean> {
  return releaseJob(db, job, { status: 'ready', run_at: runAt, last_error: error });
}

/** Gives up on a job, and keeps it for inspection. */
export function buryJob(db: Database, job: ClaimedJob, error: string): Promise<boolean> {
  return releaseJob(db, job, { status: 'dead', last_error: error });
}

async function releaseJob(
  db: Database,
  job: ClaimedJob,
  change: { status: 'ready' | 'dead'; run_at?: Date; last_error: string },
): Promise<boolean> {
  const result = await db
    .updateTable('jobs')
    .set({
      ...change,
      last_error: change.last_error.slice(0, MAX_ERROR_LENGTH),
      locked_by: null,
    })
    .where('id', '=', job.id)
    .where('locked_by', '=', job.workerId)
    .where('attempts', '=', job.attempt)
    .executeTakeFirst();
  return result.numUpdatedRows > 0n;
}
