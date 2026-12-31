import { createHash } from 'node:crypto';
import { MAX_UPLOAD_BYTES, type ApplicationDetail } from '@heron/shared';
import type { Express } from 'express';
import { sql } from 'kysely';
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { createMemoryStorage, type MemoryStorage } from '../support/memory-storage.js';
import { SAMPLE_PDF } from './support/application-factories.js';
import type { TestUser } from './support/factories.js';
import { historyOfApplication } from './support/history.js';
import { openDatabase } from './support/resources.js';
import { errorOf } from './support/responses.js';
import { createTestRound } from './support/round-factories.js';
import { createTestApp, signIn, signInNewUser } from './support/test-app.js';

let db: Database;
let app: Express;
let storage: MemoryStorage;

beforeAll(async () => {
  db = openDatabase();
  storage = createMemoryStorage();
  ({ app } = await createTestApp({ storage }));
});

interface Uploader {
  user: TestUser;
  cookie: string;
  roundId: number;
}

/** Signs in someone of a new organisation that has one open round. */
async function signInUploader(role: TestUser['role'] = 'officer'): Promise<Uploader> {
  const { cookie, ...user } = await signInNewUser(db, app, role);
  const { id: roundId } = await createTestRound(db, user.organisationId);
  return { user, cookie, roundId };
}

function upload(
  { cookie, roundId }: Pick<Uploader, 'cookie' | 'roundId'>,
  content: Buffer = SAMPLE_PDF,
  options: { filename: string; contentType?: string } = { filename: 'application.pdf' },
  to = app,
) {
  return request(to)
    .post('/api/applications')
    .set('Cookie', cookie)
    .field('roundId', String(roundId))
    .attach('file', content, options);
}

/** Sends a form that ends in the middle, which is noticed only when it is read. */
function postBrokenForm(cookie: string) {
  return request(app)
    .post('/api/applications')
    .set('Cookie', cookie)
    .set('Content-Type', 'multipart/form-data; boundary=x')
    .send('--x');
}

function filesOf({ user }: Uploader): string[] {
  const folder = `applications/${user.organisationId}/`;
  return [...storage.files.keys()].filter((key) => key.startsWith(folder));
}

function countApplications({ user }: Uploader) {
  return db
    .selectFrom('applications')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('org_id', '=', user.organisationId)
    .executeTakeFirstOrThrow();
}

/** A PDF of exactly this size. */
function pdfOfSize(bytes: number): Buffer {
  return Buffer.concat([SAMPLE_PDF, Buffer.alloc(bytes - SAMPLE_PDF.length)]);
}

describe('uploading an application', () => {
  it('creates a Submitted application that waits to be read', async () => {
    const uploader = await signInUploader();
    const before = Date.now();

    const response = await upload(uploader);

    expect(response.status).toBe(201);
    const application = response.body as ApplicationDetail;
    expect(application).toMatchObject({
      state: 'submitted',
      processingStatus: 'queued',
      version: 1,
      round: { id: uploader.roundId, name: 'Test round', currency: 'GBP' },
      isLate: false,
      assignedOfficer: null,
      applicantName: null,
      extracted: null,
      document: { filename: 'application.pdf', sizeBytes: SAMPLE_PDF.length },
      actions: [],
    });
    // The database's clock is another one than ours, so this can't be exact.
    expect(Math.abs(Date.parse(application.receivedAt) - before)).toBeLessThan(60_000);
  });

  it('stores the file, and leaves the history and a job for the worker', async () => {
    const uploader = await signInUploader();
    const { organisationId } = uploader.user;

    const { id } = (await upload(uploader)).body as ApplicationDetail;

    const document = await db
      .selectFrom('application_documents')
      .select(['storage_key', 'sha256'])
      .where('application_id', '=', id)
      .executeTakeFirstOrThrow();
    expect(filesOf(uploader)).toEqual([document.storage_key]);
    expect(storage.files.get(document.storage_key)).toEqual(SAMPLE_PDF);
    expect(document.sha256).toEqual(createHash('sha256').update(SAMPLE_PDF).digest());

    expect(await historyOfApplication(db, id)).toEqual([
      {
        action: 'application.uploaded',
        actor_user_id: uploader.user.id,
        changes: {
          roundId: { from: null, to: uploader.roundId },
          filename: { from: null, to: 'application.pdf' },
        },
      },
    ]);

    const jobs = await db
      .selectFrom('jobs')
      .select(['queue', 'payload', 'max_attempts'])
      .where(sql`payload->'$.applicationId'`, '=', id)
      .execute();
    expect(jobs).toEqual([
      { queue: 'extraction', payload: { organisationId, applicationId: id }, max_attempts: 5 },
    ]);
  });

  it('is accepted in a closed round, but late', async () => {
    const uploader = await signInUploader();
    const { id: roundId } = await createTestRound(db, uploader.user.organisationId, {
      closesOn: '2026-01-31',
    });

    const response = await upload({ ...uploader, roundId });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ isLate: true, state: 'submitted' });
  });
});

describe('the file name', () => {
  it('keeps every character', async () => {
    const filename = 'Förderantrag "Café" 申請 🌳.pdf';
    const response = await upload(await signInUploader(), SAMPLE_PDF, { filename });
    expect((response.body as ApplicationDetail).document.filename).toBe(filename);
  });

  it('is cut at 255 whole characters', async () => {
    const response = await upload(await signInUploader(), SAMPLE_PDF, {
      filename: '🌳'.repeat(300),
    });
    expect((response.body as ApplicationDetail).document.filename).toBe('🌳'.repeat(255));
  });
});

describe('what counts as a PDF', () => {
  it('is decided by the content, not by the name or type', async () => {
    const uploader = await signInUploader();

    const disguised = await upload(uploader, Buffer.from('MZ this is a program'), {
      filename: 'application.pdf',
      contentType: 'application/pdf',
    });
    expect(disguised.status).toBe(415);
    expect(errorOf(disguised).code).toBe('not_a_pdf');
    expect(filesOf(uploader)).toEqual([]);

    const unusual = await upload(uploader, SAMPLE_PDF, {
      filename: 'scan',
      contentType: 'application/octet-stream',
    });
    expect(unusual.status).toBe(201);
  });

  it('allows a few bytes before the signature, as PDF readers do', async () => {
    const uploader = await signInUploader();
    const withPrefix = (bytes: number) => Buffer.concat([Buffer.alloc(bytes, ' '), SAMPLE_PDF]);
    expect((await upload(uploader, withPrefix(100))).status).toBe(201);
    expect((await upload(uploader, withPrefix(2_000))).status).toBe(415);
  });
});

describe('the size of the file', () => {
  it('can be exactly 10 MB, and not one byte more', async () => {
    const uploader = await signInUploader();
    expect((await upload(uploader, pdfOfSize(MAX_UPLOAD_BYTES))).status).toBe(201);

    const response = await upload(uploader, pdfOfSize(MAX_UPLOAD_BYTES + 1));

    expect(response.status).toBe(413);
    expect(errorOf(response)).toMatchObject({
      code: 'file_too_large',
      message: 'This file is larger than 10 MB, which is the most we accept',
    });
    expect(filesOf(uploader)).toHaveLength(1);
  });
});

describe('an incomplete form', () => {
  it('is refused with a message at the field', async () => {
    const uploader = await signInUploader();
    const form = () => request(app).post('/api/applications').set('Cookie', uploader.cookie);

    const withoutFile = await form().field('roundId', String(uploader.roundId));
    expect(withoutFile.status).toBe(422);
    expect(errorOf(withoutFile).details?.fields).toEqual({ file: 'Choose a PDF file' });

    const emptyFile = await upload(uploader, Buffer.alloc(0));
    expect(emptyFile.status).toBe(422);
    expect(errorOf(emptyFile).details?.fields).toEqual({ file: 'This file is empty' });

    const withoutRound = await form().attach('file', SAMPLE_PDF, 'application.pdf');
    expect(withoutRound.status).toBe(422);
    expect(errorOf(withoutRound).details?.fields).toEqual({ roundId: 'Choose a round' });

    const twoFiles = await upload(uploader).attach('file', SAMPLE_PDF, 'second.pdf');
    expect(twoFiles.status).toBe(422);
    expect(errorOf(twoFiles).details?.fields).toHaveProperty('file');
  });

  it('is refused when it is not a form at all', async () => {
    const { cookie } = await signInUploader();

    const json = request(app).post('/api/applications').set('Cookie', cookie);
    expect((await json.send({ roundId: 1 })).status).toBe(422);
    const broken = await postBrokenForm(cookie);
    expect(broken.status).toBe(400);
    expect(errorOf(broken).code).toBe('malformed_request');
  });
});

describe('the round', () => {
  it('must exist in the own organisation', async () => {
    const uploader = await signInUploader();
    const { roundId: roundOfStranger } = await signInUploader();

    for (const roundId of [roundOfStranger, 999_999_999]) {
      const response = await upload({ ...uploader, roundId });
      expect(response.status).toBe(422);
      expect(errorOf(response).details?.fields).toEqual({
        roundId: 'Choose a round from the list',
      });
    }
    expect(filesOf(uploader)).toEqual([]);
    expect(await countApplications(uploader)).toEqual({ count: 0 });
  });
});

describe('who may upload', () => {
  it('is checked before the file is read', async () => {
    const { cookie } = await signInUploader('reviewer');
    const response = await postBrokenForm(cookie);
    expect(response.status).toBe(403);
    expect(errorOf(response).code).toBe('not_allowed');
  });

  it('leaves out people who are not signed in', async () => {
    const { roundId } = await signInUploader();
    expect((await upload({ cookie: '', roundId })).status).toBe(401);
  });
});

describe('when the application cannot be saved', () => {
  /** An app whose round disappears while the file is being stored, so that saving fails. */
  async function createFailingApp(remove: MemoryStorage['remove'], uploader: Uploader) {
    const failing = await createTestApp({
      storage: {
        ...storage,
        remove,
        async save(key, content, contentType) {
          await storage.save(key, content, contentType);
          await db.deleteFrom('funding_rounds').where('id', '=', uploader.roundId).execute();
        },
      },
    });
    return { ...failing, cookie: await signIn(failing.app, uploader.user.email) };
  }

  /** A database whose connection breaks whenever a transaction is about to be committed. */
  function createBreakingDatabase(): Database {
    const breaking = openDatabase();
    const transaction = breaking.transaction();
    const execute = transaction.execute.bind(transaction);
    vi.spyOn(transaction, 'execute').mockImplementation((work) =>
      execute(async (tx) => {
        await work(tx);
        throw new Error('The connection was lost');
      }),
    );
    vi.spyOn(breaking, 'transaction').mockReturnValue(transaction);
    return breaking;
  }

  it('removes the file again', async () => {
    const uploader = await signInUploader();
    const { app: failingApp, cookie } = await createFailingApp(
      (key) => storage.remove(key),
      uploader,
    );

    const response = await upload({ ...uploader, cookie }, SAMPLE_PDF, undefined, failingApp);

    expect(response.status).toBe(500);
    expect(filesOf(uploader)).toEqual([]);
    expect(await countApplications(uploader)).toEqual({ count: 0 });
  });

  it('keeps the file if nobody knows whether the commit worked', async () => {
    const uploader = await signInUploader();
    const { app: failingApp } = await createTestApp({ db: createBreakingDatabase(), storage });

    const response = await upload(uploader, SAMPLE_PDF, undefined, failingApp);

    expect(response.status).toBe(500);
    expect(filesOf(uploader)).toHaveLength(1);
  });

  it('logs a file that stays behind, and still reports the first error', async () => {
    const uploader = await signInUploader();
    const {
      app: failingApp,
      cookie,
      log,
    } = await createFailingApp(() => Promise.reject(new Error('The storage is down')), uploader);

    const response = await upload({ ...uploader, cookie }, SAMPLE_PDF, undefined, failingApp);

    expect(response.status).toBe(500);
    const [storageKey] = filesOf(uploader);
    expect(log.entries()).toContainEqual(
      expect.objectContaining({ msg: 'An unused file remains', storageKey }),
    );
  });
});
