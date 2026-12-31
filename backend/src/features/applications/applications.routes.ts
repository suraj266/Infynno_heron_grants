import {
  assignApplicationSchema,
  listApplicationsSchema,
  pickUpApplicationSchema,
  updateApplicationSchema,
  uploadApplicationSchema,
} from '@heron/shared';
import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { sendStoredFile } from '../../middleware/send-stored-file.js';
import { currentSession } from '../../middleware/session.js';
import { parseId, parseInput } from '../../middleware/validation.js';
import type { Services } from '../../services.js';
import { applicationHistoryRoutes } from '../audit/application-history.routes.js';
import { applicationCommentsRoutes } from '../comments/application-comments.routes.js';
import { applicationReviewsRoutes } from '../reviews/application-reviews.routes.js';
import { ACTION_PERMISSIONS } from './application-actions.js';
import { inlineDisposition } from './content-disposition.js';
import { decisionsRoutes } from './decisions.routes.js';
import { receivedPdf, receivePdf } from './receive-pdf.js';

/** `/api/applications`: the applications of an organisation, and what people do with them. */
export function applicationsRoutes(
  {
    applications,
    comments,
    decisions,
    history,
    payments,
    reviews,
  }: Pick<Services, 'applications' | 'comments' | 'decisions' | 'history' | 'payments' | 'reviews'>,
  requireSession: RequestHandler,
): Router {
  const router = Router();
  router.use(requireSession);
  router.use(applicationCommentsRoutes(comments));
  router.use(applicationHistoryRoutes(history));
  router.use(applicationReviewsRoutes(reviews));
  router.use(decisionsRoutes(decisions, payments));

  router.get('/', async (req, res) => {
    const input = parseInput(listApplicationsSchema, req.query);
    const { actor, user } = currentSession(req);
    res.json(await applications.list(actor, input, user.timezone));
  });

  router.get('/filter-options', requirePermission('applications.view_all'), async (req, res) => {
    res.json(await applications.getFilterOptions(currentSession(req).actor));
  });

  // The permission comes before the body, so that nobody else can make us read 10 MB.
  router.post('/', requirePermission('applications.upload'), receivePdf, async (req, res) => {
    const { roundId } = parseInput(uploadApplicationSchema, req.body);
    const upload = { roundId, ...receivedPdf(req) };
    const application = await applications.upload(currentSession(req).actor, upload, req.requestId);
    res.status(201).json(application);
  });

  router.get('/:id', async (req, res) => {
    res.json(await applications.get(currentSession(req).actor, parseId(req.params.id)));
  });

  router.get('/:id/document', async (req, res) => {
    const { actor } = currentSession(req);
    const document = await applications.openDocument(actor, parseId(req.params.id));
    await sendStoredFile(res, document, {
      contentType: 'application/pdf',
      disposition: inlineDisposition(document.filename),
    });
  });

  router.patch('/:id', requirePermission(...ACTION_PERMISSIONS.edit), async (req, res) => {
    const id = parseId(req.params.id);
    const input = parseInput(updateApplicationSchema, req.body);
    res.json(await applications.update(currentSession(req).actor, id, input, req.requestId));
  });

  router.post(
    '/:id/pick-up',
    requirePermission(...ACTION_PERMISSIONS.pick_up),
    async (req, res) => {
      const id = parseId(req.params.id);
      const input = parseInput(pickUpApplicationSchema, req.body);
      res.json(await applications.pickUp(currentSession(req).actor, id, input, req.requestId));
    },
  );

  router.post('/:id/assign', requirePermission(...ACTION_PERMISSIONS.assign), async (req, res) => {
    const id = parseId(req.params.id);
    const input = parseInput(assignApplicationSchema, req.body);
    res.json(await applications.assign(currentSession(req).actor, id, input, req.requestId));
  });

  return router;
}
