/**
 * What went wrong, without mentioning HTTP, so that services can use it.
 * The error handler decides which status each kind becomes.
 */
export type ErrorKind =
  | 'malformed'
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'too_large'
  | 'unsupported'
  | 'invalid'
  | 'too_many_requests';

interface AppErrorOptions {
  /** Extra facts for the client. Never anything internal. */
  details?: Record<string, unknown>;
  /** For `too_many_requests`: how long the client should wait. */
  retryAfterSeconds?: number;
}

/** Every failure we expect. The message is shown to people, so it must be clear and safe. */
export class AppError extends Error {
  override readonly name = 'AppError';
  readonly details: Record<string, unknown> | undefined;
  readonly retryAfterSeconds: number | undefined;

  constructor(
    readonly kind: ErrorKind,
    /** Stable and meant for code, such as `invalid_credentials`. */
    readonly code: string,
    message: string,
    options: AppErrorOptions = {},
  ) {
    super(message);
    this.details = options.details;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

/** The request needs a signed-in user and has none. */
export function notSignedIn(): AppError {
  return new AppError('unauthenticated', 'not_signed_in', 'Sign in to continue');
}

/** The record doesn't exist, or belongs to another organisation. Nobody is told which. */
export function recordNotFound(what: string): AppError {
  return new AppError('not_found', 'not_found', `This ${what} doesn't exist`);
}

/** Someone changed the record after the client loaded it, so saving would undo their change. */
export function staleVersion(): AppError {
  return new AppError(
    'conflict',
    'stale_version',
    'Someone else has changed this since you opened it. Reload to see their changes.',
  );
}

/** One or more values are wrong. `fields` has a message for each, such as `password.current`. */
export function invalidFields(
  fields: Record<string, string>,
  message = 'Some values are not valid',
): AppError {
  return new AppError('invalid', 'validation_failed', message, { details: { fields } });
}
