import { updateSettingsSchema } from '@heron/shared';
import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { currentSession } from '../../middleware/session.js';
import { parseInput } from '../../middleware/validation.js';
import type { SettingsService } from './settings.service.js';

/** `/api/settings`: Admins see and change their organisation's settings. */
export function settingsRoutes(settings: SettingsService, requireSession: RequestHandler): Router {
  const router = Router();
  router.use(requireSession, requirePermission('settings.manage'));

  router.get('/', async (req, res) => {
    res.json(await settings.get(currentSession(req).actor));
  });

  router.patch('/', async (req, res) => {
    const input = parseInput(updateSettingsSchema, req.body);
    res.json(await settings.update(currentSession(req).actor, input, req.requestId));
  });

  return router;
}
