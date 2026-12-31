import { declareConflictSchema, searchApplicantNamesSchema } from '@heron/shared';
import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { currentSession } from '../../middleware/session.js';
import { parseId, parseInput } from '../../middleware/validation.js';
import type { ConflictsService } from './conflicts.service.js';

/** `/api/conflicts`: whoever gives reviews keeps their own list of conflicts of interest. */
export function conflictsRoutes(
  conflicts: ConflictsService,
  requireSession: RequestHandler,
): Router {
  const router = Router();
  router.use(requireSession, requirePermission('reviews.take'));

  router.get('/', async (req, res) => {
    res.json(await conflicts.list(currentSession(req).actor));
  });

  router.get('/applicants', async (req, res) => {
    const input = parseInput(searchApplicantNamesSchema, req.query);
    res.json(await conflicts.searchApplicants(currentSession(req).actor, input));
  });

  router.post('/', async (req, res) => {
    const input = parseInput(declareConflictSchema, req.body);
    const conflict = await conflicts.declare(currentSession(req).actor, input, req.requestId);
    res.status(201).json(conflict);
  });

  router.delete('/:applicantId', async (req, res) => {
    const applicantId = parseId(req.params.applicantId);
    await conflicts.remove(currentSession(req).actor, applicantId, req.requestId);
    res.status(204).end();
  });

  return router;
}
