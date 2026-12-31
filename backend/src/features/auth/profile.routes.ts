import { updateProfileSchema } from '@heron/shared';
import { Router, type RequestHandler } from 'express';
import { currentSession } from '../../middleware/session.js';
import { parseInput } from '../../middleware/validation.js';
import type { ProfileService } from './profile.service.js';

/** `/api/me`: users change their own timezone and password. */
export function profileRoutes(profile: ProfileService, requireSession: RequestHandler): Router {
  const router = Router();

  router.patch('/', requireSession, async (req, res) => {
    const input = parseInput(updateProfileSchema, req.body);
    res.json(await profile.update(currentSession(req), input, req.requestId));
  });

  return router;
}
