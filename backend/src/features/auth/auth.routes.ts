import { signInSchema } from '@heron/shared';
import { Router, type RequestHandler } from 'express';
import { currentSession } from '../../middleware/session.js';
import { parseInput } from '../../middleware/validation.js';
import type { AuthService } from './auth.service.js';
import { readSessionToken, type SessionCookie } from './session-cookie.js';

interface AuthRoutesDependencies {
  auth: AuthService;
  cookie: SessionCookie;
  requireSession: RequestHandler;
}

/** `/api/session`: sign in, see who is signed in, and sign out. */
export function authRoutes({ auth, cookie, requireSession }: AuthRoutesDependencies): Router {
  const router = Router();

  router.post('/', async (req, res) => {
    const input = parseInput(signInSchema, req.body);
    const { token, user } = await auth.signIn(input, req.ip ?? 'unknown');
    cookie.set(res, token);
    res.json(user);
  });

  router.get('/', requireSession, (req, res) => {
    res.json(currentSession(req).user);
  });

  // It doesn't need a session: signing out twice, or after the session expired, is not an error.
  router.delete('/', async (req, res) => {
    const token = readSessionToken(req);
    if (token) await auth.signOut(token);
    cookie.clear(res);
    res.status(204).end();
  });

  return router;
}
