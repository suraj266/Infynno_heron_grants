import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startPeriodicTask } from '../../src/jobs/periodic-task.js';
import { createMemoryLog } from '../support/memory-log.js';

const INTERVAL_MS = 60_000;

beforeEach(() => {
  // The pause between two runs uses node:timers/promises, which is faked only if we ask for it.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], fakeNodeBuiltins: true });
});

afterEach(() => {
  vi.useRealTimers();
});

it('runs at once and then after each interval, also when a run fails', async () => {
  const run = vi
    .fn(() => Promise.resolve())
    .mockRejectedValueOnce(new Error('MySQL is away'))
    .mockRejectedValueOnce(new Error('MySQL is still away'));
  const log = createMemoryLog();
  const task = startPeriodicTask({
    name: 'test',
    intervalMs: INTERVAL_MS,
    run,
    logger: log.logger,
  });
  expect(run).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(INTERVAL_MS - 1);
  expect(run).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(run).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(INTERVAL_MS);
  expect(run).toHaveBeenCalledTimes(3);
  await task.stop();

  expect(log.entries()).toMatchObject([
    { level: 'error', task: 'test', err: { message: 'MySQL is away' } },
    { level: 'error', task: 'test', err: { message: 'MySQL is still away' } },
  ]);
});

it('waits for the current run when it is stopped, and then does not run again', async () => {
  const canEnd = Promise.withResolvers<undefined>();
  const run = vi.fn(async () => {
    await canEnd.promise;
  });
  const task = startPeriodicTask({
    name: 'test',
    intervalMs: INTERVAL_MS,
    run,
    logger: createMemoryLog().logger,
  });

  const stopped = vi.fn();
  const stopping = task.stop().then(stopped);
  await Promise.resolve();
  expect(stopped).not.toHaveBeenCalled();

  canEnd.resolve(undefined);
  await stopping;
  expect(run).toHaveBeenCalledTimes(1);
});
