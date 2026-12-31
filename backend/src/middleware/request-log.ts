import { randomUUID } from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';
import { pinoHttp } from 'pino-http';
import type { Logger } from '../infrastructure/logger.js';

declare module 'express-serve-static-core' {
  interface Request {
    /** Finds this request in the logs. Also sent to the client and written to the history. */
    requestId: string;
  }
}

/**
 * Gives each request an id and a logger that adds this id to every entry (`req.log`), and writes
 * one line when the request ends. The line has no query, body or headers, because those can hold
 * personal data.
 */
export function requestLog(logger: Logger): RequestHandler {
  return pinoHttp<Request, Response>({
    logger,
    genReqId(req, res) {
      req.requestId = randomUUID();
      res.set('X-Request-Id', req.requestId);
      return req.requestId;
    },
    quietReqLogger: true,
    // Keeps our own way of writing errors, which leaves out what could be personal data. Only the
    // request needs a rule, because pino-http would otherwise try to write the whole object.
    wrapSerializers: false,
    serializers: { req: () => undefined },
    customAttributeKeys: { reqId: 'requestId', responseTime: 'durationMs' },
    customLogLevel: (_req, res) => (res.statusCode >= 500 ? 'error' : 'info'),
    customSuccessObject: describeRequest,
    // The error itself has already been logged by the error handler.
    customErrorObject: (req, res, _error, value: { durationMs: number }) =>
      describeRequest(req, res, value),
    // Load balancers and monitoring ask every few seconds.
    autoLogging: { ignore: (req) => /^\/(health\/|metrics$)/.test(req.originalUrl) },
  });
}

function describeRequest(req: Request, res: Response, { durationMs }: { durationMs: number }) {
  return {
    method: req.method,
    path: req.originalUrl.split('?')[0],
    status: res.statusCode,
    durationMs,
    userId: req.actor?.type === 'user' ? req.actor.userId : undefined,
    apiKeyId: req.actor?.type === 'api_key' ? req.actor.apiKeyId : undefined,
    organisationId: req.actor?.organisationId,
  };
}
