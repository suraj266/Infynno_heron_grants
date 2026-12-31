import {
  API_KEY_PERMISSIONS,
  normaliseIban,
  type ApplicationDetail,
  type PayeeBankAccount,
  type RecordPaymentInput,
} from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { insertBankAccounts } from '../../src/features/applicants/bank-accounts.repository.js';
import { createPaymentsService } from '../../src/features/applications/payments.service.js';
import type { ApiKeyActor } from '../../src/features/auth/permissions.js';
import type { Database } from '../../src/infrastructure/database.js';
import { createEncryption } from '../../src/infrastructure/encryption.js';
import { withTransaction } from '../../src/infrastructure/transaction.js';
import { createMemoryLog } from '../support/memory-log.js';
import { createTestApiKey } from './support/api-key-factories.js';
import { createTestApplication, insertTestApplicant } from './support/application-factories.js';
import type { TestUser } from './support/factories.js';
import { historyOfApplication, historyOfOrganisation } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { errorOf, fieldsOf, refusalOf } from './support/responses.js';
import { createTestConflict } from './support/review-factories.js';
import {
  createTestApp,
  createTwoTestApps,
  signInNewUser,
  TEST_ENCRYPTION_KEYS,
} from './support/test-app.js';

// The published examples of each country, which belong to nobody.
const IBAN = normaliseIban('GB29 NWBK 6016 1331 9268 19');
const OTHER_IBAN = normaliseIban('NO93 8601 1117 947');

const encryption = createEncryption(TEST_ENCRYPTION_KEYS);

let db: Database;
let app: Express;

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
});

/** An Awarded application, and an Admin who can pay it. */
interface Scene {
  admin: TestUser & { cookie: string };
  id: number;
  applicantId: number;
}

/** Without an Admin it gets a new one, in an organisation of their own. */
async function createScene({
  ibans = [IBAN],
  admin: chosen,
}: { ibans?: string[]; admin?: Scene['admin'] } = {}): Promise<Scene> {
  const admin = chosen ?? (await signInNewUser(db, app, 'admin'));
  const { organisationId } = admin;
  const applicantId = await insertTestApplicant(db, organisationId, { name: 'Reading Trust' });
  const { id } = await createTestApplication(db, organisationId, 'awarded', {
    applicant_id: applicantId,
  });
  const scene = { admin, id, applicantId };
  for (const [index, iban] of ibans.entries()) await saveAccount(scene, iban, index + 1);
  return scene;
}

/** Saves a version of the applicant's bank account, as if the Admin had entered it. */
function saveAccount({ admin, applicantId }: Scene, iban: string, version: number) {
  return withTransaction(db, (tx) =>
    insertBankAccounts(tx, encryption, admin.organisationId, [
      { applicantId, iban, version, savedBy: admin.id },
    ]),
  );
}

function viewAccount(cookie: string, id: number, from = app) {
  return request(from).post(`/api/applications/${id}/bank-account/view`).set('Cookie', cookie);
}

function pay(
  { admin, id }: Pick<Scene, 'admin' | 'id'>,
  input: Partial<RecordPaymentInput> = {},
  to = app,
) {
  return request(to)
    .post(`/api/applications/${id}/payment`)
    .set('Cookie', admin.cookie)
    .send({ version: 1, reference: 'PAY-1042', bankAccountVersion: 1, ...input });
}

/** The payments of an application, with the version of the account that each went to. */
function savedPayments(applicationId: number) {
  return db
    .selectFrom('payments')
    .leftJoin('applicant_bank_accounts as account', 'account.id', 'payments.bank_account_id')
    .select([
      'payments.reference',
      'payments.recorded_by_user_id',
      'payments.recorded_by_api_key_id',
      'account.version as account_version',
    ])
    .where('payments.application_id', '=', applicationId)
    .execute();
}

async function stateOf(applicationId: number): Promise<string> {
  const { state } = await db
    .selectFrom('applications')
    .select('state')
    .where('id', '=', applicationId)
    .executeTakeFirstOrThrow();
  return state;
}

describe('viewing the bank account', () => {
  it('shows the current one to an Admin, and writes down that it did', async () => {
    const scene = await createScene({ ibans: [OTHER_IBAN, IBAN] });
    const { admin, id, applicantId } = scene;

    const response = await viewAccount(admin.cookie, id);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      payee: { id: applicantId, name: 'Reading Trust' },
      bankAccount: {
        iban: IBAN,
        version: 2,
        savedAt: expect.stringMatching(/^\d{4}-.*Z$/) as string,
        savedBy: admin.name,
      },
    } satisfies PayeeBankAccount);
    expect(await historyOfApplication(db, id)).toEqual([
      { action: 'application.bank_account_viewed', actor_user_id: admin.id, changes: null },
    ]);
  });

  it('says so if nobody has entered one, and writes nothing down, as nothing was seen', async () => {
    const { admin, id, applicantId } = await createScene({ ibans: [] });
    expect((await viewAccount(admin.cookie, id)).body).toEqual({
      payee: { id: applicantId, name: 'Reading Trust' },
      bankAccount: null,
    });
    expect(await historyOfApplication(db, id)).toEqual([]);
  });

  it('is possible only while the application waits for its payment', async () => {
    const { admin, applicantId } = await createScene();
    for (const state of ['scored', 'declined', 'disbursed'] as const) {
      const { id } = await createTestApplication(db, admin.organisationId, state, {
        applicant_id: applicantId,
      });
      expect(refusalOf(await viewAccount(admin.cookie, id)), state).toBe('409 wrong_state');
      expect(await historyOfApplication(db, id)).toEqual([]);
    }
  });

  it('explains what to do if the account can no longer be decrypted', async () => {
    const { admin, id, applicantId } = await createScene();
    const { app: withOtherKey, log } = await createTestApp({
      config: { encryptionKeys: [{ id: 'new', key: Buffer.alloc(32, 'n') }] },
    });

    const response = await viewAccount(admin.cookie, id, withOtherKey);

    expect(refusalOf(response)).toBe('409 bank_account_unreadable');
    expect(log.entries()).toContainEqual(
      expect.objectContaining({
        msg: 'A bank account can no longer be decrypted',
        applicantId,
      }),
    );
    // Nobody saw anything.
    expect(await historyOfApplication(db, id)).toEqual([]);
  });
});

describe('recording a payment', () => {
  it('completes the application, and keeps the exact account that was paid', async () => {
    const scene = await createScene({ ibans: [OTHER_IBAN, IBAN] });
    const { admin, id } = scene;

    const response = await pay(scene, { reference: ' PAY-1042 ', bankAccountVersion: 2 });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      state: 'disbursed',
      version: 2,
      payment: { reference: 'PAY-1042', recordedBy: admin.name },
      actions: [],
    });
    expect(await savedPayments(id)).toEqual([
      {
        reference: 'PAY-1042',
        recorded_by_user_id: admin.id,
        recorded_by_api_key_id: null,
        account_version: 2,
      },
    ]);
    expect(await historyOfApplication(db, id)).toEqual([
      {
        action: 'application.status_changed',
        actor_user_id: admin.id,
        changes: {
          state: { from: 'awarded', to: 'disbursed' },
          paymentReference: { from: null, to: 'PAY-1042' },
        },
      },
    ]);
  });

  it('is refused if the bank account has changed since the Admin saw it', async () => {
    const changed = await createScene({ ibans: [IBAN, OTHER_IBAN] });
    const entered = await createScene();

    for (const [scene, bankAccountVersion] of [
      [changed, 1],
      [entered, null],
    ] as const) {
      const response = await pay(scene, { bankAccountVersion });
      expect(refusalOf(response)).toBe('409 bank_account_changed');
      expect(errorOf(response).details).toBeUndefined();
      expect(await stateOf(scene.id)).toBe('awarded');
      expect(await savedPayments(scene.id)).toEqual([]);
    }
    expect((await pay(changed, { bankAccountVersion: 2 })).status).toBe(200);
  });

  it('is possible without a bank account', async () => {
    const scene = await createScene({ ibans: [] });
    expect((await pay(scene, { bankAccountVersion: null })).status).toBe(200);
    expect(await savedPayments(scene.id)).toMatchObject([{ account_version: null }]);
  });

  it('needs an Awarded application, its newest version and a reference', async () => {
    const scene = await createScene();
    const { id } = await createTestApplication(db, scene.admin.organisationId, 'scored');

    expect(refusalOf(await pay({ ...scene, id }))).toBe('409 wrong_state');
    expect(refusalOf(await pay(scene, { version: 2 }))).toBe('409 stale_version');
    expect(fieldsOf(await pay(scene, { reference: ' ' }))).toEqual({
      reference: 'Enter the payment reference',
    });
  });
});

describe('recording a payment again', () => {
  it('returns the first result for the same reference, also after the account changed', async () => {
    const scene = await createScene();
    const first = await pay(scene);
    await saveAccount(scene, OTHER_IBAN, 2);

    const repeated = await pay(scene);

    expect(repeated.status).toBe(200);
    expect(repeated.body).toEqual(first.body);
    expect(await savedPayments(scene.id)).toMatchObject([{ account_version: 1 }]);
    expect(await historyOfApplication(db, scene.id)).toHaveLength(1);
  });

  it('is refused for another reference, which can differ in capitals only', async () => {
    const scene = await createScene();
    await pay(scene, { reference: 'PAY-1042' });

    for (const reference of ['PAY-1043', 'pay-1042']) {
      const response = await pay(scene, { reference, version: 2 });
      expect(refusalOf(response)).toBe('409 already_paid');
    }
    expect(await savedPayments(scene.id)).toMatchObject([{ reference: 'PAY-1042' }]);
  });

  it('saves one payment for two requests at the same moment in two copies of the API', async () => {
    const [first, second] = await createTwoTestApps();
    const admin = await signInNewUser(db, app, 'admin');

    // Several times, because the two could miss each other by chance.
    for (let round = 0; round < 3; round += 1) {
      const same = await createScene({ admin });
      const different = await createScene({ admin });

      const repeated = await Promise.all([pay(same, {}, first.app), pay(same, {}, second.app)]);
      const competing = await Promise.all([
        pay(different, { reference: 'PAY-1' }, first.app),
        pay(different, { reference: 'PAY-2' }, second.app),
      ]);

      expect(repeated.map(({ status }) => status)).toEqual([200, 200]);
      const [one, other] = repeated.map(({ body }) => (body as ApplicationDetail).payment);
      expect(one).toEqual(other);
      expect(competing.map(({ status }) => status).sort()).toEqual([200, 409]);
      for (const { id } of [same, different]) {
        expect(await savedPayments(id)).toHaveLength(1);
        expect(await historyOfApplication(db, id)).toHaveLength(1);
      }
    }
  });
});

describe('who may see the account and pay', () => {
  it('leaves out Officers, Reviewers, other organisations and Admins with a conflict', async () => {
    const scene = await createScene();
    const { id, applicantId } = scene;
    const { organisationId } = scene.admin;
    const officer = await signInNewUser(db, app, 'officer', organisationId);
    const reviewer = await signInNewUser(db, app, 'reviewer', organisationId);
    const stranger = await signInNewUser(db, app, 'admin');
    const partial = await signInNewUser(db, app, 'admin', organisationId);
    await createTestConflict(db, organisationId, { userId: partial.id, applicantId });

    for (const [person, refusal] of [
      [officer, '403 not_allowed'],
      [reviewer, '403 not_allowed'],
      [stranger, '404 not_found'],
      [partial, '404 not_found'],
    ] as const) {
      expect(refusalOf(await viewAccount(person.cookie, id))).toBe(refusal);
      expect(refusalOf(await pay({ admin: person, id }))).toBe(refusal);
    }
    expect(await stateOf(id)).toBe('awarded');
    expect(await historyOfApplication(db, id)).toEqual([]);
  });

  it('lets an API key pay, which never learns anything about the account', async () => {
    const { admin, id } = await createScene();
    const { organisationId } = admin;
    const payments = createPaymentsService({ db, encryption, logger: createMemoryLog().logger });
    const key = await createTestApiKey(db, 'read_write', organisationId);
    const actor: ApiKeyActor = {
      type: 'api_key',
      organisationId,
      apiKeyId: key.id,
      permissions: API_KEY_PERMISSIONS.read_write,
    };

    const paid = await payments.recordFromPartner(actor, id, 'PAY-7', 'request');

    expect(paid.payment).toMatchObject({ reference: 'PAY-7', recordedBy: key.name });
    expect(await savedPayments(id)).toEqual([
      {
        reference: 'PAY-7',
        recorded_by_user_id: null,
        recorded_by_api_key_id: actor.apiKeyId,
        account_version: null,
      },
    ]);
  });
});

it('shows the IBAN in the answer to viewing it, and nowhere else', async () => {
  const scene = await createScene();
  const { admin, id } = scene;
  const { app: target, log } = await createTestApp();

  const viewed = await viewAccount(admin.cookie, id, target);
  const answers = [
    await pay(scene, { bankAccountVersion: null }, target),
    await pay(scene, {}, target),
    await request(target).get(`/api/applications/${id}`).set('Cookie', admin.cookie),
  ];

  expect(viewed.text).toContain(IBAN);
  expect(answers.map(({ status }) => status)).toEqual([409, 200, 200]);
  const history = await historyOfOrganisation(db, admin.organisationId);
  expect(history).toHaveLength(2);
  expect(log.entries()).not.toEqual([]);
  for (const text of [
    ...answers.map((answer) => answer.text),
    JSON.stringify(history),
    JSON.stringify(log.entries()),
  ]) {
    // Not even a part of it, such as the last digits.
    expect(text).not.toContain(IBAN.slice(-6));
  }
});
