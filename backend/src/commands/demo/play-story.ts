/**
 * Makes the story of a demo organisation happen: every step goes through the same services as a
 * click in the web app, one after the other, as if it were that day. So the demo can't contain
 * anything that the app itself would refuse, and it has a complete history.
 */
import { randomUUID } from 'node:crypto';
import {
  API_KEY_PERMISSIONS,
  ROLE_PERMISSIONS,
  type ApplicationDetail,
  type CreateRuleInput,
  type Role,
} from '@heron/shared';
import { sql } from 'kysely';
import { DateTime } from 'luxon';
import {
  createApplicantsService,
  type ApplicantsService,
} from '../../features/applicants/applicants.service.js';
import {
  createApplicationsService,
  type ApplicationsService,
} from '../../features/applications/applications.service.js';
import {
  createDecisionsService,
  type DecisionsService,
} from '../../features/applications/decisions.service.js';
import {
  createPaymentsService,
  type PaymentsService,
} from '../../features/applications/payments.service.js';
import type { ApiKeyActor, UserActor } from '../../features/auth/permissions.js';
import {
  createConflictsService,
  type ConflictsService,
} from '../../features/conflicts/conflicts.service.js';
import { createExtractionHandler } from '../../features/extraction/extraction.service.js';
import {
  createReviewsService,
  type ReviewsService,
} from '../../features/reviews/reviews.service.js';
import { createRoundsService, type RoundsService } from '../../features/rounds/rounds.service.js';
import { createRulesService, type RulesService } from '../../features/rules/rules.service.js';
import type { Database } from '../../infrastructure/database.js';
import type { Encryption } from '../../infrastructure/encryption.js';
import type { FileStorage } from '../../infrastructure/file-storage.js';
import type { Logger } from '../../infrastructure/logger.js';
import type { JobHandler } from '../../jobs/process-job.js';
import { createApplicationPdf } from './application-pdf.js';
import type { DemoApplicant, DemoApplication, DemoRule, DemoStory } from './story.js';

export interface PlayStoryDependencies {
  /** With a single connection: what it believes about the time only applies to that one. */
  db: Database;
  storage: FileStorage;
  encryption: Encryption;
  logger: Logger;
}

/** The organisation that the story is about, with its people by the first part of their email. */
export interface StoryStage {
  organisationId: number;
  timezone: string;
  currency: string;
  people: ReadonlyMap<string, { userId: number; role: Role }>;
  /** The key of the partner system that sends some of the applications. */
  apiKeyId: number;
}

/** Something that happens at one moment of the story. */
interface Step {
  at: DateTime;
  run: () => Promise<unknown>;
}

/** When everything is prepared, before the first application comes in. */
const PREPARED_DAYS_AGO = 60;

const MINOR_PER_MAJOR = 100;

/** Plays a whole story, in the order in which things happened. */
export async function playStory(
  dependencies: PlayStoryDependencies,
  stage: StoryStage,
  story: DemoStory,
): Promise<void> {
  const { db } = dependencies;
  const steps = createSteps(dependencies, stage, story).sort(
    (first, second) => first.at.toMillis() - second.at.toMillis(),
  );
  for (const { at, run } of steps) {
    if (at > DateTime.now()) throw new Error(`The demo reaches into the future: ${at.toISO()}`);
    await setDatabaseTime(db, at);
    await run();
  }
  await sql`SET timestamp = DEFAULT`.execute(db);
}

/**
 * Puts empty temporary tables in front of the real ones, for this connection only. The services
 * queue their emails and webhooks there, and nobody is told about things that never happened.
 */
export async function silence(db: Database): Promise<void> {
  for (const table of ['jobs', 'webhook_endpoints']) {
    const copy = sql.table(`hidden_${table}`);
    await sql`CREATE TEMPORARY TABLE ${copy} LIKE ${sql.table(table)}`.execute(db);
    await sql`ALTER TABLE ${copy} RENAME TO ${sql.table(table)}`.execute(db);
  }
}

/** From now on, MySQL uses this as the current time, but only on this connection. */
async function setDatabaseTime(db: Database, time: DateTime): Promise<void> {
  await sql`SET timestamp = ${time.toSeconds()}`.execute(db);
}

function createSteps(
  { db, storage, encryption, logger }: PlayStoryDependencies,
  stage: StoryStage,
  story: DemoStory,
): Step[] {
  const { organisationId, timezone, currency, people, apiKeyId } = stage;
  const today = DateTime.now().setZone(timezone).startOf('day');
  const steps: Step[] = [];
  const applicantIds = new Map<string, number>();
  const roundIds = new Map<string, number>();
  const partner: ApiKeyActor = {
    type: 'api_key',
    organisationId,
    apiKeyId,
    permissions: API_KEY_PERMISSIONS.read_write,
  };
  let now = today;

  const services: {
    applicants: ApplicantsService;
    applications: ApplicationsService;
    conflicts: ConflictsService;
    decisions: DecisionsService;
    payments: PaymentsService;
    reviews: ReviewsService;
    rounds: RoundsService;
    rules: RulesService;
    reading: JobHandler;
  } = {
    applicants: createApplicantsService({ db, encryption, logger }),
    applications: createApplicationsService({ db, storage, logger }),
    conflicts: createConflictsService(db),
    decisions: createDecisionsService(db),
    payments: createPaymentsService({ db, encryption, logger }),
    reviews: createReviewsService(db),
    rounds: createRoundsService(db, () => now.toJSDate()),
    rules: createRulesService(db),
    reading: createExtractionHandler({ db, storage, clock: () => now.toJSDate() }),
  };

  /** Adds a step on a day before today, such as 5 days ago at 14:30 in the organisation's time. */
  function onDay(daysAgo: number, time: string, run: Step['run']): void {
    const [hour = 0, minute = 0, second = 0] = time.split(':').map(Number);
    const at = today.minus({ days: daysAgo }).set({ hour, minute, second });
    steps.push({
      at,
      run: () => {
        now = at;
        return run();
      },
    });
  }

  function actorFor(person: string): UserActor {
    const { userId, role } = getFrom(people, person);
    return { type: 'user', organisationId, userId, role, permissions: ROLE_PERMISSIONS[role] };
  }

  function prepareApplicant({ name, type, iban }: DemoApplicant): void {
    onDay(PREPARED_DAYS_AGO, '10:00', async () => {
      const applicant = await services.applicants.create(
        actorFor('officer1'),
        { name, type },
        randomUUID(),
      );
      applicantIds.set(name, applicant.id);
      if (iban !== undefined) {
        const officer = actorFor('officer2');
        await services.applicants.saveBankAccount(officer, applicant.id, { iban }, randomUUID());
      }
    });
  }

  function prepareRule({ name, enabled = true, condition, outcome }: DemoRule): void {
    onDay(PREPARED_DAYS_AGO, '09:30', () =>
      services.rules.create(
        actorFor('admin1'),
        {
          name,
          enabled,
          matchMode: 'all',
          conditions: [condition],
          outcome: toOutcomeInput(outcome),
        },
        randomUUID(),
      ),
    );
  }

  function toOutcomeInput(outcome: DemoRule['outcome']): CreateRuleInput['outcome'] {
    if (outcome.type === 'decline') return outcome;
    const { people: named = [], ...plan } = outcome;
    return { ...plan, userIds: named.map((person) => getFrom(people, person).userId) };
  }

  /** Everything that happens to one application, on the days after it came in. */
  function tellApplication(application: DemoApplication): void {
    const { receivedDaysAgo, externalReference, officer, reviews = [] } = application;
    const { award, declined, paid } = application;
    /** As the last step left it. Every service returns it, with the version for the next one. */
    let detail: ApplicationDetail;

    onDay(receivedDaysAgo, '09:12', async () => {
      const applicant = findByName(story.applicants, application.applicant);
      detail = await services.applications.upload(
        externalReference === undefined ? actorFor(officer ?? 'officer1') : partner,
        {
          externalReference,
          roundId: getFrom(roundIds, application.round),
          filename: `${application.title}.pdf`,
          content: await createApplicationPdf(application.layout, {
            applicant: applicant.name,
            charityNumber: applicant.charityNumber,
            title: application.title,
            amountMinor: application.amount * MINOR_PER_MAJOR,
            currency,
            startsOn: startOf(application),
            months: application.months,
            email: applicant.email,
            summary: application.summary,
          }),
        },
        randomUUID(),
      );
    });
    onDay(receivedDaysAgo, '09:12:04', () =>
      services.reading.run(
        {
          id: 0,
          queue: 'extraction',
          payload: { organisationId, applicationId: detail.id },
          attempt: 1,
          maxAttempts: 1,
          workerId: 'seed',
        },
        AbortSignal.timeout(60_000),
      ),
    );
    if (officer === undefined) return;

    const inCharge = actorFor(officer);
    const admin = actorFor('admin1');
    onDay(receivedDaysAgo - 1, '10:05', async () => {
      const { version } = await services.applications.get(inCharge, detail.id);
      detail = await services.applications.pickUp(inCharge, detail.id, { version }, randomUUID());
    });
    if (application.lateAccepted !== undefined) {
      const reason = application.lateAccepted;
      onDay(receivedDaysAgo - 1, '10:20', async () => {
        const input = { version: detail.version, reason };
        detail = await services.decisions.acceptLate(admin, detail.id, input, randomUUID());
      });
    }
    if (application.isSent) {
      onDay(receivedDaysAgo - 1, '10:40', async () => {
        await checkValues(inCharge);
        const input = { version: detail.version };
        detail = await services.decisions.sendToReview(inCharge, detail.id, input, randomUUID());
      });
    }

    reviews.forEach(({ by, scores }, index) => {
      const reviewer = actorFor(by);
      const minute = String(15 * index).padStart(2, '0');
      onDay(receivedDaysAgo - 2, `11:${minute}`, async () => {
        detail = await services.reviews.take(reviewer, detail.id, randomUUID());
      });
      if (!scores) return;
      const [impact, feasibility, valueForMoney] = scores;
      onDay(receivedDaysAgo - 3, `15:${minute}`, async () => {
        const { reviews: all } = await services.applications.get(reviewer, detail.id);
        const own = all.find((review) => review.reviewer.id === reviewer.userId);
        if (!own) throw new Error(`${by} has no review of "${application.title}"`);
        const input = { impact, feasibility, valueForMoney };
        detail = await services.reviews.submit(reviewer, own.id, input, randomUUID());
      });
    });

    if (declined !== undefined) {
      // Once an application has been reviewed, only an Admin can decline it.
      const decider = application.isSent ? admin : inCharge;
      onDay(receivedDaysAgo - 5, '14:10', async () => {
        const input = { version: detail.version, reason: declined };
        detail = await services.decisions.decline(decider, detail.id, input, randomUUID());
      });
    }
    if (award !== undefined) {
      onDay(receivedDaysAgo - 6, '14:30', async () => {
        const input = { version: detail.version, amountMinor: award * MINOR_PER_MAJOR };
        detail = await services.decisions.award(admin, detail.id, input, randomUUID());
      });
    }
    if (paid !== undefined) {
      onDay(receivedDaysAgo - 9, '11:20', async () => {
        const input = { version: detail.version, reference: paid, bankAccountVersion: 1 };
        detail = await (externalReference === undefined
          ? services.payments.record(admin, detail.id, input, randomUUID())
          : services.payments.recordFromPartner(partner, detail.id, paid, randomUUID()));
      });
    }

    /** The Officer compares the values with the PDF, corrects them, and links the applicant. */
    async function checkValues(actor: UserActor): Promise<void> {
      const { name, charityNumber, email } = findByName(story.applicants, application.applicant);
      const input = {
        version: detail.version,
        applicantId: getFrom(applicantIds, name),
        applicantName: name,
        charityNumber: charityNumber ?? null,
        projectTitle: application.title,
        amountRequestedMinor: application.amount * MINOR_PER_MAJOR,
        projectStartDate: startOf(application),
        durationMonths: application.months,
        contactEmail: email,
        programme: application.programme,
      };
      detail = await services.applications.update(actor, detail.id, input, randomUUID());
    }
  }

  /** Projects start on the first of a month, some time after they were decided. */
  function startOf({ receivedDaysAgo }: DemoApplication): string {
    const start = today.minus({ days: receivedDaysAgo }).plus({ months: 4 }).startOf('month');
    return start.toFormat('yyyy-MM-dd');
  }

  story.applicants.forEach(prepareApplicant);
  story.rules.forEach(prepareRule);
  for (const { name, budget, closesInDays } of story.rounds) {
    onDay(PREPARED_DAYS_AGO, '09:15', async () => {
      const closesOn = today.plus({ days: closesInDays }).toFormat('yyyy-MM-dd');
      const input = { name, budgetMinor: budget * MINOR_PER_MAJOR, closesOn };
      const round = await services.rounds.create(actorFor('admin1'), input, randomUUID());
      roundIds.set(name, round.id);
    });
  }
  for (const { reviewer, applicant, daysAgo } of story.conflicts) {
    onDay(daysAgo, '16:45', () => {
      const input = { applicantId: getFrom(applicantIds, applicant) };
      return services.conflicts.declare(actorFor(reviewer), input, randomUUID());
    });
  }
  story.applications.forEach(tellApplication);
  return steps;
}

function getFrom<Value>(map: ReadonlyMap<string, Value>, name: string): Value {
  const value = map.get(name);
  if (value === undefined) throw new Error(`The demo has no "${name}"`);
  return value;
}

function findByName<Item extends { name: string }>(items: readonly Item[], name: string): Item {
  const item = items.find((candidate) => candidate.name === name);
  if (!item) throw new Error(`The demo has no "${name}"`);
  return item;
}
