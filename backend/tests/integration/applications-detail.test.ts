import { once } from 'node:events';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { Readable } from 'node:stream';
import { setTimeout as wait } from 'node:timers/promises';
import type {
  ApplicationAction,
  ApplicationDetail,
  ApplicationState,
  ExtractedValues,
} from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { createMemoryStorage, type MemoryStorage } from '../support/memory-storage.js';
import {
  createTestApplication,
  insertTestApplicant,
  SAMPLE_PDF,
} from './support/application-factories.js';
import { openDatabase } from './support/resources.js';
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

function getApplication(cookie: string, id: number | string) {
  return request(app).get(`/api/applications/${id}`).set('Cookie', cookie);
}

function getDocument(cookie: string, id: number, from = app) {
  return request(from).get(`/api/applications/${id}/document`).set('Cookie', cookie);
}

/** Adds an application whose file is really in the storage. */
async function createStoredApplication(organisationId: number, filename = 'application.pdf') {
  const storageKey = `applications/${organisationId}/stored.pdf`;
  await storage.save(storageKey, SAMPLE_PDF, 'application/pdf');
  return createTestApplication(db, organisationId, 'submitted', {
    document: { storage_key: storageKey, original_filename: filename },
  });
}

describe('one application', () => {
  it('shows its values, what was read from the PDF, and the applicant', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const applicantId = await insertTestApplicant(db, organisationId, { name: 'Riverside Trust' });
    const { id: roundId } = await createTestRound(db, organisationId, { closesOn: '2026-11-30' });
    const notFound = { value: null, confidence: 0, sourceText: null, warning: null };
    const extracted: ExtractedValues = {
      applicantName: {
        value: 'Riverside',
        confidence: 0.9,
        sourceText: 'Name: Riverside',
        warning: null,
      },
      charityNumber: notFound,
      projectTitle: notFound,
      amountRequestedMinor: notFound,
      projectStartDate: notFound,
      durationMonths: notFound,
      contactEmail: notFound,
      programme: notFound,
    };
    const { id } = await createTestApplication(db, organisationId, 'eligibility', {
      round_id: roundId,
      received_at: new Date('2026-12-01T09:00:00.000Z'),
      applicant_id: applicantId,
      external_reference: 'PARTNER-7',
      late_accepted_at: new Date('2026-12-02T09:00:00.000Z'),
      late_accepted_reason: 'The post was late',
      document: { extracted_values: JSON.stringify(extracted) },
    });

    const response = await getApplication(cookie, id);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      id,
      version: 1,
      state: 'eligibility',
      isLate: true,
      roundClosesAt: '2026-11-30T17:00:00.000Z',
      lateAccepted: { at: '2026-12-02T09:00:00.000Z', reason: 'The post was late' },
      externalReference: 'PARTNER-7',
      applicantName: 'Test charity',
      charityNumber: '1234567',
      projectStartDate: '2027-04-01',
      durationMonths: 12,
      contactEmail: 'hello@charity.example',
      applicant: { id: applicantId, name: 'Riverside Trust', type: 'charity' },
      document: { filename: 'application.pdf', sizeBytes: SAMPLE_PDF.length },
      extracted,
      processingError: null,
    } satisfies Partial<ApplicationDetail>);
  });

  it('says why its PDF could not be read', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const { id } = await createTestApplication(db, organisationId, 'submitted', {
      processing_status: 'failed',
      document: { processing_error: 'This PDF is protected by a password' },
    });
    expect((await getApplication(cookie, id)).body).toMatchObject({
      processingStatus: 'failed',
      processingError: 'This PDF is protected by a password',
      extracted: null,
    });
  });
});

describe('the actions', () => {
  async function actionsFor(cookie: string, id: number) {
    return ((await getApplication(cookie, id)).body as ApplicationDetail).actions;
  }

  it('depend on the state, the person and who is responsible', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const { organisationId } = officer;
    const admin = await signInNewUser(db, app, 'admin', organisationId);
    const waiting = await createTestApplication(db, organisationId, 'submitted');
    const own = await createTestApplication(db, organisationId, 'eligibility', {
      assigned_officer_id: officer.id,
    });
    const ofSomeoneElse = await createTestApplication(db, organisationId, 'eligibility');

    expect(await actionsFor(officer.cookie, waiting.id)).toEqual(['pick_up']);
    expect(await actionsFor(officer.cookie, own.id)).toEqual(['edit', 'decline']);
    expect(await actionsFor(officer.cookie, ofSomeoneElse.id)).toEqual([]);
    expect(await actionsFor(admin.cookie, waiting.id)).toEqual(['pick_up', 'assign']);
    expect(await actionsFor(admin.cookie, ofSomeoneElse.id)).toEqual(['assign', 'edit', 'decline']);
  });

  it('wait until reading the PDF has ended', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    for (const processing_status of ['queued', 'processing'] as const) {
      const { id } = await createTestApplication(db, organisationId, 'submitted', {
        processing_status,
      });
      expect(await actionsFor(cookie, id)).toEqual([]);
    }
  });

  it('offer sending to review once nothing is missing for it', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const applicant_id = await insertTestApplicant(db, organisationId);
    const { id } = await createTestApplication(db, organisationId, 'eligibility', { applicant_id });
    expect(await actionsFor(cookie, id)).toContain('send_to_review');
  });

  it.each<[ApplicationState, ApplicationAction[]]>([
    ['in_review', []],
    ['scored', ['award', 'decline']],
    ['awarded', ['record_payment']],
    ['declined', []],
    ['disbursed', []],
  ])('for an Admin are, when it is %s: %o', async (state, expected) => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'admin');
    const { id } = await createTestApplication(db, organisationId, state);
    expect(await actionsFor(cookie, id)).toEqual(expected);
  });
});

describe('the document', () => {
  it('is shown in the browser under its own name', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const { id } = await createStoredApplication(organisationId, 'Café (final) 申請.pdf');

    const response = await getDocument(cookie, id);

    expect(response.status).toBe(200);
    expect(response.body).toEqual(SAMPLE_PDF);
    expect(response.headers).toMatchObject({
      'content-type': 'application/pdf',
      'content-length': String(SAMPLE_PDF.length),
      'x-content-type-options': 'nosniff',
      'content-disposition':
        'inline; filename="Caf_ (final) __.pdf"; ' +
        "filename*=UTF-8''Caf%C3%A9%20%28final%29%20%E7%94%B3%E8%AB%8B.pdf",
    });
  });

  it('is a server error if the storage cannot find it', async () => {
    const { organisationId, cookie } = await signInNewUser(db, app, 'officer');
    const { id } = await createTestApplication(db, organisationId);
    expect((await getDocument(cookie, id)).status).toBe(500);
  });

  it('is cut off, and not passed off as complete, if the storage fails halfway', async () => {
    const { organisationId, email } = await signInNewUser(db, app, 'officer');
    const { id } = await createStoredApplication(organisationId);
    const failing = await createTestApp({ storage: createStorageThatSends(failAfterFirstPart) });
    const cookie = await signIn(failing.app, email);

    await expect(getDocument(cookie, id, failing.app)).rejects.toMatchObject({
      code: 'ECONNRESET',
    });

    // The browser can notice the end before the server has written it down.
    await expect
      .poll(() => failing.log.entries())
      .toContainEqual(
        expect.objectContaining({
          msg: 'Unexpected error',
          err: expect.objectContaining({ message: 'The storage is gone' }) as unknown,
        }),
      );
  });

  it('stops being read when the browser goes away, without an error in the log', async () => {
    const { organisationId, email } = await signInNewUser(db, app, 'officer');
    const { id } = await createStoredApplication(organisationId);
    const content = Readable.from(endlessParts());
    const endless = await createTestApp({ storage: createStorageThatSends(() => content) });
    const cookie = await signIn(endless.app, email);

    await leaveDuringDownload(endless.app, `/api/applications/${id}/document`, cookie);

    await expect.poll(() => content.destroyed).toBe(true);
    // The route notices the end just after the file is closed.
    await wait(50);
    expect(endless.log.entries().map(({ msg }) => msg)).not.toContain('Unexpected error');
  });
});

describe('who may see an application', () => {
  it('leaves out other organisations, and people who may not see every application', async () => {
    const { organisationId } = await signInNewUser(db, app, 'officer');
    const { id } = await createStoredApplication(organisationId);
    const stranger = await signInNewUser(db, app, 'admin');
    const reviewer = await signInNewUser(db, app, 'reviewer', organisationId);

    for (const { cookie } of [stranger, reviewer]) {
      expect((await getApplication(cookie, id)).status).toBe(404);
      expect((await getDocument(cookie, id)).status).toBe(404);
    }
  });

  it('gives the same answer for an application that does not exist', async () => {
    const { cookie } = await signInNewUser(db, app, 'officer');
    for (const id of [999_999_999, 'abc']) {
      expect((await getApplication(cookie, id)).status).toBe(404);
    }
  });

  it('needs a signed-in user', async () => {
    const { organisationId } = await signInNewUser(db, app, 'officer');
    const { id } = await createStoredApplication(organisationId);
    expect((await getApplication('', id)).status).toBe(401);
    expect((await getDocument('', id)).status).toBe(401);
  });
});

/** A storage where opening any file gives this content, announced as 100 MB. */
function createStorageThatSends(open: () => Readable): MemoryStorage {
  return {
    ...createMemoryStorage(),
    open: () => Promise.resolve({ content: open(), sizeBytes: 100_000_000 }),
  };
}

function failAfterFirstPart(): Readable {
  return Readable.from(
    (function* () {
      yield Buffer.alloc(200_000);
      throw new Error('The storage is gone');
    })(),
  );
}

function* endlessParts() {
  for (;;) yield Buffer.alloc(50_000);
}

/** Starts a download and closes the connection when the first bytes have come in. */
async function leaveDuringDownload(from: Express, path: string, cookie: string): Promise<void> {
  const server = createServer(from).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('The server has no port');

  const socket = connect(address.port, address.address);
  socket.write(`GET ${path} HTTP/1.1\r\nHost: localhost\r\nCookie: ${cookie}\r\n\r\n`);
  await once(socket, 'data');
  socket.destroy();
  server.close();
}
