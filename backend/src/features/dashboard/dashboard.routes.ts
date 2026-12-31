import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { currentSession } from '../../middleware/session.js';
import type { DashboardService } from './dashboard.service.js';

/** `/api/dashboard`: the numbers on the first page. Each part has its own permission. */
export function dashboardRoutes(
  dashboard: DashboardService,
  requireSession: RequestHandler,
): Router {
  const router = Router();
  router.use(requireSession);

  router.get('/applications', requirePermission('applications.view_all'), async (req, res) => {
    const { actor, user } = currentSession(req);
    res.json(await dashboard.countApplications(actor, user.organisation.timezone));
  });

  router.get('/reviews', requirePermission('reviews.take'), async (req, res) => {
    res.json(await dashboard.countReviews(currentSession(req).actor));
  });

  return router;
}
