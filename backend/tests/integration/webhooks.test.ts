import { once } from 'node:events';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import type {
  CreatedWebhook,
  HistoryEntry,
  LoggedDelivery,
  Page,
  Webhook,
  WebhookEvent,
} from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { changeState } from '../../src/features/applications/change-state.js';
import { createWebhookHandler } from '../../src/features/webhooks/deliver-webhook.js';
import { sendWebhook } from '../../src/features/webhooks/send-webhook.js';
import { webhookPayloadSchema } from '../../src/features/webhooks/webhook-payload.js';
import { isSignedWith } from '../../src/features/webhooks/webhook-signature.js';
import type { Database } from '../../src/infrastructure/database.js';
import { createEncryption } from '../../src/infrastructure/encryption.js';
import { withTransaction } from '../../src/infrastructure/transaction.js';
import {
  processNextJob,
  retryDelayMs,
  type JobWorkerDependencies,
} from '../../src/jobs/process-job.js';
import { createFakeClock } from '../support/fake-clock.js';
import { createMemoryLog } from '../support/memory-log.js';
import { createTestApplication } from './support/application-factories.js';
import { historyOfOrganisation } from './support/history.js';
import { openOwnDatabase } from './support/resources.js';
import { fieldsOf, refusalOf } from './support/responses.js';
import { createTestApp, signInNewUser, TEST_ENCRYPTION_KEYS } from './support/test-app.js';

const PARTNER_URL = 'https://partner.example/heron';
/** The receivers in these tests run on this computer, which real webhooks may not reach. */
const RECEIVER_HOST = '127.0.0.1';

/** Jobs have no organisation to keep tests apart, so this file has a database of its own. */
let db: Database;
let app: Express;

beforeAll(async () => {
  db = await openOwnDatabase('webhooks');
  ({ app } = await createTestApp({ db, config: { webhookAllowedHosts: [RECEIVER_HOST] } }));
});

const closers: (() => void)[] = [];

afterEach(async () => {
  for (const close of closers.splice(0)) close();
  await db.deleteFrom('jobs').execute();
});

function list(cookie: string) {
  return request(app).get('/api/webhooks').set('Cookie', cookie);
}

function create(cookie: string, input: object) {
  return request(app).post('/api/webhooks').set('Cookie', cookie).send(input);
}

function change(cookie: string, id: number, input: object) {
  return request(app).patch(`/api/webhooks/${id}`).set('Cookie', cookie).send(input);
}

function remove(cookie: string, id: number) {
  return request(app).delete(`/api/webhooks/${id}`).set('Cookie', cookie);
}

function log(cookie: string, id: number, query: object = {}) {
  return request(app).get(`/api/webhooks/${id}/deliveries`).query(query).set('Cookie', cookie);
}

function resend(cookie: string, id: number, deliveryId: number) {
  return request(app)
    .post(`/api/webhooks/${id}/deliveries/${deliveryId}/resend`)
    .set('Cookie', cookie);
}

/** An Admin with a webhook that asked for these events. */
async function createScene({
  url = PARTNER_URL,
  events = ['application.status_changed'],
}: { url?: string; events?: WebhookEvent[] } = {}) {
  const admin = await signInNewUser(db, app, 'admin');
  const response = await create(admin.cookie, { url, events });
  expect(response.status).toBe(201);
  return { admin, webhook: response.body as CreatedWebhook };
}
type Scene = Awaited<ReturnType<typeof createScene>>;

/** Awards an application, which queues its webhooks. */
async function award(
  { admin }: Pick<Scene, 'admin'>,
  externalReference = 'PARTNER-7',
): Promise<{ id: number }> {
  const application = await createTestApplication(db, admin.organisationId, 'scored', {
    external_reference: externalReference,
  });
  const response = await request(app)
    .post(`/api/applications/${application.id}/award`)
    .set('Cookie', admin.cookie)
    .send({ version: 1, amountMinor: 500_000 });
  expect(response.status).toBe(200);
  return application;
}

function deliveriesTo({ webhook }: Scene) {
  return db
    .selectFrom('webhook_deliveries')
    .selectAll()
    .where('endpoint_id', '=', webhook.id)
    .orderBy('id')
    .execute();
}

function queuedJobs() {
  return db
    .selectFrom('jobs')
    .select(['queue', 'payload'])
    .where('queue', '=', 'webhook')
    .execute();
}

interface ReceivedWebhook {
  headers: IncomingHttpHeaders;
  body: string;
}

/** Someone else's system: a real server that answers with these statuses, one after another. */
async function startReceiver(...statuses: number[]) {
  const received: ReceivedWebhook[] = [];
  const server = createServer((req, res) => {
    void text(req).then((body) => {
      received.push({ headers: req.headers, body });
      const status = statuses[received.length - 1] ?? 200;
      res.writeHead(status, { Location: `http://${RECEIVER_HOST}/elsewhere` }).end('Thank you');
    });
  });
  server.listen(0, RECEIVER_HOST);
  await once(server, 'listening');
  closers.push(() => server.close());
  const { port } = server.address() as AddressInfo;
  return { received, url: `http://${RECEIVER_HOST}:${port}/hook` };
}

/** A worker that sends webhooks, with a clock that the test moves. */
function createWorker() {
  // A little later than the database's clock, so that new jobs are already due.
  const time = createFakeClock(new Date(Date.now() + 60_000));
  const handler = createWebhookHandler({
    db,
    encryption: createEncryption(TEST_ENCRYPTION_KEYS),
    clock: time.clock,
    allowedHosts: [RECEIVER_HOST],
  });
  const dependencies: JobWorkerDependencies = {
    db,
    handlers: new Map([['webhook', handler]]),
    logger: createMemoryLog().logger,
    clock: time.clock,
    workerId: 'worker-1',
  };
  return { time, processNext: () => processNextJob(dependencies, 'webhook') };
}

describe('managing webhooks', () => {
  it('shows the secret once, and keeps it encrypted', async () => {
    const { admin, webhook } = await createScene({
      events: ['application.disbursed', 'application.awarded'],
    });

    const { secret, ...shown } = webhook;
    expect(secret).toMatch(/^whsec_[\w-]{43}$/);
    expect(shown).toEqual({
      id: webhook.id,
      url: PARTNER_URL,
      events: ['application.awarded', 'application.disbursed'],
      enabled: true,
      createdAt: expect.any(String) as string,
      lastDelivery: null,
    });
    expect((await list(admin.cookie)).body).toEqual([shown]);
    const row = await db
      .selectFrom('webhook_endpoints')
      .select('secret_encrypted')
      .where('id', '=', webhook.id)
      .executeTakeFirstOrThrow();
    expect(row.secret_encrypted.includes(secret)).toBe(false);
  });

  it('changes only what is given, and does nothing if it is the same already', async () => {
    const { admin, webhook } = await createScene();

    const changed = await change(admin.cookie, webhook.id, {
      url: PARTNER_URL,
      events: ['application.awarded'],
      enabled: false,
    });
    const repeated = await change(admin.cookie, webhook.id, { events: ['application.awarded'] });

    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({
      url: PARTNER_URL,
      events: ['application.awarded'],
      enabled: false,
    });
    expect(repeated.body).toEqual(changed.body);
    expect(await historyOfOrganisation(db, admin.organisationId)).toMatchObject([
      { action: 'webhook.created' },
      {
        action: 'webhook.updated',
        changes: {
          events: { from: ['application.status_changed'], to: ['application.awarded'] },
          enabled: { from: true, to: false },
        },
      },
    ]);
  });

  it('removes it for good, also when the request is repeated', async () => {
    const { admin, webhook } = await createScene();

    expect((await remove(admin.cookie, webhook.id)).status).toBe(204);
    expect((await remove(admin.cookie, webhook.id)).status).toBe(204);

    expect((await list(admin.cookie)).body).toEqual([]);
    expect(refusalOf(await change(admin.cookie, webhook.id, { enabled: true }))).toBe(
      '404 not_found',
    );
    const actions = (await historyOfOrganisation(db, admin.organisationId)).map((e) => e.action);
    expect(actions).toEqual(['webhook.created', 'webhook.deleted']);
  });

  it('is in the history by the host of its address, and without the secret', async () => {
    const { admin, webhook } = await createScene();

    const response = await request(app).get('/api/audit').set('Cookie', admin.cookie);

    const [entry] = (response.body as Page<HistoryEntry>).items;
    expect(entry).toMatchObject({
      action: 'webhook.created',
      subject: { type: 'webhook', id: webhook.id, name: 'partner.example' },
    });
    expect(JSON.stringify(response.body)).not.toContain(webhook.secret);
  });

  it.each([
    ['http://partner.example/hook', 'Enter an address that starts with https://'],
    [
      'https://169.254.169.254/latest/meta-data/',
      'This address leads to a private network, which webhooks may not reach',
    ],
    [
      'https://[::ffff:10.0.0.1]/',
      'This address leads to a private network, which webhooks may not reach',
    ],
  ])('refuses the address %s', async (url, message) => {
    const { admin, webhook } = await createScene();

    const created = await create(admin.cookie, { url, events: ['application.awarded'] });
    const changed = await change(admin.cookie, webhook.id, { url });

    for (const response of [created, changed]) {
      expect(response.status).toBe(422);
      expect(fieldsOf(response)).toEqual({ url: message });
    }
    expect((await list(admin.cookie)).body).toHaveLength(1);
  });

  it('is only for people who may manage webhooks', async () => {
    const { admin, webhook } = await createScene();
    const officer = await signInNewUser(db, app, 'officer', admin.organisationId);

    for (const response of [
      await list(officer.cookie),
      await create(officer.cookie, { url: PARTNER_URL, events: ['application.awarded'] }),
      await change(officer.cookie, webhook.id, { enabled: false }),
      await remove(officer.cookie, webhook.id),
    ]) {
      expect(refusalOf(response)).toBe('403 not_allowed');
    }
  });

  it('never reaches the webhooks of another organisation', async () => {
    const { admin, webhook } = await createScene();
    const stranger = await signInNewUser(db, app, 'admin');

    expect((await list(stranger.cookie)).body).toEqual([]);
    expect(refusalOf(await change(stranger.cookie, webhook.id, { enabled: false }))).toBe(
      '404 not_found',
    );
    await remove(stranger.cookie, webhook.id);
    expect((await list(admin.cookie)).body).toMatchObject([{ id: webhook.id, enabled: true }]);
  });
});

describe('a move of an application', () => {
  it('queues each event that a webhook asked for, with what is true at that moment', async () => {
    const scene = await createScene({
      events: ['application.status_changed', 'application.awarded'],
    });
    const { id } = await award(scene);

    const deliveries = await deliveriesTo(scene);

    const history = await db
      .selectFrom('audit_events')
      .select('created_at')
      .where('application_id', '=', id)
      .where('action', '=', 'application.status_changed')
      .executeTakeFirstOrThrow();
    const payloads = deliveries.map(({ payload }) => webhookPayloadSchema.parse(payload));
    expect(payloads.map(({ type }) => type).toSorted()).toEqual([
      'application.awarded',
      'application.status_changed',
    ]);
    for (const [index, payload] of payloads.entries()) {
      expect(payload).toEqual({
        id: deliveries[index]?.event_id,
        type: deliveries[index]?.event_type,
        occurred_at: history.created_at.toISOString(),
        data: {
          application_id: id,
          external_reference: 'PARTNER-7',
          version: 2,
          state: 'awarded',
          previous_state: 'scored',
          awarded_amount: { minor: 500_000, currency: 'GBP' },
        },
      });
    }
    expect(await queuedJobs()).toEqual(
      deliveries.map((delivery) => ({
        queue: 'webhook',
        payload: { organisationId: scene.admin.organisationId, deliveryId: delivery.id },
      })),
    );
  });

  it('tells nobody who is turned off, deleted, wants other events or is in another organisation', async () => {
    const scene = await createScene();
    const { cookie } = scene.admin;
    await change(cookie, scene.webhook.id, { enabled: false });
    const deleted = await create(cookie, {
      url: PARTNER_URL,
      events: ['application.status_changed'],
    });
    await remove(cookie, (deleted.body as Webhook).id);
    await create(cookie, { url: PARTNER_URL, events: ['application.disbursed'] });
    await createScene();

    await award(scene);

    expect(await queuedJobs()).toEqual([]);
  });

  it('queues nothing if it is undone', async () => {
    const scene = await createScene();
    const { admin } = scene;
    const { id } = await createTestApplication(db, admin.organisationId, 'submitted');
    const actor = {
      type: 'user',
      organisationId: admin.organisationId,
      userId: admin.id,
      role: 'admin',
      permissions: [],
    } as const;

    const failing = withTransaction(db, async (tx) => {
      const move = { to: 'eligibility', fields: { assignedOfficerId: admin.id } } as const;
      await changeState(tx, { id, state: 'submitted' }, move, { actor, requestId: 'request' });
      throw new Error('Something else failed');
    });

    await expect(failing).rejects.toThrow('Something else failed');
    expect(await deliveriesTo(scene)).toEqual([]);
    expect(await queuedJobs()).toEqual([]);
  });
});

describe('delivering a webhook', () => {
  it('sends what was queued, with a signature that the receiver can check', async () => {
    const receiver = await startReceiver(204);
    const scene = await createScene({ url: receiver.url });
    await award(scene);

    await createWorker().processNext();

    const [delivery] = await deliveriesTo(scene);
    const [webhook] = receiver.received;
    expect(receiver.received).toHaveLength(1);
    expect(JSON.parse(webhook!.body)).toEqual(delivery?.payload);
    expect(webhook?.headers).toMatchObject({
      'content-type': 'application/json',
      'heron-event-id': delivery?.event_id,
    });
    const signature = String(webhook?.headers['heron-signature']);
    expect(isSignedWith(scene.webhook.secret, webhook!.body, signature)).toBe(true);
    expect((await list(scene.admin.cookie)).body).toMatchObject([
      {
        lastDelivery: {
          event: 'application.status_changed',
          status: 'delivered',
          attempts: 1,
          statusCode: 204,
          error: null,
        },
      },
    ]);
    expect(await queuedJobs()).toEqual([]);
  });

  it('tries again later with the same event, until the receiver accepts it', async () => {
    const receiver = await startReceiver(500, 302, 200);
    const scene = await createScene({ url: receiver.url });
    await award(scene);
    const { time, processNext } = createWorker();

    await processNext();
    expect(await deliveriesTo(scene)).toMatchObject([
      {
        status: 'pending',
        attempts: 1,
        last_status_code: 500,
        last_error: 'It answered with status 500',
      },
    ]);
    time.advance(retryDelayMs(1));
    await processNext();
    expect(await deliveriesTo(scene)).toMatchObject([
      { status: 'pending', attempts: 2, last_status_code: 302 },
    ]);
    time.advance(retryDelayMs(2));
    await processNext();

    expect(await deliveriesTo(scene)).toMatchObject([
      { status: 'delivered', attempts: 3, last_status_code: 200, last_error: null },
    ]);
    const eventIds = receiver.received.map(({ headers }) => headers['heron-event-id']);
    expect(new Set(eventIds).size).toBe(1);
  });

  it('has failed after eight attempts over about a day', async () => {
    const receiver = await startReceiver(...Array.from({ length: 8 }, () => 503));
    const scene = await createScene({ url: receiver.url });
    await award(scene);
    const { time, processNext } = createWorker();
    const start = time.clock().getTime();

    for (let attempt = 1; await processNext(); attempt += 1) time.advance(retryDelayMs(attempt));

    expect(receiver.received).toHaveLength(8);
    expect(await deliveriesTo(scene)).toMatchObject([
      { status: 'failed', attempts: 8, last_error: 'It answered with status 503' },
    ]);
    const hours = (time.clock().getTime() - start - retryDelayMs(8)) / 3_600_000;
    expect(hours).toBeGreaterThan(20);
    expect(hours).toBeLessThan(36);
  });

  it('sends nothing to a webhook that was turned off meanwhile', async () => {
    const receiver = await startReceiver();
    const scene = await createScene({ url: receiver.url });
    await award(scene);
    await change(scene.admin.cookie, scene.webhook.id, { enabled: false });

    await createWorker().processNext();

    expect(receiver.received).toEqual([]);
    expect(await deliveriesTo(scene)).toMatchObject([{ status: 'failed', attempts: 0 }]);
    expect(await queuedJobs()).toEqual([]);
  });
});

describe('the log of a webhook', () => {
  it('has every delivery, the newest first and a page at a time', async () => {
    const scene = await createScene();
    const { admin, webhook } = scene;
    const applications = [
      await award(scene, 'FIRST'),
      await award(scene, 'SECOND'),
      await award(scene, 'THIRD'),
    ];

    const first = (await log(admin.cookie, webhook.id, { limit: 2 })).body as Page<LoggedDelivery>;
    const second = (await log(admin.cookie, webhook.id, { limit: 2, cursor: first.nextCursor }))
      .body as Page<LoggedDelivery>;

    expect(first.items).toHaveLength(2);
    expect(second.nextCursor).toBeNull();
    const logged = [...first.items, ...second.items];
    expect(logged.map(({ application }) => application.id)).toEqual(
      applications.map(({ id }) => id).toReversed(),
    );
    expect(logged[0]).toEqual({
      id: expect.any(Number) as number,
      event: 'application.status_changed',
      status: 'pending',
      attempts: 0,
      statusCode: null,
      error: null,
      createdAt: expect.any(String) as string,
      deliveredAt: null,
      application: { id: applications[2]?.id, name: expect.any(String) as string },
    });
  });

  it('is only for people who may manage webhooks, and only within their organisation', async () => {
    const scene = await createScene();
    await award(scene);
    const [delivery] = await deliveriesTo(scene);
    const officer = await signInNewUser(db, app, 'officer', scene.admin.organisationId);
    const other = await createScene();

    for (const [person, refusal] of [
      [officer, '403 not_allowed'],
      [other.admin, '404 not_found'],
    ] as const) {
      expect(refusalOf(await log(person.cookie, scene.webhook.id))).toBe(refusal);
      expect(refusalOf(await resend(person.cookie, scene.webhook.id, delivery!.id))).toBe(refusal);
    }
    // Their own webhook doesn't open the way to a delivery of someone else's.
    expect(refusalOf(await resend(other.admin.cookie, other.webhook.id, delivery!.id))).toBe(
      '404 not_found',
    );
  });
});

describe('sending a delivery again', () => {
  it('sends the same event once more after it was given up on', async () => {
    const receiver = await startReceiver(...Array.from({ length: 8 }, () => 503));
    const scene = await createScene({ url: receiver.url });
    const { admin, webhook } = scene;
    const application = await award(scene);
    const { time, processNext } = createWorker();
    for (let attempt = 1; await processNext(); attempt += 1) time.advance(retryDelayMs(attempt));
    const [failed] = await deliveriesTo(scene);

    const response = await resend(admin.cookie, webhook.id, failed!.id);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: failed?.id, status: 'pending', attempts: 0 });
    // The job that was given up on is replaced, so it no longer counts as a failure.
    expect(await queuedJobs()).toHaveLength(1);
    await processNext();
    expect(await deliveriesTo(scene)).toMatchObject([
      { id: failed?.id, status: 'delivered', attempts: 1, last_status_code: 200, last_error: null },
    ]);
    const [first, last] = [receiver.received[0], receiver.received.at(-1)];
    expect(receiver.received).toHaveLength(9);
    expect(last?.headers['heron-event-id']).toBe(first?.headers['heron-event-id']);
    expect(last?.body).toBe(first?.body);
    expect((await historyOfOrganisation(db, admin.organisationId)).at(-1)).toMatchObject({
      action: 'webhook.resent',
      actor_user_id: admin.id,
      entity_id: webhook.id,
      application_id: application.id,
      changes: { event: { from: null, to: 'application.status_changed' } },
    });
  });

  it('also sends what has arrived already, but nothing that is still waiting', async () => {
    const receiver = await startReceiver();
    const scene = await createScene({ url: receiver.url });
    const { admin, webhook } = scene;
    await award(scene);
    const [delivery] = await deliveriesTo(scene);
    const { processNext } = createWorker();

    expect(refusalOf(await resend(admin.cookie, webhook.id, delivery!.id))).toBe(
      '409 delivery_pending',
    );
    await processNext();
    // Two people press the button at the same moment.
    const answers = await Promise.all([
      resend(admin.cookie, webhook.id, delivery!.id),
      resend(admin.cookie, webhook.id, delivery!.id),
    ]);
    expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 409]);

    while (await processNext());
    expect(receiver.received).toHaveLength(2);
  });

  it('needs a webhook that is on', async () => {
    const scene = await createScene();
    const { admin, webhook } = scene;
    await award(scene);
    await change(admin.cookie, webhook.id, { enabled: false });
    await createWorker().processNext();
    const [delivery] = await deliveriesTo(scene);

    expect(refusalOf(await resend(admin.cookie, webhook.id, delivery!.id))).toBe('409 webhook_off');
    await remove(admin.cookie, webhook.id);
    expect(refusalOf(await resend(admin.cookie, webhook.id, delivery!.id))).toBe('404 not_found');
    expect(await queuedJobs()).toEqual([]);
  });
});

describe('sending a request', () => {
  const webhook = { eventId: 'event-1', body: '{}', secret: 'whsec_test' };
  const options = {
    clock: () => new Date(),
    allowedHosts: [RECEIVER_HOST],
    signal: new AbortController().signal,
  };

  it('refuses a name that leads to a private address', async () => {
    // Every computer knows this name, and it always leads to the computer itself.
    const url = 'https://localhost/hook';
    expect(await sendWebhook({ ...webhook, url }, options)).toEqual({
      statusCode: null,
      error: 'This address leads to a private network, which webhooks may not reach',
    });
  });

  it('gives up on a receiver that does not answer in time', async () => {
    const server = createServer(() => undefined);
    server.listen(0, RECEIVER_HOST);
    await once(server, 'listening');
    closers.push(() => {
      server.closeAllConnections();
      server.close();
    });
    const url = `http://${RECEIVER_HOST}:${(server.address() as AddressInfo).port}/`;

    expect(await sendWebhook({ ...webhook, url }, { ...options, timeLimitMs: 200 })).toEqual({
      statusCode: null,
      error: "It didn't answer within 0.2 seconds",
    });
  });

  it('does not wait for the end of an answer', async () => {
    const server = createServer((_req, res) => {
      res.writeHead(200).write('This never ends');
    });
    server.listen(0, RECEIVER_HOST);
    await once(server, 'listening');
    closers.push(() => server.close());
    const url = `http://${RECEIVER_HOST}:${(server.address() as AddressInfo).port}/`;

    const result = await sendWebhook({ ...webhook, url }, { ...options, timeLimitMs: 5_000 });
    expect(result).toEqual({ statusCode: 200, error: null });
  });
});
