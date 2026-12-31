import { setTimeout as wait } from 'node:timers/promises';
import type { Database, Transaction } from './database.js';

const MAX_ATTEMPTS = 3;
const LONGEST_DELAY_MS = 50;

type Task = () => void;

interface OpenTransaction {
  db: Database;
  /** What waits for the commit. */
  tasks: Task[];
}

const openTransactions = new WeakMap<Transaction, OpenTransaction>();

/**
 * Runs `work` in a transaction and returns its result. If it throws, everything is rolled back.
 *
 * When MySQL ends the transaction to resolve a deadlock, `work` runs again from the start, up to
 * three times in all. So it must do nothing that a rollback can't undo: use `afterCommit` for that.
 */
export async function withTransaction<Result>(
  db: Database,
  work: (tx: Transaction) => Promise<Result>,
): Promise<Result> {
  for (let attempt = 1; ; attempt += 1) {
    // A new list for each attempt: a failed attempt's tasks are forgotten with its changes.
    const tasks: Task[] = [];
    let result: Result;
    try {
      result = await db.transaction().execute((tx) => {
        openTransactions.set(tx, { db, tasks });
        return work(tx);
      });
    } catch (error) {
      if (attempt === MAX_ATTEMPTS || !isDeadlock(error)) throw error;
      // Random, so that the two transactions don't meet again in the same way.
      await wait(Math.random() * LONGEST_DELAY_MS);
      continue;
    }
    for (const task of tasks) task();
    return result;
  }
}

/**
 * Runs `task` once the transaction has been committed, and never if it is rolled back. For
 * telling others about a change, such as open pages through Redis.
 *
 * The change is already saved by then, so nothing waits for the task, and it must handle its
 * own errors: a failure there must not look like a failed request.
 */
export function afterCommit(tx: Transaction, task: Task): void {
  openTransaction(tx).tasks.push(task);
}

/** The database that a transaction was started on. */
export function databaseOf(tx: Transaction): Database {
  return openTransaction(tx).db;
}

function openTransaction(tx: Transaction): OpenTransaction {
  const open = openTransactions.get(tx);
  if (!open) throw new Error('This needs a transaction started by withTransaction');
  return open;
}

function isDeadlock(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ER_LOCK_DEADLOCK';
}
