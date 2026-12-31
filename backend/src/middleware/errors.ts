import type { ErrorBody } from '@heron/shared';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError, invalidFields, type ErrorKind } from '../errors.js';

const STATUS_OF_KIND: Readonly<Record<ErrorKind, number>> = {
  malformed: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  too_large: 413,
  unsupported: 415,
  invalid: 422,
  too_many_requests: 429,
};

/** Answers every request that no route has answered. */
export const notFound: RequestHandler = () => {
  throw new AppError('not_found', 'not_found', 'There is nothing at this address');
};

/**
 * Turns every error into the one format in docs/05-api-design.md. An error we didn't expect is
 * logged, and the client learns only the request id with which we can find it.
 */
export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, _next) => {
  const expected = toAppError(error);
  if (!expected) req.log.error({ err: error }, 'Unexpected error');

  if (res.headersSent) {
    // Part of an answer has already gone out. Cutting it off shows the client it is incomplete.
    res.destroy();
    return;
  }

  if (expected?.retryAfterSeconds !== undefined) {
    res.set('Retry-After', String(expected.retryAfterSeconds));
  }
  const body: ErrorBody = {
    error: {
      code: expected?.code ?? 'internal_error',
      message: expected?.message ?? 'Something went wrong on our side. Please try again.',
      details: expected?.details,
      request_id: req.requestId,
    },
  };
  res.status(expected ? STATUS_OF_KIND[expected.kind] : 500).json(body);
};

/** The error as one we expect, or undefined if it is a surprise. */
function toAppError(error: unknown): AppError | undefined {
  if (error instanceof AppError) return error;
  if (error instanceof ZodError) return fromZodError(error);
  return fromExpress(error);
}

/** Gives each invalid field its first message. A message about the whole input comes on top. */
function fromZodError({ issues }: ZodError): AppError {
  const fields: Record<string, string> = {};
  let general: string | undefined;
  for (const issue of issues) {
    // A strict schema reports all the names it doesn't know together, on what they are in.
    const paths =
      issue.code === 'unrecognized_keys'
        ? issue.keys.map((key) => [...issue.path, key])
        : [issue.path];
    for (const path of paths) {
      if (path.length > 0) fields[path.join('.')] ??= issue.message;
      else general ??= issue.message;
    }
  }
  return invalidFields(fields, general);
}

/** Express and its body parser report a bad request as an error with a 4xx status. */
function fromExpress(error: unknown): AppError | undefined {
  if (!(error instanceof Error) || !('status' in error)) return undefined;
  switch (error.status) {
    case 400:
      return new AppError('malformed', 'malformed_request', 'The request could not be read');
    case 413:
      return new AppError('too_large', 'too_large', 'The request is too large');
    case 415:
      return new AppError('unsupported', 'unsupported_format', 'This format is not supported');
    default:
      return undefined;
  }
}
