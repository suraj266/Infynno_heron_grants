import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { LIVE_PATH, type LiveMessage, type LiveRequest, type Role } from '@heron/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { recordAudit } from '../../src/features/audit/record-audit.js';
import {
  announceChanges,
  createAnnouncer,
  listenToAnnouncements,
} from '../../src/features/live/announcements.js';
import { startLiveUpdates } from '../../src/features/live/live-updates.js';
import { createViewers } from '../../src/features/live/viewers.js';
import { systemClock } from '../../src/infrastructure/clock.js';
import type { Database } from '../../src/infrastructure/database.js';
import { withTransaction } from '../../src/infrastructure/transaction.js';
import { createServices } from '../../src/services.js';
import { createMemoryLog } from '../support/memory-log.js';
import { createMemoryStorage } from '../support/memory-storage.js';
import {
  createTestApplication,
  insertTestApplicant,
  type TestApplication,
} from './support/application-factories.js';
import { newKeyPrefix, openDatabase, openRedis } from './support/resources.js';
import { createTestApp, signInNewUser, startTestServer, TEST_CONFIG } from './support/test-app.js';

/** A page in a browser, as far as live updates are concerned. */
interface TestPage {
  messages: LiveMessage[];
  show: (applicationId: number | null) => void;
  /** The names in the last message about viewers. */
  viewers: () => string[] | undefined;
  close: () => void;
  /** The code with which the connection ended. */
  closed: Promise<number>;
}

const keyPrefix = newKeyPrefix();
let db: Database;
let app: Awaited<ReturnType<typeof createTestApp>>['app'];
/** Two copies of the API that share MySQL and Redis, like api-1 and api-2. */
let api1: Awaited<ReturnType<typeof startTestServer>>;
let api2: Awaited<ReturnType<typeof startTestServer>>;
const openPages: TestPage[] = [];

beforeAll(async () => {
  db = openDatabase();
  ({ app } = await createTestApp());
  [api1, api2] = await Promise.all([startTestServer(keyPrefix), startTestServer(keyPrefix)]);
});

beforeEach(() => {
  for (const page of openPages.splice(0)) page.close();
});

afterAll(() => Promise.all([api1.stop(), api2.stop()]));

function connect(origin: string, headers: Record<string, string>): WebSocket {
  return new WebSocket(origin.replace('http', 'ws') + LIVE_PATH, { headers });
}

async function openPage(origin: string, cookie: string): Promise<TestPage> {
  const socket = connect(origin, { Cookie: cookie });
  const messages: LiveMessage[] = [];
  socket.on('message', (data) =>
    messages.push(JSON.parse((data as Buffer).toString()) as LiveMessage),
  );
  const closed = once(socket, 'close').then(([code]) => code as number);
  await once(socket, 'open');

  const page: TestPage = {
    messages,
    show(applicationId) {
      const message: LiveRequest = { viewing: applicationId };
      socket.send(JSON.stringify(message));
    },
    viewers() {
      const last = messages.findLast((message) => message.type === 'viewers');
      return last?.viewers.map(({ name }) => name);
    },
    close: () => socket.close(),
    closed,
  };
  openPages.push(page);
  return page;
}

/** Opens a page that shows an application, and waits until the API knows. */
async function openApplication(
  origin: string,
  user: { id: number; cookie: string },
  { id }: Pick<TestApplication, 'id'>,
): Promise<TestPage> {
  const page = await openPage(origin, user.cookie);
  page.show(id);
  const viewers = createViewers(await openRedis(keyPrefix), systemClock, 1_000);
  await expect
    .poll(async () => (await viewers.list(id)).map((viewer) => viewer.id))
    .toContain(user.id);
  return page;
}

/** Picks an application up through one API copy, which is a change like any other. */
async function pickUp(origin: string, cookie: string, { id }: TestApplication): Promise<void> {
  const response = await fetch(`${origin}/api/applications/${id}/pick-up`, {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: 1 }),
  });
  expect(response.status).toBe(200);
}

/** Waits until a page has heard of a change, so that whatever came before it has arrived too. */
async function heardOfChange(page: TestPage): Promise<void> {
  await expect.poll(() => page.messages).toContainEqual({ type: 'list_changed' });
}

const changeOf = ({ id }: TestApplication): LiveMessage => ({
  type: 'application_changed',
  applicationId: id,
});

describe('a change through one API copy', () => {
  it('reaches the pages that are connected to the other', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const admin = await signInNewUser(db, app, 'admin', officer.organisationId);
    const application = await createTestApplication(db, officer.organisationId);
    const detail = await openApplication(api2.origin, admin, application);
    const list = await openPage(api2.origin, admin.cookie);

    await pickUp(api1.origin, officer.cookie, application);

    await heardOfChange(detail);
    expect(detail.messages).toContainEqual(changeOf(application));
    await heardOfChange(list);
    // The list isn't told which one it was.
    expect(list.messages).toEqual([{ type: 'list_changed' }]);
  });

  it('reaches the page that shows it, and none that has moved on', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const application = await createTestApplication(db, officer.organisationId);
    const next = await createTestApplication(db, officer.organisationId);
    const page = await openApplication(api1.origin, officer, application);
    page.show(next.id);
    page.show(null);
    const watcher = await openApplication(api1.origin, officer, application);
    await pickUp(api1.origin, officer.cookie, application);

    await heardOfChange(watcher);
    await heardOfChange(page);
    expect(watcher.messages).toContainEqual(changeOf(application));
    expect(page.messages).not.toContainEqual(changeOf(application));
  });

  it('is not heard of in another organisation', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const stranger = await signInNewUser(db, app, 'admin');
    const application = await createTestApplication(db, officer.organisationId);
    const own = await createTestApplication(db, stranger.organisationId);
    const page = await openPage(api2.origin, stranger.cookie);
    page.show(application.id);

    await pickUp(api1.origin, officer.cookie, application);
    expect(page.messages).toEqual([]);
    // Their own changes do arrive, so the page wasn't just slow.
    await pickUp(api1.origin, stranger.cookie, own);
    await heardOfChange(page);
    expect(page.messages).toEqual([{ type: 'list_changed' }]);
  });

  it('does not tell a Reviewer about an application that they may not see', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const reviewer = await signInNewUser(db, app, 'reviewer', officer.organisationId);
    const application = await createTestApplication(db, officer.organisationId);
    const page = await openPage(api2.origin, reviewer.cookie);
    page.show(application.id);
    const watcher = await openApplication(api1.origin, officer, application);

    await pickUp(api1.origin, officer.cookie, application);

    await heardOfChange(page);
    expect(page.messages).toEqual([{ type: 'list_changed' }]);
    // Nor does anyone else hear that the Reviewer tried.
    expect(watcher.viewers()).toBeUndefined();
  });

  it('by a worker is announced as well', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const { organisationId } = officer;
    const application = await createTestApplication(db, organisationId);
    const page = await openApplication(api1.origin, officer, application);
    const workerDb = openDatabase();
    announceChanges(workerDb, createAnnouncer(await openRedis(keyPrefix)));

    await withTransaction(workerDb, (tx) =>
      recordAudit(tx, {
        actor: { type: 'system', organisationId },
        requestId: null,
        action: 'application.read',
        entityType: 'application',
        entityId: application.id,
        applicationId: application.id,
      }),
    );

    await expect.poll(() => page.messages).toContainEqual(changeOf(application));
  });
});

describe('who is viewing', () => {
  it('is shown to the others who have the application open, across API copies', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const admin = await signInNewUser(db, app, 'admin', officer.organisationId);
    const application = await createTestApplication(db, officer.organisationId);

    const first = await openApplication(api1.origin, officer, application);
    const second = await openApplication(api2.origin, admin, application);
    await expect.poll(() => first.viewers()).toEqual([admin.name]);
    await expect.poll(() => second.viewers()).toEqual([officer.name]);

    second.close();
    await expect.poll(() => first.viewers()).toEqual([]);
  });

  it('counts someone with two tabs once, and never the person themselves', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const admin = await signInNewUser(db, app, 'admin', officer.organisationId);
    const application = await createTestApplication(db, officer.organisationId);
    const first = await openApplication(api1.origin, officer, application);
    const second = await openApplication(api2.origin, officer, application);
    const watcher = await openApplication(api1.origin, admin, application);

    await expect.poll(() => watcher.viewers()).toEqual([officer.name]);
    await expect.poll(() => second.viewers()).toEqual([admin.name]);
    // The other tab is still there.
    first.close();
    await first.closed;
    expect(watcher.viewers()).toEqual([officer.name]);
  });

  it('forgets a page that disappears without a word', async () => {
    let now = Date.now();
    const viewers = createViewers(await openRedis(), () => new Date(now), 10_000);
    const view = (pageId: string, id: number) => ({
      applicationId: 1,
      pageId,
      person: { id, name: `Person ${id}` },
    });
    await viewers.keep(view('closed laptop', 1));
    now += 9_000;
    await viewers.keep(view('open page', 2));
    expect((await viewers.list(1)).map(({ id }) => id)).toEqual([1, 2]);
    now += 2_000;
    expect((await viewers.list(1)).map(({ id }) => id)).toEqual([2]);
  });
});

describe('connecting', () => {
  async function statusFor(headers: Record<string, string>, path = ''): Promise<number> {
    const socket = connect(api1.origin + path, headers);
    const [, response] = (await once(socket, 'unexpected-response')) as [
      unknown,
      { statusCode: number; destroy: () => void },
    ];
    response.destroy();
    return response.statusCode;
  }

  it('needs a session, and a page of our own', async () => {
    const { cookie } = await signInNewUser(db, app, 'admin');
    expect(await statusFor({})).toBe(401);
    expect(await statusFor({ Cookie: 'heron_session=made-up' })).toBe(401);
    expect(await statusFor({ Cookie: cookie, Origin: 'https://evil.example' })).toBe(403);
    expect(await statusFor({ Cookie: cookie }, '/elsewhere')).toBe(404);

    const socket = connect(api1.origin, { Cookie: cookie, Origin: api1.origin });
    await once(socket, 'open');
    socket.close();
  });

  it('survives messages that make no sense', async () => {
    const officer = await signInNewUser(db, app, 'officer');
    const application = await createTestApplication(db, officer.organisationId);
    const socket = connect(api1.origin, { Cookie: officer.cookie });
    await once(socket, 'open');
    for (const text of ['', 'not JSON', '{"viewing":"1"}', '[]']) socket.send(text);
    const changed = once(socket, 'message');
    await pickUp(api1.origin, officer.cookie, application);
    expect(String((await changed)[0])).toBe('{"type":"list_changed"}');
    socket.close();
  });
});

describe('while a page is open', () => {
  const HEARTBEAT_MS = 100;

  /** An API copy that checks its connections often. */
  async function startImpatientServer() {
    const redis = await openRedis(keyPrefix);
    const server = createServer();
    const dependencies = {
      config: TEST_CONFIG,
      db: openDatabase(),
      redis,
      storage: createMemoryStorage(),
      logger: createMemoryLog().logger,
      clock: systemClock,
    };
    const { auth } = createServices(dependencies);
    const live = startLiveUpdates({ ...dependencies, server, auth, heartbeatMs: HEARTBEAT_MS });
    server.listen(0);
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    return {
      origin: `http://127.0.0.1:${port}`,
      async stop() {
        await live.stop();
        server.close();
      },
    };
  }

  it('hears regularly that the connection still works, and stays a viewer', async () => {
    const api = await startImpatientServer();
    const officer = await signInNewUser(db, app, 'officer');
    const admin = await signInNewUser(db, app, 'admin', officer.organisationId);
    const application = await createTestApplication(db, officer.organisationId);
    const page = await openApplication(api.origin, officer, application);
    const watcher = await openApplication(api1.origin, admin, application);

    const signs = () => page.messages.filter(({ type }) => type === 'alive').length;
    await expect.poll(signs).toBeGreaterThan(5);

    await expect.poll(() => watcher.viewers()).toEqual([officer.name]);
    await api.stop();
    await expect.poll(() => watcher.viewers()).toEqual([]);
  });

  it('is cut off once its session has ended', async () => {
    const api = await startImpatientServer();
    const { cookie } = await signInNewUser(db, app, 'officer');
    const page = await openPage(api.origin, cookie);
    await fetch(`${api1.origin}/api/session`, { method: 'DELETE', headers: { Cookie: cookie } });
    expect(await page.closed).toBe(1008);
    await api.stop();
  });

  it.each<Role>(['reviewer', 'admin'])(
    'no longer shows a %s an application that a conflict hides',
    async (role) => {
      const api = await startImpatientServer();
      const officer = await signInNewUser(db, app, 'officer');
      const { organisationId } = officer;
      const person = await signInNewUser(db, app, role, organisationId);
      const applicantId = await insertTestApplicant(db, organisationId);
      const application = await createTestApplication(db, organisationId, 'in_review', {
        applicant_id: applicantId,
        active_reviews: 0,
      });
      const page = await openApplication(api.origin, person, application);
      const watcher = await openApplication(api1.origin, officer, application);
      await expect.poll(() => watcher.viewers()).toEqual([person.name]);

      await fetch(`${api1.origin}/api/conflicts`, {
        method: 'POST',
        headers: { Cookie: person.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicantId }),
      });

      await expect.poll(() => page.messages).toContainEqual(changeOf(application));
      await expect.poll(() => watcher.viewers()).toEqual([]);
      await api.stop();
    },
  );
});

it('sends every page to another copy when its own stops', async () => {
  const api = await startTestServer(keyPrefix);
  const { cookie } = await signInNewUser(db, app, 'officer');
  const page = await openPage(api.origin, cookie);
  const startedAt = Date.now();
  await api.stop();
  expect(await page.closed).toBe(1001);
  expect(Date.now() - startedAt).toBeLessThan(2_000);
});

it('says so when announcements may have been missed', async () => {
  const redis = await openRedis();
  const heard: unknown[] = [];
  let gaps = 0;
  const stop = listenToAnnouncements(redis, {
    onAnnouncement: (announcement) => heard.push(announcement),
    onGap: () => (gaps += 1),
  });
  const announcement = { type: 'changed', organisationId: 1, applicationId: 2 } as const;
  const hears = async () => {
    createAnnouncer(redis)(announcement);
    await expect.poll(() => heard.length).toBeGreaterThan(0);
    expect(heard.splice(0)[0]).toEqual(announcement);
  };
  const isListening = async () => (await redis.pubsub('NUMSUB', channel))[1] === 1;
  const channel = `${redis.options.keyPrefix}live`;

  await expect.poll(isListening).toBe(true);
  await hears();
  expect(gaps).toBe(0);

  // The connection breaks, as when Redis restarts.
  const clients = String(await redis.call('CLIENT', 'LIST', 'TYPE', 'pubsub'));
  const own = clients.split('\n').find((line) => line.includes(`name=${channel} `));
  await redis.call('CLIENT', 'KILL', 'ID', /id=(\d+)/.exec(own ?? '')?.[1] ?? 'not found');
  await expect.poll(() => gaps).toBe(1);
  await hears();
  stop();
});
