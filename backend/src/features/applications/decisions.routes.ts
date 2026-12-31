import {
  acceptLateSchema,
  awardApplicationSchema,
  declineApplicationSchema,
  recordPaymentSchema,
  sendToReviewSchema,
} from '@heron/shared';
import { Router } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { currentSession } from '../../middleware/session.js';
import { parseId, parseInput } from '../../middleware/validation.js';
import { ACTION_PERMISSIONS } from './application-actions.js';
import type { DecisionsService } from './decisions.service.js';
import type { PaymentsService } from './payments.service.js';

/**
 * The part of `/api/applications` in which people decide about an application and pay the grant.
 * The session comes before.
 */
export function decisionsRoutes(decisions: DecisionsService, payments: PaymentsService): Router {
  const router = Router();

  router.post(
    '/:id/accept-late',
    requirePermission(...ACTION_PERMISSIONS.accept_late),
    async (req, res) => {
      const id = parseId(req.params.id);
      const input = parseInput(acceptLateSchema, req.body);
      res.json(await decisions.acceptLate(currentSession(req).actor, id, input, req.requestId));
    },
  );

  router.post(
    '/:id/send-to-review',
    requirePermission(...ACTION_PERMISSIONS.send_to_review),
    async (req, res) => {
      const id = parseId(req.params.id);
      const input = parseInput(sendToReviewSchema, req.body);
      res.json(await decisions.sendToReview(currentSession(req).actor, id, input, req.requestId));
    },
  );

  router.post(
    '/:id/decline',
    requirePermission(...ACTION_PERMISSIONS.decline),
    async (req, res) => {
      const id = parseId(req.params.id);
      const input = parseInput(declineApplicationSchema, req.body);
      res.json(await decisions.decline(currentSession(req).actor, id, input, req.requestId));
    },
  );

  router.post('/:id/award', requirePermission(...ACTION_PERMISSIONS.award), async (req, res) => {
    const id = parseId(req.params.id);
    const input = parseInput(awardApplicationSchema, req.body);
    res.json(await decisions.award(currentSession(req).actor, id, input, req.requestId));
  });

  // Not a GET, because every look at an account is written to the history.
  router.post(
    '/:id/bank-account/view',
    requirePermission('bank_accounts.view'),
    async (req, res) => {
      const id = parseId(req.params.id);
      res.json(await payments.viewBankAccount(currentSession(req).actor, id, req.requestId));
    },
  );

  router.post(
    '/:id/payment',
    requirePermission(...ACTION_PERMISSIONS.record_payment),
    async (req, res) => {
      const id = parseId(req.params.id);
      const input = parseInput(recordPaymentSchema, req.body);
      res.json(await payments.record(currentSession(req).actor, id, input, req.requestId));
    },
  );

  return router;
}
