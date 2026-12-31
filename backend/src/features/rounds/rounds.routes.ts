import { createRoundSchema, updateRoundSchema } from '@heron/shared';
import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { currentSession } from '../../middleware/session.js';
import { parseId, parseInput } from '../../middleware/validation.js';
import type { RoundsService } from './rounds.service.js';

/** `/api/rounds`: whoever works with applications sees the rounds, and Admins manage them. */
export function roundsRoutes(rounds: RoundsService, requireSession: RequestHandler): Router {
  const router = Router();
  router.use(requireSession);

  router.get('/', requirePermission('applications.view_all'), async (req, res) => {
    res.json(await rounds.list(currentSession(req).actor));
  });

  router.post('/', requirePermission('rounds.manage'), async (req, res) => {
    const input = parseInput(createRoundSchema, req.body);
    const round = await rounds.create(currentSession(req).actor, input, req.requestId);
    res.status(201).json(round);
  });

  router.patch('/:id', requirePermission('rounds.manage'), async (req, res) => {
    const roundId = parseId(req.params.id);
    const input = parseInput(updateRoundSchema, req.body);
    const { actor } = currentSession(req);
    res.json(await rounds.update(actor, roundId, input, req.requestId));
  });

  return router;
}
