import { createExportSchema } from '@heron/shared';
import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { sendStoredFile } from '../../middleware/send-stored-file.js';
import { currentSession } from '../../middleware/session.js';
import { parseId, parseInput } from '../../middleware/validation.js';
import { attachmentDisposition } from '../applications/content-disposition.js';
import type { ExportsService } from './exports.service.js';

/** `/api/exports`: CSV files of applications, each for the person who asked for it. */
export function exportsRoutes(exports: ExportsService, requireSession: RequestHandler): Router {
  const router = Router();
  router.use(requireSession, requirePermission('applications.export'));

  router.get('/', async (req, res) => {
    res.json(await exports.list(currentSession(req).actor));
  });

  router.post('/', async (req, res) => {
    const input = parseInput(createExportSchema, req.body);
    // Accepted, not created: a worker still has to write the file.
    res.status(202).json(await exports.create(currentSession(req).actor, input));
  });

  router.get('/:id', async (req, res) => {
    res.json(await exports.get(currentSession(req).actor, parseId(req.params.id)));
  });

  router.get('/:id/file', async (req, res) => {
    const file = await exports.openFile(currentSession(req).actor, parseId(req.params.id));
    await sendStoredFile(res, file, {
      contentType: 'text/csv; charset=utf-8',
      disposition: attachmentDisposition(file.filename),
    });
  });

  return router;
}
