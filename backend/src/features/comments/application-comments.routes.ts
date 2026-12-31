import { addCommentSchema } from '@heron/shared';
import { Router } from 'express';
import { currentSession } from '../../middleware/session.js';
import { parseId, parseInput } from '../../middleware/validation.js';
import type { CommentsService } from './comments.service.js';

/** The comments on one application, for everyone who may see it. Part of `/api/applications`. */
export function applicationCommentsRoutes(comments: CommentsService): Router {
  const router = Router();

  router.get('/:id/comments', async (req, res) => {
    const { actor } = currentSession(req);
    res.json(await comments.list(actor, parseId(req.params.id)));
  });

  router.post('/:id/comments', async (req, res) => {
    const applicationId = parseId(req.params.id);
    const input = parseInput(addCommentSchema, req.body);
    const { actor } = currentSession(req);
    res.status(201).json(await comments.add(actor, applicationId, input, req.requestId));
  });

  return router;
}
