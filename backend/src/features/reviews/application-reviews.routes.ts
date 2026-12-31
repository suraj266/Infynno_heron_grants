import { addReviewerSchema, pagingSchema } from '@heron/shared';
import { Router } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { currentSession } from '../../middleware/session.js';
import { parseId, parseInput } from '../../middleware/validation.js';
import type { ReviewsService } from './reviews.service.js';

/** The part of `/api/applications` about who reviews an application. The session comes before. */
export function applicationReviewsRoutes(reviews: ReviewsService): Router {
  const router = Router();

  router.get('/to-review', requirePermission('reviews.take'), async (req, res) => {
    const input = parseInput(pagingSchema, req.query);
    res.json(await reviews.listToReview(currentSession(req).actor, input));
  });

  router.post('/:id/reviews', requirePermission('reviews.take'), async (req, res) => {
    const applicationId = parseId(req.params.id);
    const { actor } = currentSession(req);
    res.status(201).json(await reviews.take(actor, applicationId, req.requestId));
  });

  router.get('/:id/reviewers', requirePermission('reviews.move'), async (req, res) => {
    const applicationId = parseId(req.params.id);
    res.json(await reviews.listReviewerChoices(currentSession(req).actor, applicationId));
  });

  router.post('/:id/reviewers', requirePermission('reviews.move'), async (req, res) => {
    const applicationId = parseId(req.params.id);
    const input = parseInput(addReviewerSchema, req.body);
    const { actor } = currentSession(req);
    res.json(await reviews.addReviewer(actor, applicationId, input, req.requestId));
  });

  return router;
}
