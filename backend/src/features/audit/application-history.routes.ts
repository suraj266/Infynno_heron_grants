import { Router } from 'express';
import { currentSession } from '../../middleware/session.js';
import { parseId } from '../../middleware/validation.js';
import type { HistoryService } from './history.service.js';

/** The history of one application, for everyone who may see it. Part of `/api/applications`. */
export function applicationHistoryRoutes(history: HistoryService): Router {
  const router = Router();

  router.get('/:id/history', async (req, res) => {
    const { actor } = currentSession(req);
    res.json(await history.getForApplication(actor, parseId(req.params.id)));
  });

  return router;
}
