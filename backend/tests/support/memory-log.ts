import { createLogger, type Logger } from '../../src/infrastructure/logger.js';

/** A logger that keeps its entries, so that a test can read them. */
export interface MemoryLog {
  logger: Logger;
  entries(): Record<string, unknown>[];
}

/** Creates a logger that writes to memory. */
export function createMemoryLog(): MemoryLog {
  const lines: string[] = [];
  return {
    logger: createLogger(
      { level: 'trace', instanceName: 'test' },
      { write: (line) => void lines.push(line) },
    ),
    entries: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}
