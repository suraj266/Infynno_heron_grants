import { listFailuresSchema } from '@heron/shared';
import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { currentSession } from '../../middleware/session.js';
import { parseId, parseInput } from '../../middleware/validation.js';
import type { FailuresService } from './failures.service.js';

const kindSchema = listFailuresSchema.pick({ kind: true });

/** `/api/failures`: Admins see what failed in the background, and run it again. */
export function failuresRoutes(failures: FailuresService, requireSession: RequestHandler): Router {
  const router = Router();
  router.use(requireSession, requirePermission('failures.manage'));

  router.get('/', async (req, res) => {
    const input = parseInput(listFailuresSchema, req.query);
    res.json(await failures.list(currentSession(req).actor, input));
  });

  router.get('/counts', async (req, res) => {
    res.json(await failures.count(currentSession(req).actor));
  });

  router.post('/:kind/:id/retry', async (req, res) => {
    const { kind } = parseInput(kindSchema, req.params);
    const id = parseId(req.params.id);
    await failures.retry(currentSession(req).actor, { kind, id }, req.requestId);
    res.status(204).end();
  });

  return router;
}
