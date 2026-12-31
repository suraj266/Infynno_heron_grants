import { normaliseIban, type Applicant, type Page } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { insertApplicant } from '../../src/features/applicants/applicants.repository.js';
import { findCurrentBankAccount } from '../../src/features/applicants/bank-accounts.repository.js';
import type { Database } from '../../src/infrastructure/database.js';
import { createEncryption } from '../../src/infrastructure/encryption.js';
import { createTestUser, type TestUser } from './support/factories.js';
import { historyOfOrganisation } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { errorOf } from './support/responses.js';
import {
  createTestApp,
  createTwoTestApps,
  signIn,
  TEST_ENCRYPTION_KEYS,
} from './support/test-app.js';

// The published examples of each country, which belong to nobody.
const IBAN = 'GB29 NWBK 6016 1331 9268 19';
const OTHER_IBAN = 'NO93 8601 1117 947';
const INVALID_IBAN = 'DE89 3704 0044 0532 0130 01';

const encryption = createEncryption(TEST_ENCRYPTION_KEYS);

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
});

/** An applicant without a bank account, and a signed-in user of its organisation. */
interface Scene {
  user: TestUser;
  cookie: string;
  applicantId: number;
}

async function createScene(role?: TestUser['role']): Promise<Scene> {
  const user = await createTestUser(db, role);
  return {
    user,
    cookie: await signIn(app, user.email),
    applicantId: await addApplicant(user.organisationId),
  };
}

function addApplicant(organisationId: number): Promise<number> {
  return insertApplicant(db, organisationId, { name: 'Reading Trust', type: 'charity' });
}

function putBankAccount({ cookie, applicantId }: Scene, iban: string, target = app) {
  return request(target)
    .put(`/api/applicants/${applicantId}/bank-account`)
    .set('Cookie', cookie)
    .send({ iban });
}

function savedAccounts({ user, applicantId }: Scene) {
  return db
    .selectFrom('applicant_bank_accounts')
    .selectAll()
    .where('org_id', '=', user.organisationId)
    .where('applicant_id', '=', applicantId)
    .orderBy('version')
    .execute();
}

async function currentIban({ user, applicantId }: Scene): Promise<string | undefined> {
  const account = await findCurrentBankAccount(db, encryption, user.organisationId, applicantId);
  return account?.readIban();
}

describe('saving a bank account', () => {
  it('answers with who saved it and when, and nothing about the account', async () => {
    const scene = await createScene();

    const response = await putBankAccount(scene, IBAN);

    expect(response.status).toBe(200);
    const [saved] = await savedAccounts(scene);
    expect(response.body).toEqual({
      id: scene.applicantId,
      name: 'Reading Trust',
      type: 'charity',
      bankAccount: { savedAt: saved?.created_at.toISOString(), savedBy: scene.user.name },
      version: 1,
    });
    const list = await request(app).get('/api/applicants').set('Cookie', scene.cookie);
    expect((list.body as Page<Applicant>).items).toEqual([response.body]);
  });

  it('writes only the version numbers to the history', async () => {
    const scene = await createScene();
    const response = await putBankAccount(scene, IBAN);
    await putBankAccount(scene, OTHER_IBAN);

    const [first, second] = await historyOfOrganisation(db, scene.user.organisationId);

    expect(first).toMatchObject({
      actor_user_id: scene.user.id,
      action: 'applicant.bank_account_changed',
      entity_type: 'applicant',
      entity_id: scene.applicantId,
      changes: { bankAccountVersion: { from: null, to: 1 } },
      request_id: response.get('X-Request-Id'),
    });
    expect(second?.changes).toEqual({ bankAccountVersion: { from: 1, to: 2 } });
  });

  it('keeps the earlier accounts, and shows who saved the newest', async () => {
    const scene = await createScene();
    await putBankAccount(scene, IBAN);
    const [original] = await savedAccounts(scene);
    const admin = await createTestUser(db, 'admin', scene.user.organisationId);
    const adminScene = { ...scene, cookie: await signIn(app, admin.email) };

    const response = await putBankAccount(adminScene, OTHER_IBAN);

    expect((response.body as Applicant).bankAccount?.savedBy).toBe(admin.name);
    expect(await savedAccounts(scene)).toEqual([
      original,
      expect.objectContaining({ version: 2, created_by_user_id: admin.id }),
    ]);
    expect(await currentIban(scene)).toBe(normaliseIban(OTHER_IBAN));
  });

  it('changes nothing when it is already the current account', async () => {
    const scene = await createScene();
    const first = await putBankAccount(scene, IBAN);

    const repeated = await putBankAccount(scene, IBAN.toLowerCase());

    expect(repeated.status).toBe(200);
    expect(repeated.body).toEqual(first.body);
    expect(await savedAccounts(scene)).toHaveLength(1);
    expect(await historyOfOrganisation(db, scene.user.organisationId)).toHaveLength(1);
  });

  it('replaces an account that can no longer be decrypted, because its key is gone', async () => {
    const scene = await createScene();
    const oldKey = { id: 'old', key: Buffer.alloc(32, 'o') };
    const before = await createTestApp({ config: { encryptionKeys: [oldKey] } });
    await putBankAccount(scene, IBAN, before.app);
    const { app: target, log } = await createTestApp();

    // The same account as before, which nobody can tell any more.
    const response = await putBankAccount(scene, IBAN, target);

    expect(response.status).toBe(200);
    expect((await savedAccounts(scene)).map(({ version }) => version)).toEqual([1, 2]);
    expect(await currentIban(scene)).toBe(normaliseIban(IBAN));
    expect(log.entries()).toContainEqual(
      expect.objectContaining({
        msg: 'A bank account can no longer be decrypted',
        applicantId: scene.applicantId,
      }),
    );
  });

  it('is a new change when an earlier account comes back', async () => {
    const scene = await createScene();
    for (const iban of [IBAN, OTHER_IBAN, IBAN]) await putBankAccount(scene, iban);
    expect((await savedAccounts(scene)).map(({ version }) => version)).toEqual([1, 2, 3]);
  });
});

describe('two requests at the same moment, through both copies of the API', () => {
  it('save one account when they are the same request', async () => {
    const [first, second] = await createTwoTestApps();
    const scene = await createScene();
    const responses = await Promise.all([
      putBankAccount(scene, IBAN, first.app),
      putBankAccount(scene, IBAN, second.app),
    ]);
    expect(responses.map(({ status }) => status)).toEqual([200, 200]);
    expect(await savedAccounts(scene)).toHaveLength(1);
    expect(await historyOfOrganisation(db, scene.user.organisationId)).toHaveLength(1);
  });

  it('save both accounts when they differ, one after the other', async () => {
    const [first, second] = await createTwoTestApps();
    const scene = await createScene();
    const responses = await Promise.all([
      putBankAccount(scene, IBAN, first.app),
      putBankAccount(scene, OTHER_IBAN, second.app),
    ]);
    expect(responses.map(({ status }) => status)).toEqual([200, 200]);
    expect((await savedAccounts(scene)).map(({ version }) => version)).toEqual([1, 2]);
  });
});

describe('who may save a bank account', () => {
  it('nobody from another organisation', async () => {
    const [owner, stranger] = [await createScene(), await createScene('admin')];
    const attempt = { ...stranger, applicantId: owner.applicantId };
    expect((await putBankAccount(attempt, IBAN)).status).toBe(404);
    expect(await savedAccounts(owner)).toEqual([]);
  });

  it('no Reviewer, and nobody who is not signed in', async () => {
    const scene = await createScene('reviewer');
    expect((await putBankAccount(scene, IBAN)).status).toBe(403);
    expect((await putBankAccount({ ...scene, cookie: '' }, IBAN)).status).toBe(401);
    expect(await savedAccounts(scene)).toEqual([]);
  });
});

it('refuses an IBAN whose check digits are wrong', async () => {
  const scene = await createScene();
  const response = await putBankAccount(scene, INVALID_IBAN);
  expect(response.status).toBe(422);
  expect(errorOf(response).details).toEqual({
    fields: { iban: 'Enter a valid IBAN. Check for a missing or swapped digit' },
  });
  expect(await savedAccounts(scene)).toEqual([]);
  expect(await historyOfOrganisation(db, scene.user.organisationId)).toEqual([]);
});

it('cannot be read after being copied to another applicant', async () => {
  const scene = await createScene();
  await putBankAccount(scene, IBAN);
  const [saved] = await savedAccounts(scene);
  if (!saved) throw new Error('The bank account was not saved');
  const other = { ...scene, applicantId: await addApplicant(scene.user.organisationId) };

  await db
    .insertInto('applicant_bank_accounts')
    .values({ ...saved, id: undefined, applicant_id: other.applicantId })
    .execute();

  expect(await currentIban(scene)).toBe(normaliseIban(IBAN));
  await expect(currentIban(other)).rejects.toThrow();
});

describe('an IBAN leaves no trace', () => {
  /** Fails if the text has any eight characters in a row of the IBAN, with or without spaces. */
  function expectNoTrace(iban: string, text: string): void {
    const searched = normaliseIban(text);
    const secret = normaliseIban(iban);
    for (let start = 0; start + 8 <= secret.length; start += 1) {
      expect(searched).not.toContain(secret.slice(start, start + 8));
    }
  }

  it('in any answer, the history, the log or the database', async () => {
    const { app: target, log } = await createTestApp();
    const scene = await createScene();
    const address = `/api/applicants/${scene.applicantId}`;

    const agent = request.agent(target).set('Cookie', scene.cookie);
    const responses = [
      await agent.put(`${address}/bank-account`).send({ iban: IBAN }),
      await agent.put(`${address}/bank-account`).send({ iban: INVALID_IBAN }),
      await agent.put(`${address}/bank-account`).type('json').send(`{"iban":"${IBAN}`),
      await agent.patch(address).send({ version: 1, name: 'Renamed' }),
      await agent.get('/api/applicants'),
    ];
    expect(responses.map(({ status }) => status)).toEqual([200, 422, 400, 200, 200]);

    const logged = log.entries();
    expect(logged).toContainEqual(expect.objectContaining({ path: `${address}/bank-account` }));
    const history = await historyOfOrganisation(db, scene.user.organisationId);
    expect(history).toHaveLength(2);
    const stored = (await savedAccounts(scene)).map((row) => row.iban_encrypted.toString('latin1'));
    expect(stored).toHaveLength(1);

    const everything = [
      ...responses.map((response) => JSON.stringify(response.headers) + response.text),
      JSON.stringify(logged),
      JSON.stringify(history),
      ...stored,
    ];
    for (const text of everything) {
      expectNoTrace(IBAN, text);
      expectNoTrace(INVALID_IBAN, text);
    }
  });

  it('when something unexpected goes wrong', async () => {
    const scene = await createScene();
    await putBankAccount(scene, IBAN);
    // The new account can't be saved, because the name of its key doesn't fit in the column.
    const { app: target, log } = await createTestApp({
      config: { encryptionKeys: [{ id: 'x'.repeat(33), key: Buffer.alloc(32, 'x') }] },
    });

    const response = await putBankAccount(scene, OTHER_IBAN, target);

    expect(response.status).toBe(500);
    const logged = JSON.stringify(log.entries());
    expect(logged).toContain('Unexpected error');
    for (const text of [response.text, logged]) {
      expectNoTrace(IBAN, text);
      expectNoTrace(OTHER_IBAN, text);
    }
  });
});
