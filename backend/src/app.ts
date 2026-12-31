import express, { Router, type Express } from 'express';
import type { Redis } from 'ioredis';
import type { Config } from './config.js';
import { apiKeysRoutes } from './features/api-keys/api-keys.routes.js';
import { applicantsRoutes } from './features/applicants/applicants.routes.js';
import { applicationsRoutes } from './features/applications/applications.routes.js';
import { auditRoutes } from './features/audit/audit.routes.js';
import { authRoutes } from './features/auth/auth.routes.js';
import { profileRoutes } from './features/auth/profile.routes.js';
import { createSessionCookie } from './features/auth/session-cookie.js';
import { conflictsRoutes } from './features/conflicts/conflicts.routes.js';
import { dashboardRoutes } from './features/dashboard/dashboard.routes.js';
import { exportsRoutes } from './features/exports/exports.routes.js';
import { failuresRoutes } from './features/failures/failures.routes.js';
import { healthRoutes } from './features/health/health.routes.js';
import { metricsRoutes } from './features/metrics/metrics.routes.js';
import { createRequestMetrics } from './features/metrics/request-metrics.js';
import { settingsRoutes } from './features/organisations/settings.routes.js';
import { reportsRoutes } from './features/reports/reports.routes.js';
import { reviewsRoutes } from './features/reviews/reviews.routes.js';
import { roundsRoutes } from './features/rounds/rounds.routes.js';
import { rulesRoutes } from './features/rules/rules.routes.js';
import { usersRoutes } from './features/users/users.routes.js';
import { webhooksRoutes } from './features/webhooks/webhooks.routes.js';
import type { Database } from './infrastructure/database.js';
import type { Logger } from './infrastructure/logger.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { requestLog } from './middleware/request-log.js';
import { responseHeaders } from './middleware/response-headers.js';
import { requireSameOrigin } from './middleware/same-origin.js';
import { requireSession } from './middleware/session.js';
import { apiDocsRoutes } from './public-api/api-docs.routes.js';
import { publicApiRoutes } from './public-api/public-api.routes.js';
import type { Services } from './services.js';

const MAX_JSON_BODY = '100kb';

/** Everything the app needs from outside. Tests pass their own, to run several copies at once. */
export interface AppDependencies {
  config: Pick<Config, 'instanceName' | 'cookieSecure' | 'sessionHours' | 'trustedProxyHops'>;
  services: Services;
  /** This and Redis are only here to report whether they can be reached. */
  db: Database;
  redis: Redis;
  logger: Logger;
  isShuttingDown: () => boolean;
}

/** Builds the Express app. It keeps nothing in memory that another copy would need. */
export function createApp(dependencies: AppDependencies): Express {
  const { config, db, redis, logger, isShuttingDown } = dependencies;

  const app = express();
  app.disable('x-powered-by');
  // Nothing is cached, so there is nothing to compare a fingerprint with.
  app.disable('etag');
  // Decides which address in X-Forwarded-For is believed to be the client's.
  app.set('trust proxy', config.trustedProxyHops);

  app.use(requestLog(logger));
  app.use(responseHeaders(config.instanceName));
  app.use('/health', healthRoutes({ db, redis, isShuttingDown }));
  // Counted from here on. The checks above come every few seconds and would hide everything else.
  const requests = createRequestMetrics();
  app.use('/metrics', metricsRoutes({ db, requests }));
  app.use(requests.middleware);
  // Before the API of the web app. Partners aren't browsers, and a session cookie is worth nothing
  // at these addresses.
  app.use('/api/v1', publicApiRoutes(dependencies.services));
  app.use('/api/docs', apiDocsRoutes());
  app.use('/api', apiRoutes(dependencies));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

/** The API of the web app: connects each service to its routes. */
function apiRoutes({ config, services }: AppDependencies): Router {
  const { applicants, auth, conflicts, history, profile, reviews, rounds, rules, settings, users } =
    services;

  const cookie = createSessionCookie({
    isSecure: config.cookieSecure,
    sessionHours: config.sessionHours,
  });
  const signedIn = requireSession(auth);

  const router = Router();
  router.use(requireSameOrigin);
  router.use(express.json({ limit: MAX_JSON_BODY }));
  router.use('/session', authRoutes({ auth, cookie, requireSession: signedIn }));
  router.use('/me', profileRoutes(profile, signedIn));
  router.use('/rounds', roundsRoutes(rounds, signedIn));
  router.use('/rules', rulesRoutes(rules, signedIn));
  router.use('/conflicts', conflictsRoutes(conflicts, signedIn));
  router.use('/dashboard', dashboardRoutes(services.dashboard, signedIn));
  router.use('/settings', settingsRoutes(settings, signedIn));
  router.use('/users', usersRoutes(users, signedIn));
  router.use('/webhooks', webhooksRoutes(services.webhooks, signedIn));
  router.use('/api-keys', apiKeysRoutes(services.apiKeys, signedIn));
  router.use('/applicants', applicantsRoutes(applicants, signedIn));
  router.use('/applications', applicationsRoutes(services, signedIn));
  router.use('/exports', exportsRoutes(services.exports, signedIn));
  router.use('/failures', failuresRoutes(services.failures, signedIn));
  router.use('/reports', reportsRoutes(services.reports, signedIn));
  router.use('/audit', auditRoutes(history, signedIn));
  router.use('/reviews', reviewsRoutes(reviews, signedIn));
  return router;
}
