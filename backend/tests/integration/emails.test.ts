import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import type { ApplicationDetail, Role } from '@heron/shared';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { EmailJob } from '../../src/features/emails/queue-emails.js';
import { createEmailHandler } from '../../src/features/emails/send-email.js';
import type { Database } from '../../src/infrastructure/database.js';
import { createMailer, type EmailMessage } from '../../src/infrastructure/mailer.js';
import { processNextJob } from '../../src/jobs/process-job.js';
import { createMemoryLog } from '../support/memory-log.js';
import { createMemoryMailer } from '../support/memory-mailer.js';
import { createTestApplication, insertTestApplicant } from './support/application-factories.js';
import { createTestUser, deactivateTestUser } from './support/factories.js';
import { openOwnDatabase } from './support/resources.js';
import {
  createTestConflict,
  createTestReview,
  createWaitingApplication,
  nameTestReviewers,
  SAMPLE_SCORES,
} from './support/review-factories.js';
import { mailpitUrl, smtpUrl } from './support/settings.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

const APP_URL = 'https://grants.example';
const IBAN = 'GB29NWBK60161331926819';

/** Jobs have no organisation to keep tests apart, so this file has a database of its own. */
let db: Database;
let app: Express;

beforeAll(async () => {
  db = await openOwnDatabase('emails');
  ({ app } = await createTestApp({ db }));
});

afterEach(async () => {
  await db.deleteFrom('jobs').execute();
});

function send(cookie: string, method: 'post' | 'put' | 'patch', path: string, body: object = {}) {
  return request(app)[method](`/api${path}`).set('Cookie', cookie).send(body);
}

/** What is queued, as "type user", such as "review_needed 7". */
async function queuedEmails(): Promise<string[]> {
  return (await readJobs()).map(({ type, userId }) => `${type} ${userId}`).toSorted();
}

async function readJobs(): Promise<EmailJob[]> {
  const rows = await db
    .selectFrom('jobs')
    .select('payload')
    .where('queue', '=', 'email')
    .orderBy('id')
    .execute();
  return rows.map(({ payload }) => payload as EmailJob);
}

/** Sends everything that is queued, and returns the emails that came out of it. */
async function sendAll(): Promise<readonly EmailMessage[]> {
  const mailer = createMemoryMailer();
  const worker = {
    db,
    handlers: new Map([['email', createEmailHandler({ db, mailer, appUrl: APP_URL })]] as const),
    logger: createMemoryLog().logger,
    clock: () => new Date(Date.now() + 60_000),
    workerId: 'worker-1',
  };
  while (await processNextJob(worker, 'email'));
  expect(await readJobs()).toEqual([]);
  return mailer.sent;
}

/** An application in Eligibility that its Officer can send to review. */
async function createReadyApplication(role: Role = 'officer') {
  const sender = await signInNewUser(db, app, role);
  const { organisationId } = sender;
  const application = await createTestApplication(db, organisationId, 'eligibility', {
    applicant_id: await insertTestApplicant(db, organisationId, { name: 'Riverside Trust' }),
    assigned_officer_id: sender.id,
    project_title: 'Books & <b>boats</b>',
  });
  const sendToReview = () =>
    send(sender.cookie, 'post', `/applications/${application.id}/send-to-review`, { version: 1 });
  return { sender, organisationId, application, sendToReview };
}

/** An application that its only reviewer has just scored. */
async function scoreApplication() {
  const reviewer = await signInNewUser(db, app, 'reviewer');
  const { organisationId } = reviewer;
  const sender = await createTestUser(db, 'officer', organisationId);
  const application = await createWaitingApplication(db, organisationId, {
    sent_to_review_by: sender.id,
    required_reviews: 1,
    active_reviews: 1,
  });
  const reviewId = await createTestReview(db, application, reviewer.id);
  const response = await send(reviewer.cookie, 'put', `/reviews/${reviewId}`, SAMPLE_SCORES);
  expect(response.status).toBe(200);
  return { organisationId, sender, application };
}

describe('an application that needs a review', () => {
  it('is announced to everyone who can give one, and to nobody else', async () => {
    const { organisationId, application, sendToReview } = await createReadyApplication();
    const reviewer = await createTestUser(db, 'reviewer', organisationId);
    const gone = await createTestUser(db, 'reviewer', organisationId);
    await deactivateTestUser(db, gone.id);
    await createTestUser(db, 'admin', organisationId);
    await createTestUser(db, 'reviewer');

    expect((await sendToReview()).status).toBe(200);

    expect(await queuedEmails()).toEqual([`review_needed ${reviewer.id}`]);
    const [email] = await sendAll();
    expect(email).toMatchObject({
      to: { name: reviewer.name, address: reviewer.email },
      subject: 'Review needed: Books & <b>boats</b>',
    });
    expect(email?.text).toContain('by Riverside Trust: ');
    expect(email?.text).toContain(`${APP_URL}/reviews/${application.id}`);
    expect(email?.html).toContain('Books &amp; &lt;b&gt;boats&lt;/b&gt;');
  });

  it('is announced to all Admins if nobody can give one', async () => {
    const { organisationId, application, sendToReview } = await createReadyApplication();
    const admins = [
      await createTestUser(db, 'admin', organisationId),
      await createTestUser(db, 'admin', organisationId),
    ];

    await sendToReview();

    expect(await queuedEmails()).toEqual(admins.map(({ id }) => `reviewer_missing ${id}`));
    const [email] = await sendAll();
    expect(email?.subject).toBe('Nobody can review: Books & <b>boats</b>');
    expect(email?.text).toContain(`${APP_URL}/applications/${application.id}`);
  });

  it('is announced again when a conflict of interest opens a place', async () => {
    const reviewer = await signInNewUser(db, app, 'reviewer');
    const { organisationId } = reviewer;
    const colleague = await createTestUser(db, 'reviewer', organisationId);
    const applicantId = await insertTestApplicant(db, organisationId);
    const application = await createWaitingApplication(db, organisationId, {
      applicant_id: applicantId,
      active_reviews: 1,
    });
    await createTestReview(db, application, reviewer.id);

    const response = await send(reviewer.cookie, 'post', '/conflicts', { applicantId });

    expect(response.status).toBe(201);
    expect(await queuedEmails()).toEqual([`review_needed ${colleague.id}`]);
  });

  it('is announced again when a reviewer leaves', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const [leaver, colleague] = [
      await createTestUser(db, 'reviewer', organisationId),
      await createTestUser(db, 'reviewer', organisationId),
    ];
    const application = await createWaitingApplication(db, organisationId, { active_reviews: 1 });
    await createTestReview(db, application, leaver.id);

    const response = await send(admin.cookie, 'patch', `/users/${leaver.id}`, { active: false });

    expect(response.status).toBe(200);
    expect(await queuedEmails()).toEqual([`review_needed ${colleague.id}`]);
  });

  it('is announced only to the person who is added to its reviewers', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const named = await createTestUser(db, 'reviewer', organisationId);
    const added = await createTestUser(db, 'reviewer', organisationId);
    const application = await createWaitingApplication(db, organisationId, {
      review_group: 'users',
    });
    await nameTestReviewers(db, application, [named.id]);

    const path = `/applications/${application.id}/reviewers`;
    expect((await send(admin.cookie, 'post', path, { userId: added.id })).status).toBe(200);

    expect(await queuedEmails()).toEqual([`review_needed ${added.id}`]);
  });
});

describe('other emails', () => {
  it('tell the new reviewer that a review was moved to them', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const [before, after] = [
      await createTestUser(db, 'reviewer', organisationId),
      await createTestUser(db, 'reviewer', organisationId),
    ];
    const application = await createWaitingApplication(db, organisationId, { active_reviews: 1 });
    const reviewId = await createTestReview(db, application, before.id);

    const response = await send(admin.cookie, 'post', `/reviews/${reviewId}/move`, {
      reviewerId: after.id,
    });

    expect(response.status).toBe(200);
    expect(await queuedEmails()).toEqual([`review_moved ${after.id}`]);
    const [email] = await sendAll();
    expect(email?.subject).toBe('Your review is needed: A garden for everyone');
  });

  it('tell whoever sent an application to review that it is scored', async () => {
    const { sender, application } = await scoreApplication();

    expect(await queuedEmails()).toEqual([`application_scored ${sender.id}`]);
    const [email] = await sendAll();
    expect(email?.text).toContain('Its final score is 7.50 out of 10. An Admin can now decide');
    expect(email?.text).toContain(`${APP_URL}/applications/${application.id}`);
  });

  it('still tell them about the score if an Admin decides before the email is sent', async () => {
    const { organisationId, application } = await scoreApplication();
    const admin = await signInNewUser(db, app, 'admin', organisationId);
    const path = `/applications/${application.id}`;
    const response = await request(app).get(`/api${path}`).set('Cookie', admin.cookie);
    const { version } = response.body as ApplicationDetail;
    const decline = { version, reason: 'No budget left' };
    expect((await send(admin.cookie, 'post', `${path}/decline`, decline)).status).toBe(200);

    const [email] = await sendAll();
    expect(email?.text).toContain('Its final score is 7.50 out of 10.');
    expect(email?.text).not.toContain('An Admin can now decide');
  });

  it('tell every Admin about a bank account, without its number anywhere', async () => {
    const admin = await signInNewUser(db, app, 'admin');
    const { organisationId } = admin;
    const colleague = await createTestUser(db, 'admin', organisationId);
    await createTestUser(db, 'officer', organisationId);
    const applicantId = await insertTestApplicant(db, organisationId, { name: 'Riverside Trust' });

    const path = `/applicants/${applicantId}/bank-account`;
    expect((await send(admin.cookie, 'put', path, { iban: IBAN })).status).toBe(200);

    expect(await queuedEmails()).toEqual(
      [admin.id, colleague.id].map((id) => `bank_account_changed ${id}`),
    );
    const jobs = await readJobs();
    const emails = await sendAll();
    expect(emails).toHaveLength(2);
    expect(emails[0]?.subject).toBe('Bank account entered: Riverside Trust');
    expect(emails[0]?.text).toContain(`${admin.name} entered a bank account`);
    for (const text of [JSON.stringify(jobs), JSON.stringify(emails)]) {
      expect(text).not.toContain(IBAN.slice(-4));
    }
  });

  it('are not queued when the change is refused', async () => {
    const { sendToReview, organisationId } = await createReadyApplication();
    await createTestUser(db, 'reviewer', organisationId);
    await sendToReview();
    await db.deleteFrom('jobs').execute();

    expect((await sendToReview()).status).toBe(409);
    expect(await queuedEmails()).toEqual([]);
  });
});

describe('an email that waited', () => {
  it.each<[string, (scene: WaitingScene) => Promise<unknown>]>([
    ['the person has left', ({ reviewer }) => deactivateTestUser(db, reviewer.id)],
    [
      'the person has a conflict of interest now',
      ({ organisationId, reviewer, applicantId }) =>
        createTestConflict(db, organisationId, { userId: reviewer.id, applicantId }),
    ],
    [
      'all places are taken',
      ({ application }) =>
        db
          .updateTable('applications')
          .set({ active_reviews: 2 })
          .where('id', '=', application.id)
          .execute(),
    ],
  ])('is not sent any more if %s', async (_reason, happen) => {
    const scene = await createWaitingScene();
    await scene.sendToReview();
    expect(await queuedEmails()).toEqual([`review_needed ${scene.reviewer.id}`]);

    await happen(scene);

    expect(await sendAll()).toEqual([]);
  });

  async function createWaitingScene() {
    const scene = await createReadyApplication();
    const { applicant_id } = await db
      .selectFrom('applications')
      .select('applicant_id')
      .where('id', '=', scene.application.id)
      .executeTakeFirstOrThrow();
    return {
      ...scene,
      reviewer: await createTestUser(db, 'reviewer', scene.organisationId),
      applicantId: applicant_id!,
    };
  }
  type WaitingScene = Awaited<ReturnType<typeof createWaitingScene>>;
});

describe('the mailer', () => {
  it('hands an email to a real mail server', async () => {
    const mailer = createMailer({ smtpUrl, from: 'Heron Grants <no-reply@heron.example>' });
    const address = `${randomUUID()}@reviewer.example`;
    await mailer.send({
      to: { name: 'Zoë, Reviewer', address },
      subject: 'Review needed: Café',
      text: 'Plain text',
      html: '<p>Formatted text</p>',
    });

    const query = new URLSearchParams({ query: `to:${address}` }).toString();
    const search = await fetch(`${mailpitUrl}/api/v1/search?${query}`);
    const { messages } = (await search.json()) as { messages: { ID: string }[] };
    expect(messages).toHaveLength(1);
    const message = await fetch(`${mailpitUrl}/api/v1/message/${messages[0]?.ID}`);
    expect(await message.json()).toMatchObject({
      From: { Name: 'Heron Grants', Address: 'no-reply@heron.example' },
      To: [{ Name: 'Zoë, Reviewer', Address: address }],
      Subject: 'Review needed: Café',
      Text: expect.stringContaining('Plain text') as string,
      HTML: expect.stringContaining('<p>Formatted text</p>') as string,
    });
  });

  it('says why an email was refused, without the address that the server repeats', async () => {
    const server = createServer((socket) => {
      socket.write('220 ready\r\n');
      socket.on('data', (data) => {
        const command = data.toString();
        const isRecipient = command.startsWith('RCPT');
        socket.write(isRecipient ? `550 Unknown user ${command.trim()}\r\n` : '250 fine\r\n');
      });
      socket.on('error', () => undefined);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    const mailer = createMailer({ smtpUrl: `smtp://127.0.0.1:${port}`, from: 'us@heron.example' });

    const sending = mailer.send({
      to: { name: 'Zoë', address: 'zoe@reviewer.example' },
      subject: 'Review needed',
      text: '',
      html: '',
    });

    await expect(sending).rejects.toThrow(
      "The mail server didn't accept the email (EENVELOPE 550)",
    );
    server.close();
  });
});

describe('a comment that mentions someone', () => {
  /** An application in review, on which an Officer mentions two people. */
  async function mention(body: string) {
    const officer = await signInNewUser(db, app, 'officer');
    const { organisationId } = officer;
    const admin = await createTestUser(db, 'admin', organisationId);
    const reviewer = await createTestUser(db, 'reviewer', organisationId);
    const application = await createWaitingApplication(db, organisationId, {
      sent_to_review_by: officer.id,
      active_reviews: 1,
      project_title: 'Books & boats',
    });
    await createTestReview(db, application, reviewer.id, { scores: SAMPLE_SCORES });
    const response = await send(
      officer.cookie,
      'post',
      `/applications/${application.id}/comments`,
      {
        body,
        mentionedUserIds: [admin.id, reviewer.id, admin.id],
      },
    );
    expect(response.status).toBe(201);
    return { organisationId, officer, admin, reviewer, application };
  }

  it('is sent to everyone it mentions, with its text and a link they can open', async () => {
    const { officer, admin, reviewer, application } = await mention(
      'Is this <b>enough</b>?\n\nThanks',
    );
    expect(await queuedEmails()).toEqual(
      [`mentioned ${admin.id}`, `mentioned ${reviewer.id}`].toSorted(),
    );

    const sent = await sendAll();
    const emailTo = (address: string) => sent.find(({ to }) => to.address === address);
    expect(sent).toHaveLength(2);
    expect(emailTo(admin.email)?.subject).toBe(`${officer.name} mentioned you: Books & boats`);
    expect(emailTo(admin.email)?.text).toContain('Is this <b>enough</b>?\n\nThanks');
    expect(emailTo(admin.email)?.html).toContain('Is this &lt;b&gt;enough&lt;/b&gt;?');
    expect(emailTo(admin.email)?.text).toContain(`${APP_URL}/applications/${application.id}`);
    expect(emailTo(reviewer.email)?.text).toContain(`${APP_URL}/reviews/${application.id}`);
  });

  it('is not sent to someone who may not read it any more', async () => {
    const { organisationId, admin, reviewer, application } = await mention('Have a look');
    const applicantId = await insertTestApplicant(db, organisationId);
    await db
      .updateTable('applications')
      .set({ applicant_id: applicantId, review_group: 'admins' })
      .where('id', '=', application.id)
      .execute();
    // The reviewer has a conflict now, and the Admin could give a review.
    await createTestConflict(db, organisationId, { userId: reviewer.id, applicantId });

    expect(await queuedEmails()).toContain(`mentioned ${admin.id}`);
    expect(await sendAll()).toEqual([]);
  });
});
