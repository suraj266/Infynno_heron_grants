import express, { Router, type ErrorRequestHandler } from 'express';
import { AppError } from '../errors.js';
import { receivedPdf, receivePdf } from '../features/applications/receive-pdf.js';
import { currentPartner, requireApiKey } from '../middleware/api-key.js';
import { notFound } from '../middleware/errors.js';
import { requirePermission } from '../middleware/require-permission.js';
import { parseId, parseInput } from '../middleware/validation.js';
import type { Services } from '../services.js';
import { detailToPublic, toPublicApplication, toPublicRound } from './answers.js';
import { createOpenApiDocument } from './openapi.js';
import {
  listApplicationsSchema,
  paymentSchema,
  uploadApplicationSchema,
  type PublicApplicationList,
  type PublicRoundList,
} from './schemas.js';

/** `/api/v1`: what partner systems can do with an API key. Describe every route in `openapi.ts`. */
export function publicApiRoutes({
  apiKeys,
  applications,
  payments,
  rounds,
}: Pick<Services, 'apiKeys' | 'applications' | 'payments' | 'rounds'>): Router {
  const router = Router();
  const description = createOpenApiDocument();

  // Before the key is asked for: tools and people read it before they have one.
  router.get('/openapi.json', (_req, res) => {
    res.json(description);
  });

  router.use(requireApiKey(apiKeys));

  router.get('/applications', requirePermission('applications.view_all'), async (req, res) => {
    const { round_id, changed_since, ...input } = parseInput(listApplicationsSchema, req.query);
    const { items, nextCursor } = await applications.listChanged(currentPartner(req), {
      ...input,
      round: round_id,
      changedSince: changed_since,
    });
    const answer: PublicApplicationList = {
      data: items.map(toPublicApplication),
      next_cursor: nextCursor,
    };
    res.json(answer);
  });

  // The permission comes before the body, so that a read-only key can't make us read 10 MB.
  router.post(
    '/applications',
    requirePermission('applications.upload'),
    receivePdf,
    async (req, res) => {
      const { round_id, external_reference } = parseInput(uploadApplicationSchema, req.body);
      const upload = {
        roundId: round_id,
        externalReference: external_reference,
        ...receivedPdf(req),
      };
      const { application, isNew } = await applications.uploadFromPartner(
        currentPartner(req),
        upload,
        req.requestId,
      );
      if (isNew) res.status(201).location(`${req.baseUrl}/applications/${application.id}`);
      res.json(detailToPublic(application));
    },
  );

  router.get('/applications/:id', requirePermission('applications.view_all'), async (req, res) => {
    const application = await applications.get(currentPartner(req), parseId(req.params.id));
    res.json(detailToPublic(application));
  });

  router.post(
    '/applications/:id/payment',
    requirePermission('payments.record'),
    express.json(),
    async (req, res) => {
      const id = parseId(req.params.id);
      const { reference } = parseInput(paymentSchema, req.body);
      const application = await payments.recordFromPartner(
        currentPartner(req),
        id,
        reference,
        req.requestId,
      );
      res.json(detailToPublic(application));
    },
  );

  router.get('/rounds', requirePermission('applications.view_all'), async (req, res) => {
    const all = await rounds.list(currentPartner(req));
    const answer: PublicRoundList = { data: all.map(toPublicRound) };
    res.json(answer);
  });

  // Here and not in the app, so that an unknown address never reaches the API of the web app,
  // where a session cookie works.
  router.use(notFound);
  router.use(nameFieldsForPartners);
  return router;
}

/** The services name a wrong value as the web app does, such as `roundId`. Partners sent `round_id`. */
const nameFieldsForPartners: ErrorRequestHandler = (error: unknown, _req, _res, next) => {
  if (!(error instanceof AppError) || !isRecord(error.details?.fields)) {
    next(error);
    return;
  }
  const fields = Object.fromEntries(
    Object.entries(error.details.fields).map(([name, message]) => [toSnakeCase(name), message]),
  );
  next(
    new AppError(error.kind, error.code, error.message, { details: { ...error.details, fields } }),
  );
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toSnakeCase(name: string): string {
  return name.replaceAll(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}
