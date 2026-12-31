import { z } from 'zod';
import type { Page } from '../paging.js';
import { pagingSchema, type NamedRecord } from './common.js';

/** Everything that can appear in the history. */
export const AUDIT_ACTIONS = [
  'api_key.created',
  'api_key.revoked',
  'applicant.bank_account_changed',
  'applicant.created',
  'applicant.updated',
  'application.bank_account_viewed',
  'application.late_accepted',
  'application.read',
  'application.reading_failed',
  'application.reading_restarted',
  'application.reviewer_added',
  'application.status_changed',
  'application.updated',
  'application.uploaded',
  'comment.added',
  'conflict.declared',
  'conflict.removed',
  'review.moved',
  'review.submitted',
  'review.taken',
  'review.voided',
  'round.created',
  'round.updated',
  'rule.created',
  'rule.deleted',
  'rule.moved',
  'rule.updated',
  'settings.updated',
  'user.created',
  'user.deactivated',
  'user.email_resent',
  'user.export_restarted',
  'user.password_changed',
  'user.reactivated',
  'user.updated',
  'webhook.created',
  'webhook.deleted',
  'webhook.resent',
  'webhook.updated',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** The kinds of record that an entry can be about. */
export const AUDIT_ENTITY_TYPES = [
  'api_key',
  'applicant',
  'application',
  'comment',
  'conflict',
  'organisation',
  'review',
  'round',
  'rule',
  'user',
  'webhook',
] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

/** One line of the history: who did what to which record, and what changed. */
export interface HistoryEntry {
  id: number;
  at: string;
  action: AuditAction;
  /** Left out for people who only see how an application moved between its states. */
  actor: { type: 'user' | 'api_key' | 'system'; name: string | null } | null;
  /**
   * The record it is about, by the name it has today. For a conflict that is the reviewer, and
   * the applicant is among the changes.
   */
  subject: { type: AuditEntityType; id: number; name: string | null };
  /** The application it belongs to, by the title of its project. */
  application: NamedRecord | null;
  /** Of the amounts among the changes. Null if there can't be any. */
  currency: string | null;
  /**
   * The old and new value of each changed field. Where the database has the id of a user, applicant
   * or round, this has its name.
   */
  changes: Record<string, { from: unknown; to: unknown }>;
}

/** `GET /api/applications/{id}/history`, the oldest first. */
export interface ApplicationHistory {
  entries: HistoryEntry[];
  /**
   * What is left out for this person: nothing, everything about reviews (because they could still
   * give one themselves), or everything but the moves between states.
   */
  leftOut: 'nothing' | 'reviews' | 'details';
}

/** Query of `GET /api/audit`, the history of the whole organisation, the newest first. */
export const listHistorySchema = pagingSchema.extend({
  entityType: z.enum(AUDIT_ENTITY_TYPES).optional(),
});
export type ListHistoryInput = z.infer<typeof listHistorySchema>;

/** `GET /api/audit` */
export type HistoryPage = Page<HistoryEntry>;
