import type { Request, RequestHandler } from 'express';
import { notSignedIn } from '../errors.js';
import type { ActiveSession, AuthService } from '../features/auth/auth.service.js';
import type { Actor } from '../features/auth/permissions.js';
import { readSessionToken } from '../features/auth/session-cookie.js';

declare module 'express-serve-static-core' {
  interface Request {
    /** Who is making the request, once that is known. */
    actor?: Actor;
    /** Set by `requireSession`. Read it with `currentSession`. */
    session?: ActiveSession;
  }
}

/** Lets a request through only with a valid session cookie. Anyone else gets 401. */
export function requireSession(auth: Pick<AuthService, 'findSession'>): RequestHandler {
  return async (req, _res, next) => {
    const token = readSessionToken(req);
    const session = token && (await auth.findSession(token));
    if (!session) throw notSignedIn();
    req.session = session;
    req.actor = session.actor;
    next();
  };
}

/** The session of a request that has passed `requireSession`. */
export function currentSession(req: Request): ActiveSession {
  if (!req.session) throw new Error('This route needs requireSession in front of it');
  return req.session;
}
