import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Database, Transaction } from '../../src/infrastructure/database.js';
import { afterCommit, withTransaction } from '../../src/infrastructure/transaction.js';
import { createTestOrganisation } from './support/factories.js';
import { openDatabase } from './support/resources.js';

let db: Database;

beforeAll(() => {
  db = openDatabase();
});

async function rename(tx: Transaction, organisationId: number, name: string): Promise<void> {
  await tx.updateTable('organisations').set({ name }).where('id', '=', organisationId).execute();
}

async function nameOf(organisationId: number): Promise<string> {
  const row = await db
    .selectFrom('organisations')
    .select('name')
    .where('id', '=', organisationId)
    .executeTakeFirstOrThrow();
  return row.name;
}

/** The error MySQL gives to the transaction it ends to resolve a deadlock. */
function deadlockError(): Error {
  return Object.assign(new Error('Deadlock found'), { code: 'ER_LOCK_DEADLOCK' });
}

it('saves everything and returns the result', async () => {
  const id = await createTestOrganisation(db);
  const result = await withTransaction(db, async (tx) => {
    await rename(tx, id, 'Renamed');
    return 'done';
  });
  expect(result).toBe('done');
  expect(await nameOf(id)).toBe('Renamed');
});

it('saves nothing when the work fails, and does not try again', async () => {
  const id = await createTestOrganisation(db);
  const name = await nameOf(id);
  const work = vi.fn(async (tx: Transaction) => {
    await rename(tx, id, 'Renamed');
    throw new Error('Something else went wrong');
  });
  await expect(withTransaction(db, work)).rejects.toThrow('Something else went wrong');
  expect(work).toHaveBeenCalledTimes(1);
  expect(await nameOf(id)).toBe(name);
});

describe('a deadlock', () => {
  it('is retried, so that both transactions succeed and run their tasks once', async () => {
    const [left, right] = [await createTestOrganisation(db), await createTestOrganisation(db)];
    const attempts = { first: 0, second: 0 };
    const tasks: string[] = [];
    const bothHoldOneLock = createMeetingPoint(2);

    const lockInOrder = (name: 'first' | 'second', ids: [number, number]) =>
      withTransaction(db, async (tx) => {
        attempts[name] += 1;
        afterCommit(tx, () => tasks.push(name));
        await rename(tx, ids[0], name);
        // Each now waits for the row that the other one holds.
        if (attempts[name] === 1) await bothHoldOneLock();
        await rename(tx, ids[1], name);
      });
    await Promise.all([lockInOrder('first', [left, right]), lockInOrder('second', [right, left])]);

    expect(attempts.first + attempts.second).toBe(3);
    expect(tasks.sort()).toEqual(['first', 'second']);
    expect(await nameOf(left)).toBe(await nameOf(right));
  });

  it('is reported after three attempts, without running any task', async () => {
    const task = vi.fn();
    const work = vi.fn((tx: Transaction) => {
      afterCommit(tx, task);
      return Promise.reject(deadlockError());
    });
    await expect(withTransaction(db, work)).rejects.toThrow('Deadlock found');
    expect(work).toHaveBeenCalledTimes(3);
    expect(task).not.toHaveBeenCalled();
  });
});

describe('afterCommit', () => {
  it('runs its tasks in order, once the change can be seen by others', async () => {
    const id = await createTestOrganisation(db);
    const seen: Promise<string>[] = [];
    const order: number[] = [];
    await withTransaction(db, async (tx) => {
      afterCommit(tx, () => {
        order.push(1);
        seen.push(nameOf(id));
      });
      afterCommit(tx, () => order.push(2));
      await rename(tx, id, 'Renamed');
      expect(order).toEqual([]);
    });
    expect(order).toEqual([1, 2]);
    expect(await Promise.all(seen)).toEqual(['Renamed']);
  });

  it('forgets its tasks when the transaction is rolled back', async () => {
    const task = vi.fn();
    const failing = withTransaction(db, (tx) => {
      afterCommit(tx, task);
      return Promise.reject(new Error('No'));
    });
    await expect(failing).rejects.toThrow('No');
    expect(task).not.toHaveBeenCalled();
  });

  it('refuses a transaction that it does not know', async () => {
    const failing = db.transaction().execute((tx) => {
      afterCommit(tx, () => undefined);
      return Promise.resolve();
    });
    await expect(failing).rejects.toThrow('withTransaction');
  });
});

/** Returns a function that waits until it has been called the given number of times. */
function createMeetingPoint(size: number): () => Promise<void> {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  let arrived = 0;
  return async () => {
    arrived += 1;
    if (arrived === size) resolve(undefined);
    await promise;
  };
}
