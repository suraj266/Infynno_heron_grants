import { createWebhookSchema, pagingSchema, updateWebhookSchema } from '@heron/shared';
import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { currentSession } from '../../middleware/session.js';
import { parseId, parseInput } from '../../middleware/validation.js';
import type { WebhooksService } from './webhooks.service.js';

/** `/api/webhooks`: Admins choose which addresses hear about applications. */
export function webhooksRoutes(webhooks: WebhooksService, requireSession: RequestHandler): Router {
  const router = Router();
  router.use(requireSession, requirePermission('webhooks.manage'));

  router.get('/', async (req, res) => {
    res.json(await webhooks.list(currentSession(req).actor));
  });

  router.post('/', async (req, res) => {
    const input = parseInput(createWebhookSchema, req.body);
    const webhook = await webhooks.create(currentSession(req).actor, input, req.requestId);
    res.status(201).json(webhook);
  });

  router.patch('/:id', async (req, res) => {
    const webhookId = parseId(req.params.id);
    const input = parseInput(updateWebhookSchema, req.body);
    res.json(await webhooks.update(currentSession(req).actor, webhookId, input, req.requestId));
  });

  router.delete('/:id', async (req, res) => {
    const webhookId = parseId(req.params.id);
    await webhooks.remove(currentSession(req).actor, webhookId, req.requestId);
    res.status(204).end();
  });

  router.get('/:id/deliveries', async (req, res) => {
    const webhookId = parseId(req.params.id);
    const paging = parseInput(pagingSchema, req.query);
    res.json(await webhooks.listDeliveries(currentSession(req).actor, webhookId, paging));
  });

  router.post('/:id/deliveries/:deliveryId/resend', async (req, res) => {
    const webhookId = parseId(req.params.id);
    const deliveryId = parseId(req.params.deliveryId);
    const { actor } = currentSession(req);
    res.json(await webhooks.resend(actor, { webhookId, deliveryId }, req.requestId));
  });

  return router;
}
