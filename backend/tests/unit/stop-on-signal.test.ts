import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { stopOnSignal } from '../../src/infrastructure/stop-on-signal.js';
import { createMemoryLog } from '../support/memory-log.js';

const TIME_LIMIT_MS = 8_000;

const exit = vi.spyOn(process, 'exit');

beforeEach(() => {
  vi.useFakeTimers();
  // Does nothing, because the real one would end the test run.
  exit.mockReset().mockImplementation(vi.fn<typeof process.exit>());
});

afterEach(() => {
  vi.useRealTimers();
});

function listen(stop: () => Promise<void>) {
  const log = createMemoryLog();
  stopOnSignal({ logger: log.logger, stop, timeLimitMs: TIME_LIMIT_MS });
  return log;
}

it.each(['SIGTERM', 'SIGINT'] as const)('stops once on %s and exits with 0', async (signal) => {
  const stop = vi.fn(() => Promise.resolve());
  listen(stop);

  process.emit(signal, signal);
  process.emit(signal, signal);

  await vi.waitFor(() => {
    expect(exit).toHaveBeenCalledWith(0);
  });
  expect(stop).toHaveBeenCalledTimes(1);
});

it('exits with 1 when stopping fails', async () => {
  const log = listen(() => Promise.reject(new Error('Still busy')));
  process.emit('SIGTERM', 'SIGTERM');
  await vi.waitFor(() => {
    expect(exit).toHaveBeenCalledWith(1);
  });
  expect(log.entries().at(-1)).toMatchObject({ level: 'error', err: { message: 'Still busy' } });
});

it('exits with 1 when open work takes too long', () => {
  listen(() => new Promise(() => undefined));
  process.emit('SIGTERM', 'SIGTERM');
  vi.advanceTimersByTime(TIME_LIMIT_MS - 1);
  expect(exit).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(exit).toHaveBeenCalledWith(1);
});
