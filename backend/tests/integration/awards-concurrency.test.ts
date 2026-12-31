import request from 'supertest';
import { beforeAll, expect, it } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { createTestApplication } from './support/application-factories.js';
import { historyOfApplication } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { errorOf } from './support/responses.js';
import { createTestRound } from './support/round-factories.js';
import { createTwoTestApps, signInNewUser, type TestApp } from './support/test-app.js';

const AMOUNT_MINOR = 500_000;

let db: Database;
let copies: [TestApp, TestApp];

beforeAll(async () => {
  db = openDatabase();
  copies = await createTwoTestApps();
});

/** An Admin, and a round in which this many applications have a final score. */
async function createScene(applications: number, budgetMinor: number) {
  const { organisationId, cookie } = await signInNewUser(db, copies[0].app, 'admin');
  const round = await createTestRound(db, organisationId, { budgetMinor });
  const ids: number[] = [];
  for (let count = 0; count < applications; count += 1) {
    const { id } = await createTestApplication(db, organisationId, 'scored', {
      round_id: round.id,
      amount_requested_minor: AMOUNT_MINOR,
    });
    ids.push(id);
  }
  return { cookie, roundId: round.id, ids };
}

/** Awards the full amount to all of them at the same moment, taking turns between the copies. */
function awardAtOnce(cookie: string, ids: readonly number[]) {
  return Promise.all(
    ids.map((id, index) =>
      request(copies[index % 2 === 0 ? 0 : 1].app)
        .post(`/api/applications/${id}/award`)
        .set('Cookie', cookie)
        .send({ version: 1, amountMinor: AMOUNT_MINOR }),
    ),
  );
}

/** What the round remembers, and what its applications were really awarded. */
async function readTotals(roundId: number) {
  const { awarded_minor: remembered } = await db
    .selectFrom('funding_rounds')
    .select('awarded_minor')
    .where('id', '=', roundId)
    .executeTakeFirstOrThrow();
  const awards = await db
    .selectFrom('applications')
    .select('awarded_minor')
    .where('round_id', '=', roundId)
    .where('state', '=', 'awarded')
    .execute();
  const real = awards.reduce((sum, { awarded_minor }) => sum + (awarded_minor ?? 0), 0);
  return { remembered, real };
}

it('awards at the same moment stop exactly at the budget', async () => {
  // Enough for four of the twelve, and half of a fifth.
  const { cookie, roundId, ids } = await createScene(12, 4.5 * AMOUNT_MINOR);

  const responses = await awardAtOnce(cookie, ids);

  const refused = responses.filter(({ status }) => status !== 200);
  expect(refused).toHaveLength(8);
  for (const response of refused) {
    expect(response.status).toBe(409);
    expect(errorOf(response)).toMatchObject({
      code: 'budget_exceeded',
      details: { remaining_minor: AMOUNT_MINOR / 2 },
    });
  }
  expect(await readTotals(roundId)).toEqual({
    remembered: 4 * AMOUNT_MINOR,
    real: 4 * AMOUNT_MINOR,
  });
});

it('an application that two people award at the same moment gets one grant', async () => {
  // Several times, because the two could miss each other by chance.
  for (let round = 0; round < 5; round += 1) {
    const { cookie, roundId, ids } = await createScene(1, 10 * AMOUNT_MINOR);
    const [id = 0] = ids;

    const responses = await awardAtOnce(cookie, [id, id]);

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await readTotals(roundId)).toEqual({ remembered: AMOUNT_MINOR, real: AMOUNT_MINOR });
    expect(await historyOfApplication(db, id)).toHaveLength(1);
  }
});
