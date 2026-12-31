import { PERMISSIONS, ROLE_PERMISSIONS, ROLES } from '@heron/shared';
import express, { type Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createPaymentsService } from '../../src/features/applications/payments.service.js';
import { createAuthService } from '../../src/features/auth/auth.service.js';
import { createReviewsService } from '../../src/features/reviews/reviews.service.js';
import { systemClock } from '../../src/infrastructure/clock.js';
import type { Database } from '../../src/infrastructure/database.js';
import { createEncryption } from '../../src/infrastructure/encryption.js';
import { createRateLimiter } from '../../src/infrastructure/rate-limiter.js';
import { errorHandler } from '../../src/middleware/errors.js';
import { requestLog } from '../../src/middleware/request-log.js';
import { requirePermission } from '../../src/middleware/require-permission.js';
import { requireSession } from '../../src/middleware/session.js';
import { createMemoryLog } from '../support/memory-log.js';
import { createTestUser } from './support/factories.js';
import { openDatabase, openRedis } from './support/resources.js';
import { createTestApp, signIn, TEST_ENCRYPTION_KEYS } from './support/test-app.js';

let db: Database;
let guarded: Express;

/** One address for each permission, protected in the way that every real route is. */
beforeAll(async () => {
  db = openDatabase();
  const auth = createAuthService({
    db,
    limiter: createRateLimiter(await openRedis(), systemClock),
    clock: systemClock,
    sessionHours: 1,
  });

  guarded = express();
  guarded.use(requestLog(createMemoryLog().logger));
  for (const permission of PERMISSIONS) {
    guarded.get(
      `/${permission}`,
      requireSession(auth),
      requirePermission(permission),
      (_req, res) => {
        res.sendStatus(200);
      },
    );
  }
  guarded.use(errorHandler);
});

describe.each(ROLES)('the role %s', (role) => {
  it('gets through to exactly what its permissions allow', async () => {
    const { app } = await createTestApp();
    const user = await createTestUser(db, role);
    const cookie = await signIn(app, user.email);

    for (const permission of PERMISSIONS) {
      const response = await request(guarded).get(`/${permission}`).set('Cookie', cookie);
      const isAllowed = ROLE_PERMISSIONS[role].includes(permission);
      expect(response.status, permission).toBe(isAllowed ? 200 : 403);
    }
  });
});

it('asks someone without a session to sign in', async () => {
  expect((await request(guarded).get('/audit.view')).status).toBe(401);
});

it('is checked by the services too, for a caller that is not one of the routes', async () => {
  const { id: userId, organisationId } = await createTestUser(db, 'officer');
  const permissions = ROLE_PERMISSIONS.officer;
  const officer = { type: 'user', role: 'officer', organisationId, userId, permissions } as const;
  const reviews = createReviewsService(db);
  const payments = createPaymentsService({
    db,
    encryption: createEncryption(TEST_ENCRYPTION_KEYS),
    logger: createMemoryLog().logger,
  });

  const attempts = await Promise.allSettled([
    payments.viewBankAccount(officer, 1, 'test'),
    reviews.move(officer, 1, { reviewerId: 1 }, 'test'),
    reviews.listReviewerChoices(officer, 1),
    reviews.addReviewer(officer, 1, { userId: 1 }, 'test'),
  ]);
  for (const attempt of attempts) {
    expect(attempt).toMatchObject({ status: 'rejected', reason: { code: 'not_allowed' } });
  }
});
