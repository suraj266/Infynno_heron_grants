import type { Redis } from 'ioredis';
import type { Config } from './config.js';
import { createApiKeysService, type ApiKeysService } from './features/api-keys/api-keys.service.js';
import {
  createApplicantsService,
  type ApplicantsService,
} from './features/applicants/applicants.service.js';
import {
  createApplicationsService,
  type ApplicationsService,
} from './features/applications/applications.service.js';
import {
  createDecisionsService,
  type DecisionsService,
} from './features/applications/decisions.service.js';
import {
  createPaymentsService,
  type PaymentsService,
} from './features/applications/payments.service.js';
import { createHistoryService, type HistoryService } from './features/audit/history.service.js';
import { createAuthService, type AuthService } from './features/auth/auth.service.js';
import { createProfileService, type ProfileService } from './features/auth/profile.service.js';
import {
  createCommentsService,
  type CommentsService,
} from './features/comments/comments.service.js';
import {
  createConflictsService,
  type ConflictsService,
} from './features/conflicts/conflicts.service.js';
import {
  createDashboardService,
  type DashboardService,
} from './features/dashboard/dashboard.service.js';
import { createExportsService, type ExportsService } from './features/exports/exports.service.js';
import {
  createFailuresService,
  type FailuresService,
} from './features/failures/failures.service.js';
import {
  createSettingsService,
  type SettingsService,
} from './features/organisations/settings.service.js';
import { createReportsService, type ReportsService } from './features/reports/reports.service.js';
import { createReviewsService, type ReviewsService } from './features/reviews/reviews.service.js';
import { createRoundsService, type RoundsService } from './features/rounds/rounds.service.js';
import { createRulesService, type RulesService } from './features/rules/rules.service.js';
import { createUsersService, type UsersService } from './features/users/users.service.js';
import {
  createWebhooksService,
  type WebhooksService,
} from './features/webhooks/webhooks.service.js';
import type { Clock } from './infrastructure/clock.js';
import type { Database } from './infrastructure/database.js';
import { createEncryption } from './infrastructure/encryption.js';
import type { FileStorage } from './infrastructure/file-storage.js';
import type { Logger } from './infrastructure/logger.js';
import { createRateLimiter } from './infrastructure/rate-limiter.js';

/** What the services need from outside. Tests pass their own. */
export interface ServiceDependencies {
  config: Pick<
    Config,
    'apiRequestsPerMinute' | 'encryptionKeys' | 'sessionHours' | 'webhookAllowedHosts'
  >;
  db: Database;
  redis: Redis;
  storage: FileStorage;
  logger: Logger;
  clock: Clock;
}

/** Everything the app can do. Nothing here knows about HTTP. */
export interface Services {
  apiKeys: ApiKeysService;
  applicants: ApplicantsService;
  applications: ApplicationsService;
  auth: AuthService;
  comments: CommentsService;
  dashboard: DashboardService;
  decisions: DecisionsService;
  exports: ExportsService;
  failures: FailuresService;
  history: HistoryService;
  conflicts: ConflictsService;
  payments: PaymentsService;
  profile: ProfileService;
  reports: ReportsService;
  reviews: ReviewsService;
  rounds: RoundsService;
  rules: RulesService;
  settings: SettingsService;
  users: UsersService;
  webhooks: WebhooksService;
}

/**
 * Creates every service, once for each process. This is the only place that connects them, so the
 * web app API, the public API and live updates all share the same rules.
 */
export function createServices({
  config,
  db,
  redis,
  storage,
  logger,
  clock,
}: ServiceDependencies): Services {
  const limiter = createRateLimiter(redis, clock);
  const encryption = createEncryption(config.encryptionKeys);
  const { apiRequestsPerMinute: requestsPerMinute } = config;
  const webhooks = createWebhooksService({
    db,
    encryption,
    allowedHosts: config.webhookAllowedHosts,
  });
  return {
    apiKeys: createApiKeysService({ db, limiter, clock, logger, requestsPerMinute }),
    applicants: createApplicantsService({ db, encryption, logger }),
    applications: createApplicationsService({ db, storage, logger }),
    auth: createAuthService({ db, limiter, clock, sessionHours: config.sessionHours }),
    comments: createCommentsService(db),
    dashboard: createDashboardService(db, clock),
    decisions: createDecisionsService(db),
    exports: createExportsService({ db, storage, clock }),
    failures: createFailuresService({ db, webhooks, clock }),
    conflicts: createConflictsService(db),
    history: createHistoryService(db),
    payments: createPaymentsService({ db, encryption, logger }),
    profile: createProfileService(db, limiter),
    reports: createReportsService(db),
    reviews: createReviewsService(db),
    rounds: createRoundsService(db, clock),
    rules: createRulesService(db),
    settings: createSettingsService(db, clock),
    users: createUsersService(db, clock),
    webhooks,
  };
}
