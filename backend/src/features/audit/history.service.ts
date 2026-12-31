import type {
  ApplicationHistory,
  AuditAction,
  HistoryEntry,
  HistoryPage,
  ListHistoryInput,
} from '@heron/shared';
import type { Database } from '../../infrastructure/database.js';
import { decodeCursor, toPage } from '../../infrastructure/keyset.js';
import { requireVisible } from '../applications/application-access.js';
import { can, type UserActor } from '../auth/permissions.js';
import { areReviewsHidden } from '../reviews/review-eligibility.js';
import {
  listApplicationEntries,
  listEntries,
  loadNames,
  type Reference,
  type StoredEntry,
} from './history.repository.js';

/** Who did what and when, as far as each person may know. */
export interface HistoryService {
  /**
   * What happened to one application, for everyone who may see it. Without the permission to read
   * the history, that is only how it moved between its states.
   */
  getForApplication(actor: UserActor, applicationId: number): Promise<ApplicationHistory>;
  /** One page of everything that happened in the organisation, the newest first. */
  list(actor: UserActor, input: ListHistoryInput): Promise<HistoryPage>;
}

/** Creates the history service. */
export function createHistoryService(db: Database): HistoryService {
  return {
    async getForApplication(actor, applicationId) {
      await requireVisible(db, actor, applicationId);
      if (!can(actor, 'audit.view')) {
        const moves = await listApplicationEntries(db, actor, applicationId, MOVES);
        const entries = await withNames(db, actor, moves.map(withoutDetails));
        return { entries, leftOut: 'details' };
      }
      const [stored, isHidden] = await Promise.all([
        listApplicationEntries(db, actor, applicationId),
        areReviewsHidden(db, actor, applicationId),
      ]);
      const entries = await withNames(db, actor, stored);
      return { entries, leftOut: isHidden ? 'reviews' : 'nothing' };
    },

    async list(actor, { entityType, cursor, limit }) {
      const stored = await listEntries(db, actor, {
        entityType,
        afterId: cursor === undefined ? undefined : decodeCursor(cursor).id,
        limit: limit + 1,
      });
      // The id alone gives the order, so there is no other value to continue from.
      const { items, nextCursor } = toPage(stored, limit, ({ id }) => ({ value: null, id }));
      return { items: await withNames(db, actor, items), nextCursor };
    },
  };
}

/** What everyone who sees an application may know: when it came in, and how it moved since. */
const MOVES: readonly AuditAction[] = ['application.uploaded', 'application.status_changed'];

/** Leaves nothing but the time and the state. */
function withoutDetails(entry: StoredEntry): StoredEntry {
  const { state } = entry.changes;
  return { ...entry, actor: null, currency: null, changes: state ? { state } : {} };
}

/** The changed fields that hold the id of another record, and what kind of record it is. */
const REFERENCE_FIELDS = new Map<string, Reference['kind']>([
  ['applicantId', 'applicant'],
  ['assignedOfficerId', 'user'],
  ['reviewerId', 'user'],
  ['roundId', 'round'],
]);

type FindRecord = Awaited<ReturnType<typeof loadNames>>;

/** Turns stored entries into what the API answers, with names where the database has ids. */
async function withNames(
  db: Database,
  { organisationId }: UserActor,
  entries: readonly StoredEntry[],
): Promise<HistoryEntry[]> {
  const findRecord = await loadNames(db, organisationId, entries.flatMap(referencesOf));
  return entries.map((entry) => ({
    id: entry.id,
    at: entry.at,
    action: entry.action,
    actor: entry.actor,
    subject: { type: entry.entityType, id: entry.entityId, name: subjectName(entry, findRecord) },
    application: entry.application,
    currency: entry.currency,
    changes: nameChanges(entry.changes, findRecord),
  }));
}

function referencesOf(entry: StoredEntry): Reference[] {
  const subject = subjectReference(entry);
  const changed = Object.entries(entry.changes).flatMap(([field, { from, to }]) =>
    [toReference(field, from), toReference(field, to)].filter((reference) => reference !== null),
  );
  return subject ? [subject, ...changed] : changed;
}

/** The record whose name an entry goes by. Null if the entry has that name itself. */
function subjectReference({ entityType, entityId, reviewerId }: StoredEntry): Reference | null {
  switch (entityType) {
    case 'api_key':
    case 'applicant':
    case 'round':
    case 'rule':
    case 'user':
    case 'webhook':
      return { kind: entityType, id: entityId };
    case 'conflict':
      return { kind: 'user', id: entityId };
    case 'review':
      return reviewerId === null ? null : { kind: 'user', id: reviewerId };
    case 'application':
    case 'comment':
    case 'organisation':
      return null;
  }
}

function subjectName(entry: StoredEntry, findRecord: FindRecord): string | null {
  if (entry.entityType === 'application') return entry.application?.name ?? null;
  if (entry.entityType === 'organisation') return entry.organisationName;
  const reference = subjectReference(entry);
  return (reference && findRecord(reference)?.name) ?? null;
}

function nameChanges(changes: HistoryEntry['changes'], findRecord: FindRecord) {
  return Object.fromEntries(
    Object.entries(changes).map(([field, { from, to }]) => {
      const named = (value: unknown) => {
        const reference = toReference(field, value);
        return reference ? findRecord(reference) : value;
      };
      return [field, { from: named(from), to: named(to) }];
    }),
  );
}

/** The record that a changed value stands for. Null if it is a value of its own, or empty. */
function toReference(field: string, value: unknown): Reference | null {
  const kind = REFERENCE_FIELDS.get(field);
  return kind && typeof value === 'number' ? { kind, id: value } : null;
}
