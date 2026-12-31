import {
  createRuleSchema,
  orderRulesSchema,
  previewRuleSchema,
  updateRuleSchema,
} from '@heron/shared';
import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { currentSession } from '../../middleware/session.js';
import { parseId, parseInput } from '../../middleware/validation.js';
import type { RulesService } from './rules.service.js';

/** `/api/rules`: Admins decide which reviews each application needs. */
export function rulesRoutes(rules: RulesService, requireSession: RequestHandler): Router {
  const router = Router();
  router.use(requireSession, requirePermission('rules.manage'));

  router.get('/', async (req, res) => {
    res.json(await rules.list(currentSession(req).actor));
  });

  router.post('/', async (req, res) => {
    const input = parseInput(createRuleSchema, req.body);
    const rule = await rules.create(currentSession(req).actor, input, req.requestId);
    res.status(201).json(rule);
  });

  // Changes nothing. It is a POST because the conditions are too much for an address.
  router.post('/preview', async (req, res) => {
    const input = parseInput(previewRuleSchema, req.body);
    res.json(await rules.preview(currentSession(req).actor, input));
  });

  router.put('/order', async (req, res) => {
    const input = parseInput(orderRulesSchema, req.body);
    res.json(await rules.reorder(currentSession(req).actor, input, req.requestId));
  });

  router.patch('/:id', async (req, res) => {
    const ruleId = parseId(req.params.id);
    const input = parseInput(updateRuleSchema, req.body);
    res.json(await rules.update(currentSession(req).actor, ruleId, input, req.requestId));
  });

  router.delete('/:id', async (req, res) => {
    const ruleId = parseId(req.params.id);
    await rules.remove(currentSession(req).actor, ruleId, req.requestId);
    res.status(204).end();
  });

  return router;
}
