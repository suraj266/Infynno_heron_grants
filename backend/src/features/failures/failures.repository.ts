/**
 * SQL for finding failures where they happened: at the application, the delivery or the export, and
 * for emails among the jobs that were given up on. Each kind has one query that says what counts
 * as a failure, used for the list and for the number.
 */
import {
  APPLICATION_FIELDS,
  type ApplicationField,
  type EmailFailure,
  type ExportFailure,
  type FailureCounts,
  type NamedRecord,
  type PdfFailure,
  type WebhookFailure,
} from '@heron/shared';
import { sql, type RawBuilder } from 'kysely';
import type { Database } from '../../infrastructure/database.js';
import { isVisibleTo } from '../applications/application-access.js';
import { actorOf, can, type Actor } from '../auth/permissions.js';
import { emailJobSchema, type EmailJob } from '../emails/queue-emails.js';
import { findUsers } from '../users/users.repository.js';

/** Which part of a list of failures to read. */
export interface FailureRange {
  /** Continue after the failure with this id, so with older ones. */
  afterId?: number;
  limit: number;
  /** Exports are only there for some days. */
  now: Date;
}

/** Applications whose PDF couldn't be read, and that still wait for their values. */
export async function listPdfFailures(
  db: Database,
  actor: Actor,
  { afterId, limit }: FailureRange,
): Promise<PdfFailure[]> {
  let query = selectPdfFailures(db, actor);
  if (afterId !== undefined) query = query.where('applications.id', '<', afterId);
  const rows = await query
    .innerJoin('application_documents as document', (join) =>
      join
        .onRef('document.org_id', '=', 'applications.org_id')
        .onRef('document.application_id', '=', 'applications.id'),
    )
    .select([
      'applications.id',
      'applications.received_at',
      'document.original_filename',
      'document.processing_error',
    ])
    .orderBy('applications.id', 'desc')
    .limit(limit)
    .execute();
  return rows.map((row) => ({
    kind: 'pdf',
    id: row.id,
    startedAt: row.received_at.toISOString(),
    error: row.processing_error,
    application: { id: row.id, name: row.original_filename },
  }));
}

/** With a value entered, someone has begun to do by hand what reading would have done. */
function selectPdfFailures(db: Database, actor: Actor) {
  return db
    .selectFrom('applications')
    .where(isVisibleTo(actor))
    .where('applications.state', '=', 'submitted')
    .where('applications.processing_status', '=', 'failed')
    .where((eb) => eb.and(APPLICATION_FIELDS.map((field) => eb(VALUE_COLUMNS[field], 'is', null))));
}

const VALUE_COLUMNS = {
  applicantName: 'applications.applicant_name',
  charityNumber: 'applications.charity_number',
  projectTitle: 'applications.project_title',
  amountRequestedMinor: 'applications.amount_requested_minor',
  projectStartDate: 'applications.project_start_date',
  durationMonths: 'applications.duration_months',
  contactEmail: 'applications.contact_email',
  programme: 'applications.programme',
} as const satisfies Record<ApplicationField, string>;

/** Emails that couldn't be sent. Those about an application that this person may not see are left out. */
export async function listEmailFailures(
  db: Database,
  actor: Actor,
  { afterId, limit }: FailureRange,
): Promise<EmailFailure[]> {
  let query = selectEmailFailures(db, actor);
  if (afterId !== undefined) query = query.where('jobs.id', '<', afterId);
  const rows = await query
    .innerJoin('users as recipient', (join) =>
      join
        .on('recipient.org_id', '=', actor.organisationId)
        .on('recipient.id', '=', idInPayload('userId')),
    )
    .leftJoin('application_documents as document', (join) =>
      join
        .onRef('document.org_id', '=', 'applications.org_id')
        .onRef('document.application_id', '=', 'applications.id'),
    )
    .leftJoin('applicants as applicant', (join) =>
      join
        .on('applicant.org_id', '=', actor.organisationId)
        .on('applicant.id', '=', idInPayload('applicantId')),
    )
    .select([
      'jobs.id',
      'jobs.payload',
      'jobs.created_at',
      'jobs.last_error',
      'recipient.id as recipient_id',
      'recipient.name as recipient_name',
      'applications.id as application_id',
      'applicant.id as applicant_id',
      'applicant.name as applicant_name',
    ])
    .select(({ fn }) =>
      fn
        .coalesce('applications.project_title', 'document.original_filename')
        .as('application_name'),
    )
    .orderBy('jobs.id', 'desc')
    .limit(limit)
    .execute();
  return rows.map((row) => ({
    kind: 'email',
    id: row.id,
    startedAt: row.created_at.toISOString(),
    error: row.last_error,
    type: emailJobSchema.parse(row.payload).type,
    recipient: { id: row.recipient_id, name: row.recipient_name },
    application: toNamedRecord(row.application_id, row.application_name),
    applicant: toNamedRecord(row.applicant_id, row.applicant_name),
  }));
}

/**
 * Jobs belong to no organisation, so this looks through the dead emails of all. An email is tried
 * for about a day before it is one of them, so there are never many.
 */
function selectEmailFailures(db: Database, actor: Actor) {
  return db
    .selectFrom('jobs')
    .leftJoin('applications', (join) =>
      join
        .on('applications.org_id', '=', actor.organisationId)
        .on('applications.id', '=', idInPayload('applicationId')),
    )
    .where('jobs.queue', '=', 'email')
    .where('jobs.status', '=', 'dead')
    .where(idInPayload('organisationId'), '=', actor.organisationId)
    .where((eb) => eb.or([eb(idInPayload('applicationId'), 'is', null), isVisibleTo(actor)]));
}

/** An id that an email job has, or NULL if that kind of email has none. */
function idInPayload(field: IdField<EmailJob>): RawBuilder<number | null> {
  return sql`JSON_VALUE(jobs.payload, ${sql.lit(`$.${field}`)} RETURNING UNSIGNED)`;
}

/** The ids that at least one kind of email has. */
type IdField<Job> = Job extends unknown ? Extract<keyof Job, `${string}Id`> : never;

/** What couldn't be sent to a webhook that is still there. */
export async function listWebhookFailures(
  db: Database,
  actor: Actor,
  { afterId, limit }: FailureRange,
): Promise<WebhookFailure[]> {
  let query = selectWebhookFailures(db, actor);
  if (afterId !== undefined) query = query.where('delivery.id', '<', afterId);
  const rows = await query
    .innerJoin('application_documents as document', (join) =>
      join
        .onRef('document.org_id', '=', 'applications.org_id')
        .onRef('document.application_id', '=', 'applications.id'),
    )
    .select([
      'delivery.id',
      'delivery.event_type',
      'delivery.created_at',
      'delivery.last_error',
      'endpoint.url',
      'applications.id as application_id',
    ])
    .select(({ fn }) =>
      fn
        .coalesce('applications.project_title', 'document.original_filename')
        .as('application_name'),
    )
    .orderBy('delivery.id', 'desc')
    .limit(limit)
    .execute();
  return rows.map((row) => ({
    kind: 'webhook',
    id: row.id,
    startedAt: row.created_at.toISOString(),
    error: row.last_error,
    event: row.event_type,
    url: row.url,
    application: { id: row.application_id, name: row.application_name },
  }));
}

/** The webhook that a failed delivery was for. Undefined if it isn't among the failures. */
export async function findWebhookOfFailure(
  db: Database,
  actor: Actor,
  deliveryId: number,
): Promise<number | undefined> {
  const row = await selectWebhookFailures(db, actor)
    .select('endpoint.id')
    .where('delivery.id', '=', deliveryId)
    .executeTakeFirst();
  return row?.id;
}

function selectWebhookFailures(db: Database, actor: Actor) {
  return db
    .selectFrom('webhook_deliveries as delivery')
    .innerJoin('webhook_endpoints as endpoint', (join) =>
      join
        .onRef('endpoint.org_id', '=', 'delivery.org_id')
        .onRef('endpoint.id', '=', 'delivery.endpoint_id'),
    )
    .innerJoin('applications', (join) =>
      join
        .onRef('applications.org_id', '=', 'delivery.org_id')
        .onRef('applications.id', '=', 'delivery.application_id'),
    )
    .where('delivery.org_id', '=', actor.organisationId)
    .where('delivery.status', '=', 'failed')
    .where('endpoint.deleted_at', 'is', null)
    .where(isVisibleTo(actor));
}

/** Files that couldn't be written, for anyone in the organisation. */
export async function listExportFailures(
  db: Database,
  actor: Actor,
  { afterId, limit, now }: FailureRange,
): Promise<ExportFailure[]> {
  const { organisationId } = actor;
  let query = selectExportFailures(db, actor, now);
  if (afterId !== undefined) query = query.where('exports.id', '<', afterId);
  const rows = await query
    .select(['exports.id', 'exports.requested_by_user_id', 'exports.created_at'])
    .orderBy('exports.id', 'desc')
    .limit(limit)
    .execute();

  const requesters = new Map<number, NamedRecord & { error: string | null }>();
  const userIds = [...new Set(rows.map((row) => row.requested_by_user_id))];
  for (const user of await findUsers(db, organisationId, userIds)) {
    const { id, name } = user;
    requesters.set(id, { id, name, error: findExportProblem(organisationId, user) ?? null });
  }
  return rows.flatMap((row) => {
    const requester = requesters.get(row.requested_by_user_id);
    if (!requester) return [];
    const { error, ...requestedBy } = requester;
    const startedAt = row.created_at.toISOString();
    return [{ kind: 'export' as const, id: row.id, startedAt, error, requestedBy }];
  });
}

/** Why no file can be written for this person any more, or undefined if one can. */
export function findExportProblem(
  organisationId: number,
  user: Awaited<ReturnType<typeof findUsers>>[number],
): string | undefined {
  const isAllowed = can(actorOf(organisationId, user), 'applications.export');
  if (user.deactivatedAt === null && isAllowed) return undefined;
  return 'The person who asked for it may not export applications any more';
}

function selectExportFailures(db: Database, { organisationId }: Actor, now: Date) {
  return db
    .selectFrom('exports')
    .where('exports.org_id', '=', organisationId)
    .where('exports.status', '=', 'failed')
    .where('exports.expires_at', '>', now);
}

const COUNT = sql<number>`COUNT(*)`.as('count');

/** How many failures there are of each kind. */
export async function countFailures(db: Database, actor: Actor, now: Date): Promise<FailureCounts> {
  const [pdf, email, webhook, exports] = await Promise.all([
    selectPdfFailures(db, actor).select(COUNT).executeTakeFirstOrThrow(),
    selectEmailFailures(db, actor).select(COUNT).executeTakeFirstOrThrow(),
    selectWebhookFailures(db, actor).select(COUNT).executeTakeFirstOrThrow(),
    selectExportFailures(db, actor, now).select(COUNT).executeTakeFirstOrThrow(),
  ]);
  return {
    pdf: pdf.count,
    email: email.count,
    webhook: webhook.count,
    export: exports.count,
  };
}

function toNamedRecord(id: number | null, name: string | null): NamedRecord | null {
  return id !== null && name !== null ? { id, name } : null;
}
