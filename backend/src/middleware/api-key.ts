import type { Request, RequestHandler, Response } from 'express';
import { AppError } from '../errors.js';
import type { ApiKeysService, RequestAllowance } from '../features/api-keys/api-keys.service.js';
import type { ApiKeyActor } from '../features/auth/permissions.js';

/**
 * Lets a request through only with a working API key, and only as often as the key allows. It comes
 * before anything reads the body, so that a refused request costs next to nothing.
 */
export function requireApiKey(
  apiKeys: Pick<ApiKeysService, 'authenticate' | 'countRequest'>,
): RequestHandler {
  return async (req, res, next) => {
    const actor = await apiKeys.authenticate(readKey(req), req.ip ?? '');
    req.actor = actor;
    const allowance = await apiKeys.countRequest(actor);
    // Set before anything can go wrong, so that errors have them too.
    describeAllowance(res, allowance);
    if (!allowance.isAllowed) throw tooManyRequests(allowance);
    next();
  };
}

/** The partner behind a request that has passed `requireApiKey`. */
export function currentPartner(req: Request): ApiKeyActor {
  if (req.actor?.type !== 'api_key') {
    throw new Error('This route needs requireApiKey in front of it');
  }
  return req.actor;
}

function readKey(req: Request): string {
  const key = /^Bearer +(\S+) *$/i.exec(req.get('Authorization') ?? '')?.[1];
  if (key === undefined) {
    throw new AppError(
      'unauthenticated',
      'missing_api_key',
      'Send your API key in the header "Authorization: Bearer hg_..."',
    );
  }
  return key;
}

function describeAllowance(res: Response, { limit, remaining, resetsInMs }: RequestAllowance) {
  res.set({
    'RateLimit-Limit': String(limit),
    'RateLimit-Remaining': String(remaining),
    'RateLimit-Reset': String(inSeconds(resetsInMs)),
  });
}

function tooManyRequests({ limit, resetsInMs }: RequestAllowance): AppError {
  const seconds = inSeconds(resetsInMs);
  return new AppError(
    'too_many_requests',
    'rate_limit_exceeded',
    `This key may make ${limit} requests a minute. Try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`,
    { retryAfterSeconds: seconds },
  );
}

/** Rounded up: whoever waits this long finds a new window. */
function inSeconds(ms: number): number {
  return Math.ceil(ms / 1000);
}
