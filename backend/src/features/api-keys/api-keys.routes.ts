import { createApiKeySchema } from '@heron/shared';
import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { currentSession } from '../../middleware/session.js';
import { parseId, parseInput } from '../../middleware/validation.js';
import type { ApiKeysService } from './api-keys.service.js';

/** `/api/api-keys`: Admins see, make and revoke the keys of partner systems. */
export function apiKeysRoutes(apiKeys: ApiKeysService, requireSession: RequestHandler): Router {
  const router = Router();
  router.use(requireSession, requirePermission('api_keys.manage'));

  router.get('/', async (req, res) => {
    res.json(await apiKeys.list(currentSession(req).actor));
  });

  router.post('/', async (req, res) => {
    const input = parseInput(createApiKeySchema, req.body);
    const key = await apiKeys.create(currentSession(req).actor, input, req.requestId);
    res.status(201).json(key);
  });

  router.delete('/:id', async (req, res) => {
    await apiKeys.revoke(currentSession(req).actor, parseId(req.params.id), req.requestId);
    res.status(204).end();
  });

  return router;
}
