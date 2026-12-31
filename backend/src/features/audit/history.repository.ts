/**
 * SQL for reading the history (docs/decisions/017-audit-history.md). What someone may not know is
 * left out by the query itself, so that pages stay full and nothing depends on a later step.
 */
import {
  AUDIT_ACTIONS,
  type AuditAction,
  type AuditEntityType,
  type HistoryEntry,
  type NamedRecord,
} from '@heron/shared';
import {
  expressionBuilder,
  sql,
  type Expression,
  type InferResult,
  type RawBuilder,
  type SqlBool,
} from 'kysely';
import type { Database } from '../../infrastructure/database.js';
import type { Tables } from '../../infrastructure/database-tables.js';
import { readInOrder } from '../../infrastructure/query-hints.js';
import { isVisibleTo } from '../applications/application-access.js';
import type { UserActor } from '../auth/permissions.js';
import { couldStillReview, personWith } from '../reviews/review-eligibility.js';

type Changes = HistoryEntry['changes'];

/** An entry as it was written: the changes still have ids, and the subject has no name yet. */
export interface StoredEntry extends Omit<HistoryEntry, 'subject'> {
  entityType: AuditEntityType;
  entityId: number;
  /** For an entry about a review: whose review it is. */
  reviewerId: number | null;
  organisationName: string;
}

/** Which part of the organisation's history to read. */
interface HistoryRange {
  entityType?: AuditEntityType;
  /** Continue after the entry with this id, so with older ones. */
  afterId?: number;
  limit: number;
}

/**
 * What this person may know of everything that happened in their organisation, newest first.
 *
 * MySQL has to be told to use the index by kind of record. Left to itself, it goes back through the
 * whole history, and that takes seconds if the last entries of a kind are far back.
 */
export async function listEntries(
  db: Database,
  actor: UserActor,
  { entityType, afterId, limit }: HistoryRange,
): Promise<StoredEntry[]> {
  let query = selectEntries(db, actor).modifyFront(
    entityType ? readInOrder('INDEX(audit_events ix_audit_type)') : readInOrder(),
  );
  if (entityType) query = query.where('audit_events.entity_type', '=', entityType);
  if (afterId !== undefined) query = query.where('audit_events.id', '<', afterId);
  const rows = await query.orderBy('audit_events.id', 'desc').limit(limit).execute();
  return rows.map(toStoredEntry);
}

/** What this person may know of one application's history, oldest first. */
export async function listApplicationEntries(
  db: Database,
  actor: UserActor,
  applicationId: number,
  actions?: readonly AuditAction[],
): Promise<StoredEntry[]> {
  let query = selectEntries(db, actor).where('audit_events.application_id', '=', applicationId);
  if (actions) query = query.where('audit_events.action', 'in', actions);
  const rows = await query.orderBy('audit_events.id').execute();
  return rows.map(toStoredEntry);
}

const eb = expressionBuilder<Tables, 'audit_events' | 'applications'>();

/** Everything that happens to a review. */
const REVIEW_EVENTS = AUDIT_ACTIONS.filter((action) => action.startsWith('review.'));

/**
 * An entry about an application is only for those who may see that application. Someone who could
 * still review it gets no entry about its reviews, because those have the scores.
 */
function isReadableBy(actor: UserActor): Expression<SqlBool> {
  return eb.or([
    eb('audit_events.application_id', 'is', null),
    eb.and([
      isVisibleTo(actor),
      eb.or([
        eb('audit_events.action', 'not in', REVIEW_EVENTS),
        eb.not(couldStillReview(personWith(actor))),
      ]),
    ]),
  ]);
}

/** The final score is the average of the reviews, so it is kept from the same people as those. */
function readableChanges(actor: UserActor): RawBuilder<Changes | null> {
  const isHidden = couldStillReview(personWith(actor));
  return sql`IF(${isHidden}, JSON_REMOVE(audit_events.changes, '$.finalScore'), audit_events.changes)`;
}

function selectEntries(db: Database, actor: UserActor) {
  return (
    db
      .selectFrom('audit_events')
      .innerJoin('organisations as organisation', 'organisation.id', 'audit_events.org_id')
      .leftJoin('users as actor_user', (join) =>
        join
          .onRef('actor_user.org_id', '=', 'audit_events.org_id')
          .onRef('actor_user.id', '=', 'audit_events.actor_user_id'),
      )
      .leftJoin('api_keys as actor_key', (join) =>
        join
          .onRef('actor_key.org_id', '=', 'audit_events.org_id')
          .onRef('actor_key.id', '=', 'audit_events.actor_api_key_id'),
      )
      // Under its own name, as the conditions for who may see it need.
      .leftJoin('applications', (join) =>
        join
          .onRef('applications.org_id', '=', 'audit_events.org_id')
          .onRef('applications.id', '=', 'audit_events.application_id'),
      )
      .leftJoin('application_documents as document', (join) =>
        join
          .onRef('document.org_id', '=', 'audit_events.org_id')
          .onRef('document.application_id', '=', 'audit_events.application_id'),
      )
      .leftJoin('reviews as review', (join) =>
        join
          .on('audit_events.entity_type', '=', 'review')
          .onRef('review.org_id', '=', 'audit_events.org_id')
          .onRef('review.id', '=', 'audit_events.entity_id'),
      )
      // The round of the application, or the round that the entry itself is about.
      .leftJoin('funding_rounds as round', (join) =>
        join
          .onRef('round.org_id', '=', 'audit_events.org_id')
          .on((on) =>
            on(
              'round.id',
              '=',
              on.fn.coalesce(
                'applications.round_id',
                on
                  .case()
                  .when('audit_events.entity_type', '=', 'round')
                  .then(on.ref('audit_events.entity_id'))
                  .end(),
              ),
            ),
          ),
      )
      .select([
        'audit_events.id',
        'audit_events.created_at',
        'audit_events.action',
        'audit_events.entity_type',
        'audit_events.entity_id',
        'audit_events.actor_type',
        'actor_user.name as actor_user_name',
        'actor_key.name as actor_key_name',
        'applications.id as application_id',
        'review.reviewer_id',
        'round.currency as round_currency',
        'organisation.name as organisation_name',
        'organisation.currency as organisation_currency',
      ])
      .select((select) => [
        // A document that hasn't been read has no title yet.
        select.fn
          .coalesce(
            'applications.project_title',
            'applications.applicant_name',
            'document.original_filename',
          )
          .as('application_name'),
        readableChanges(actor).as('changes'),
      ])
      .where('audit_events.org_id', '=', actor.organisationId)
      .where(isReadableBy(actor))
  );
}

type EntryRow = InferResult<ReturnType<typeof selectEntries>>[number];

function toStoredEntry(row: EntryRow): StoredEntry {
  return {
    id: row.id,
    at: row.created_at.toISOString(),
    action: row.action,
    actor: { type: row.actor_type, name: row.actor_user_name ?? row.actor_key_name },
    entityType: row.entity_type,
    entityId: row.entity_id,
    reviewerId: row.reviewer_id,
    organisationName: row.organisation_name,
    application:
      row.application_id !== null && row.application_name !== null
        ? { id: row.application_id, name: row.application_name }
        : null,
    // Rules compare amounts in the currency of the organisation.
    currency: row.entity_type === 'rule' ? row.organisation_currency : row.round_currency,
    changes: row.changes ?? {},
  };
}

/** Where the names of the records are that an entry can refer to by their id. */
const TABLE_OF = {
  api_key: 'api_keys',
  applicant: 'applicants',
  round: 'funding_rounds',
  rule: 'review_rules',
  user: 'users',
} as const satisfies Partial<Record<AuditEntityType, keyof Tables>>;

/** A record that an entry refers to by its id. */
export interface Reference {
  kind: keyof typeof TABLE_OF | 'webhook';
  id: number;
}

/**
 * Loads the names of all these records, with one query for each kind. None of them is ever deleted
 * from the database, so a name is only missing if the id isn't one of this organisation.
 */
export async function loadNames(
  db: Database,
  organisationId: number,
  references: readonly Reference[],
): Promise<(reference: Reference) => NamedRecord | null> {
  const recordsByKind = new Map<Reference['kind'], Map<number, NamedRecord>>();
  await Promise.all(
    [...Map.groupBy(references, ({ kind }) => kind)].map(async ([kind, sameKind]) => {
      const ids = [...new Set(sameKind.map(({ id }) => id))];
      const records =
        kind === 'webhook'
          ? await loadWebhookHosts(db, organisationId, ids)
          : await db
              .selectFrom(TABLE_OF[kind])
              .select(['id', 'name'])
              .where('org_id', '=', organisationId)
              .where('id', 'in', ids)
              .execute();
      recordsByKind.set(kind, new Map(records.map((record) => [record.id, record])));
    }),
  );
  return ({ kind, id }) => recordsByKind.get(kind)?.get(id) ?? null;
}

/** A webhook has no name. People know it by where it goes, and the rest of its URL can be secret. */
async function loadWebhookHosts(
  db: Database,
  organisationId: number,
  ids: readonly number[],
): Promise<NamedRecord[]> {
  const webhooks = await db
    .selectFrom('webhook_endpoints')
    .select(['id', 'url'])
    .where('org_id', '=', organisationId)
    .where('id', 'in', ids)
    .execute();
  return webhooks.map(({ id, url }) => ({ id, name: new URL(url).host }));
}
