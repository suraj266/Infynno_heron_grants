import { listHistorySchema } from '@heron/shared';
import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { currentSession } from '../../middleware/session.js';
import { parseInput } from '../../middleware/validation.js';
import type { HistoryService } from './history.service.js';

/** `/api/audit`: Admins read what everyone in their organisation has changed. */
export function auditRoutes(history: HistoryService, requireSession: RequestHandler): Router {
  const router = Router();
  router.use(requireSession, requirePermission('audit.view'));

  router.get('/', async (req, res) => {
    const input = parseInput(listHistorySchema, req.query);
    res.json(await history.list(currentSession(req).actor, input));
  });

  return router;
}
