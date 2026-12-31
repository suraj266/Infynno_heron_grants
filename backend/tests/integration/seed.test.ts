import { APPLICATION_STATES, finalScoreInHundredths, formatFinalScore, ROLES } from '@heron/shared';
import { sql } from 'kysely';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEMO_ORGANISATIONS, DEMO_PASSWORD } from '../../src/commands/demo/organisations.js';
import { seedDemo } from '../../src/commands/demo/seed-demo.js';
import type { Database } from '../../src/infrastructure/database.js';
import { createLogger } from '../../src/infrastructure/logger.js';
import { createMemoryStorage, type MemoryStorage } from '../support/memory-storage.js';
import { openOwnDatabase } from './support/resources.js';
import { testDatabaseConfig } from './support/settings.js';
import { createTestApp, postSignIn, TEST_CONFIG } from './support/test-app.js';

/** The seed takes about 15 seconds, and several times that on a busy computer. */
const SEED_TIMEOUT_MS = 180_000;

const storage = createMemoryStorage();
let db: Database;

/** The demo emails are fixed, so this file has a database of its own. */
beforeAll(async () => {
  db = await openOwnDatabase('seed');
  await seed();
}, SEED_TIMEOUT_MS);

function seed(purpose = 'seed', files: MemoryStorage = storage): Promise<void> {
  return seedDemo({
    config: { database: testDatabaseConfig(purpose), encryptionKeys: TEST_CONFIG.encryptionKeys },
    storage: files,
    logger: createLogger({ level: 'silent', instanceName: 'test' }),
  });
}

it('creates two organisations, each with its three roles and people in all of them', async () => {
  const rows = await db
    .selectFrom('organisations')
    .innerJoin('roles', 'roles.org_id', 'organisations.id')
    .innerJoin('users', 'users.role_id', 'roles.id')
    .select(({ fn }) => ['organisations.name', 'roles.code', fn.countAll<number>().as('people')])
    .groupBy(['organisations.name', 'roles.code'])
    .orderBy('organisations.name')
    .orderBy('roles.code')
    .execute();
  const people = { officer: 2, reviewer: 5, admin: 3 };
  expect(rows).toEqual(
    ['Northlight Trust', 'Riverbank Foundation'].flatMap((name) =>
      ROLES.map((code) => ({ name, code, people: people[code] })),
    ),
  );
});

it('lets every demo user sign in with the demo password', async () => {
  const { app } = await createTestApp({ db });
  for (const organisation of DEMO_ORGANISATIONS) {
    for (const user of organisation.users) {
      const response = await postSignIn(app, user.email, DEMO_PASSWORD);
      expect(response.body, user.email).toMatchObject({
        name: user.name,
        role: user.role,
        timezone: user.timezone ?? organisation.timezone,
        organisation: { name: organisation.name, currency: organisation.currency },
      });
    }
  }
});

it('gives each organisation an API key that works', async () => {
  const { app } = await createTestApp({ db });
  for (const { apiKey, story } of DEMO_ORGANISATIONS) {
    const response = await request(app)
      .get('/api/v1/rounds')
      .set('Authorization', `Bearer ${apiKey}`)
      .expect(200);
    expect(response.body).toMatchObject({ data: story.rounds.map(() => ({})) });
  }
});

describe('each organisation', () => {
  it.each(DEMO_ORGANISATIONS)('$name has applications in every state', async ({ name }) => {
    const rows = await db
      .selectFrom('applications')
      .innerJoin('organisations', 'organisations.id', 'applications.org_id')
      .select('applications.state')
      .distinct()
      .where('organisations.name', '=', name)
      .execute();
    expect(rows.map(({ state }) => state).sort()).toEqual([...APPLICATION_STATES].sort());
  });

  it.each(DEMO_ORGANISATIONS)('$name has what its rounds have awarded', async ({ name }) => {
    const rounds = await db
      .selectFrom('funding_rounds as round')
      .innerJoin('organisations', 'organisations.id', 'round.org_id')
      .select((eb) => [
        'round.awarded_minor as remembered',
        eb
          .selectFrom('applications')
          .select(({ fn }) => fn.coalesce(fn.sum<string>('awarded_minor'), sql`0`).as('sum'))
          .whereRef('applications.round_id', '=', 'round.id')
          .as('awarded'),
      ])
      .where('organisations.name', '=', name)
      .execute();
    expect(rounds.length).toBeGreaterThan(0);
    for (const { remembered, awarded } of rounds) expect(remembered).toBe(Number(awarded));
  });
});

it('reads every PDF but the scan, which people have to type in', async () => {
  const documents = await db
    .selectFrom('application_documents as document')
    .innerJoin('applications', 'applications.id', 'document.application_id')
    .select([
      'document.storage_key',
      'document.original_filename',
      'applications.processing_status',
      'applications.project_title',
    ])
    .execute();
  const failed = documents.filter(({ processing_status }) => processing_status !== 'done');

  expect(failed.map(({ original_filename }) => original_filename)).toEqual([
    'Cooking lessons for new parents.pdf',
  ]);
  for (const { storage_key, original_filename, project_title } of documents) {
    expect(storage.files.has(storage_key)).toBe(true);
    if (project_title !== null) expect(original_filename).toBe(`${project_title}.pdf`);
  }
});

it('gives scored applications the average of their reviews', async () => {
  const applications = await db
    .selectFrom('applications')
    .select(['id', 'final_score'])
    .where('final_score', 'is not', null)
    .execute();
  expect(applications.length).toBeGreaterThan(0);
  for (const { id, final_score } of applications) {
    const reviews = await db
      .selectFrom('reviews')
      .select('score_tenths')
      .where('application_id', '=', id)
      .where('status', '=', 'submitted')
      .execute();
    const scores = reviews.map(({ score_tenths }) => score_tenths ?? 0);
    expect(final_score).toBe(formatFinalScore(finalScoreInHundredths(scores)));
  }
});

it('tells a history that lies in the past, in the order in which it happened', async () => {
  const { rows } = await sql<{ at: Date }>`
    SELECT created_at AS at FROM audit_events WHERE org_id = 1 ORDER BY id`.execute(db);
  const times = rows.map(({ at }) => at.getTime());

  expect(times).toEqual([...times].sort((first, second) => first - second));
  expect(times.at(-1)).toBeLessThan(Date.now());
});

it('leaves no emails or webhooks to be sent', async () => {
  expect(await db.selectFrom('jobs').select('id').execute()).toEqual([]);
});

it('adds only what is missing when it runs again', async () => {
  const [changed, removed] = ['officer1@riverbank.example', 'New Officer'];
  await db.deleteFrom('sessions').execute();
  await db
    .updateTable('users')
    .set({ password_hash: 'chosen by the user', name: removed })
    .where('email', '=', changed)
    .execute();
  const before = await countEverything();

  await seed();

  expect(await countEverything()).toEqual(before);
  const user = await db
    .selectFrom('users')
    .select(['name', 'password_hash'])
    .where('email', '=', changed)
    .executeTakeFirstOrThrow();
  expect(user).toEqual({ name: removed, password_hash: 'chosen by the user' });
});

it('says that the demo is incomplete when an earlier run was interrupted', async () => {
  await openOwnDatabase('interrupted_seed');
  const brokenStorage = {
    ...createMemoryStorage(),
    save: () => Promise.reject(new Error('The storage is away')),
  };

  await expect(seed('interrupted_seed', brokenStorage)).rejects.toThrow('The storage is away');
  await expect(seed('interrupted_seed')).rejects.toThrow(
    'The demo data of Riverbank Foundation is incomplete',
  );
});

async function countEverything() {
  const { rows } = await sql`
    SELECT (SELECT COUNT(*) FROM organisations) AS organisations,
           (SELECT COUNT(*) FROM users) AS users,
           (SELECT COUNT(*) FROM applicants) AS applicants,
           (SELECT COUNT(*) FROM applications) AS applications,
           (SELECT COUNT(*) FROM audit_events) AS events`.execute(db);
  return rows[0];
}
