import { moveReviewSchema, submitReviewSchema } from '@heron/shared';
import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { currentSession } from '../../middleware/session.js';
import { parseId, parseInput } from '../../middleware/validation.js';
import type { ReviewsService } from './reviews.service.js';

/** `/api/reviews`: what happens to one review after someone has taken it. */
export function reviewsRoutes(reviews: ReviewsService, requireSession: RequestHandler): Router {
  const router = Router();
  router.use(requireSession);

  router.put('/:id', requirePermission('reviews.take'), async (req, res) => {
    const reviewId = parseId(req.params.id);
    const scores = parseInput(submitReviewSchema, req.body);
    res.json(await reviews.submit(currentSession(req).actor, reviewId, scores, req.requestId));
  });

  router.post('/:id/move', requirePermission('reviews.move'), async (req, res) => {
    const reviewId = parseId(req.params.id);
    const input = parseInput(moveReviewSchema, req.body);
    res.json(await reviews.move(currentSession(req).actor, reviewId, input, req.requestId));
  });

  return router;
}
