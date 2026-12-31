import {
  createApplicantSchema,
  listApplicantsSchema,
  saveBankAccountSchema,
  updateApplicantSchema,
} from '@heron/shared';
import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../middleware/require-permission.js';
import { currentSession } from '../../middleware/session.js';
import { parseId, parseInput } from '../../middleware/validation.js';
import type { ApplicantsService } from './applicants.service.js';

/** `/api/applicants`: the applicants of an organisation, and their bank accounts. */
export function applicantsRoutes(
  applicants: ApplicantsService,
  requireSession: RequestHandler,
): Router {
  const router = Router();
  router.use(requireSession);
  const requireManage = requirePermission('applicants.manage');

  router.get('/', requireManage, async (req, res) => {
    const input = parseInput(listApplicantsSchema, req.query);
    res.json(await applicants.list(currentSession(req).actor, input));
  });

  router.get('/:id', requireManage, async (req, res) => {
    const id = parseId(req.params.id);
    res.json(await applicants.get(currentSession(req).actor, id));
  });

  router.post('/', requireManage, async (req, res) => {
    const input = parseInput(createApplicantSchema, req.body);
    const applicant = await applicants.create(currentSession(req).actor, input, req.requestId);
    res.status(201).json(applicant);
  });

  router.patch('/:id', requireManage, async (req, res) => {
    const id = parseId(req.params.id);
    const input = parseInput(updateApplicantSchema, req.body);
    res.json(await applicants.update(currentSession(req).actor, id, input, req.requestId));
  });

  router.put('/:id/bank-account', requirePermission('bank_accounts.change'), async (req, res) => {
    const id = parseId(req.params.id);
    const input = parseInput(saveBankAccountSchema, req.body);
    res.json(await applicants.saveBankAccount(currentSession(req).actor, id, input, req.requestId));
  });

  return router;
}
