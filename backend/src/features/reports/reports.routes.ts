import { rankingSchema, reportPeriodSchema } from '@heron/shared';
import { Router, type Request, type RequestHandler } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { currentSession } from '../../middleware/session.js';
import { parseInput } from '../../middleware/validation.js';
import type { ReportsService } from './reports.service.js';

/** `/api/reports`: numbers for Admins, by the organisation's clock. */
export function reportsRoutes(reports: ReportsService, requireSession: RequestHandler): Router {
  const router = Router();
  router.use(requireSession, requirePermission('reports.view'));

  router.get('/ranking', async (req, res) => {
    const input = parseInput(rankingSchema, req.query);
    const { actor, user } = currentSession(req);
    res.json(await reports.getRanking(actor, input, user.organisation.timezone));
  });

  router.get('/budget', async (req, res) => {
    res.json(await reports.getBudgetUse(...periodRequest(req)));
  });

  router.get('/decision-time', async (req, res) => {
    res.json(await reports.getDecisionTime(...periodRequest(req)));
  });

  router.get('/pending-reviews', async (req, res) => {
    res.json(await reports.getPendingReviews(...periodRequest(req)));
  });

  return router;
}

/** What each report with only a period needs to know. */
function periodRequest(req: Request) {
  const { actor, user } = currentSession(req);
  return [actor, parseInput(reportPeriodSchema, req.query), user.organisation.timezone] as const;
}
