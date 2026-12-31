import { pino, stdTimeFunctions, type DestinationStream, type Logger } from 'pino';

export type { Logger } from 'pino';

const SENSITIVE_NAMES = [
  'password',
  'passwordHash',
  'password_hash',
  'cookie',
  'set-cookie',
  'authorization',
  'iban',
  'token',
  'secret',
];

/** How many objects deep a sensitive value is still found. Our log entries are nearly flat. */
const REDACTED_DEPTH = 4;

/** pino needs a path for each level: `["iban"]`, `*["iban"]`, `*.*["iban"]` and so on. */
function redactedPaths(): string[] {
  return Array.from({ length: REDACTED_DEPTH }, (_, depth) =>
    SENSITIVE_NAMES.map((name) => `${Array(depth).fill('*').join('.')}["${name}"]`),
  ).flat();
}

/** An error that MySQL itself answered with, as the driver reports it. */
interface MysqlError extends Error {
  code: string;
  errno: number;
  sqlState: string;
  sqlMessage: string;
}

function isMysqlError(error: Error): error is MysqlError {
  return 'sqlMessage' in error;
}

/**
 * Only these parts of an error are logged. MySQL can quote a value in its message, and the driver
 * adds the whole statement with all its values. Those could be anyone's personal data.
 */
function describeError(error: unknown): unknown {
  if (!(error instanceof Error)) return error;
  const message = isMysqlError(error) ? messageWithoutValues(error) : error.message;
  return {
    type: error.name,
    message,
    ...('code' in error && { code: error.code }),
    ...(isMysqlError(error) && { errno: error.errno, sqlState: error.sqlState }),
    // The stack starts with the original message.
    stack: error.stack?.replace(error.message, () => message),
    ...(error.cause !== undefined && { cause: describeError(error.cause) }),
  };
}

function messageWithoutValues({ code, sqlMessage }: MysqlError): string {
  // The key comes last. A value before it can contain anything, even text that looks like a key.
  const key = code === 'ER_DUP_ENTRY' ? / for key '([^']+)'$/.exec(sqlMessage)?.[1] : undefined;
  return key === undefined ? 'MySQL refused the statement' : `Duplicate entry for key '${key}'`;
}

interface LoggerOptions {
  level: string;
  /** Which copy is writing, such as `api-1`. */
  instanceName: string;
}

/** Writes one line of JSON per entry, to standard output unless a destination is given. */
export function createLogger(options: LoggerOptions, destination?: DestinationStream): Logger {
  return pino(
    {
      level: options.level,
      base: { instance: options.instanceName },
      timestamp: stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      serializers: { err: describeError },
      redact: redactedPaths(),
    },
    destination,
  );
}
