import type { ErrorBody } from '@heron/shared';

/** Used when a request got no answer at all, so there is no HTTP status. */
export const NO_RESPONSE = 0;

interface ApiErrorOptions {
  status: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
  retryAfterSeconds?: number;
}

/** A request the API refused, or that never reached it. The message can be shown to a person. */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  /** The HTTP status, or `NO_RESPONSE`. */
  readonly status: number;
  /** Stable and meant for code, such as `stale_version`. */
  readonly code: string;
  readonly details: Record<string, unknown>;
  /** How long to wait before trying again, when the API said so. */
  readonly retryAfterSeconds: number | undefined;

  constructor({ status, code, message, details = {}, retryAfterSeconds }: ApiErrorOptions) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
  }

  /** The message for each invalid field, by its path in the body, such as `password.next`. */
  get fieldErrors(): Record<string, string> {
    const { fields } = this.details;
    if (!isRecord(fields)) return {};
    return Object.fromEntries(
      Object.entries(fields).filter((entry): entry is [string, string] => {
        return typeof entry[1] === 'string';
      }),
    );
  }
}

/** Whether the API refused a request because nobody is signed in. */
export function isUnauthorised(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

/** Whether the API refused a change because someone else had changed the record first. */
export function isStaleVersion(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'stale_version';
}

/** A sentence for the person using the app, for any error a request can end in. */
export function describeError(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something went wrong. Try again.';
  if (error.status === 429 && error.retryAfterSeconds !== undefined) {
    return `Too many attempts. Try again in ${describeWait(error.retryAfterSeconds)}.`;
  }
  return error.message;
}

/** Turns an unsuccessful response into an `ApiError`, whatever its body holds. */
export async function errorFromResponse(response: Response): Promise<ApiError> {
  const status = response.status;
  const retryAfterSeconds = readRetryAfter(response.headers.get('Retry-After'));
  const body: unknown = await response.json().catch(() => undefined);

  if (isErrorBody(body)) {
    const { code, message, details } = body.error;
    return new ApiError({ status, code, message, details, retryAfterSeconds });
  }
  // The load balancer answers with a page of its own when no API copy is running.
  return new ApiError({
    status,
    code: 'unexpected_response',
    message: "Heron Grants isn't responding properly. Try again in a moment.",
    retryAfterSeconds,
  });
}

/** Rounded up, so that nobody is told to try again too early. */
function describeWait(seconds: number): string {
  if (seconds < 60) return seconds === 1 ? '1 second' : `${seconds} seconds`;
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

function readRetryAfter(header: string | null): number | undefined {
  return header !== null && /^\d+$/.test(header) ? Number(header) : undefined;
}

function isErrorBody(value: unknown): value is ErrorBody {
  if (!isRecord(value) || !isRecord(value.error)) return false;
  const { code, message, details } = value.error;
  return (
    typeof code === 'string' &&
    typeof message === 'string' &&
    (details === undefined || isRecord(details))
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
