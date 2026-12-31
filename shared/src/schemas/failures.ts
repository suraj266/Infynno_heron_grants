import { z } from 'zod';
import type { WebhookEvent } from '../enums.js';
import type { Page } from '../paging.js';
import { pagingSchema, type NamedRecord } from './common.js';

/** The work that is done in the background, and can fail there without anyone watching. */
export const FAILURE_KINDS = ['pdf', 'email', 'webhook', 'export'] as const;
export type FailureKind = (typeof FAILURE_KINDS)[number];

/** What emails are about. */
export type EmailType =
  | 'review_needed'
  | 'review_moved'
  | 'reviewer_missing'
  | 'application_scored'
  | 'mentioned'
  | 'bank_account_changed';

interface FailureBase {
  /** Different for each failure of the same kind. */
  id: number;
  /** When someone or something first asked for this work. */
  startedAt: string;
  /** What went wrong. Null for a technical problem that says nothing to people. */
  error: string | null;
}

/** A PDF that couldn't be read, on an application for which nobody has entered values yet. */
export interface PdfFailure extends FailureBase {
  kind: 'pdf';
  application: NamedRecord;
}

/** An email that couldn't be sent. */
export interface EmailFailure extends FailureBase {
  kind: 'email';
  type: EmailType;
  recipient: NamedRecord;
  /** What the email is about: one of these two. */
  application: NamedRecord | null;
  applicant: NamedRecord | null;
}

/** Something that couldn't be sent to a webhook. */
export interface WebhookFailure extends FailureBase {
  kind: 'webhook';
  event: WebhookEvent;
  url: string;
  application: NamedRecord;
}

/** A CSV file that couldn't be written. */
export interface ExportFailure extends FailureBase {
  kind: 'export';
  requestedBy: NamedRecord;
}

/** Background work that was given up on. It can be run again. */
export type ProcessingFailure = PdfFailure | EmailFailure | WebhookFailure | ExportFailure;

/** Query of `GET /api/failures`: those of one kind, the newest first. */
export const listFailuresSchema = pagingSchema.extend({ kind: z.enum(FAILURE_KINDS) });
export type ListFailuresInput = z.infer<typeof listFailuresSchema>;

/** `GET /api/failures` */
export type FailuresPage = Page<ProcessingFailure>;

/** `GET /api/failures/counts`: how many there are of each kind. */
export type FailureCounts = Record<FailureKind, number>;

/** Names one failure, as in `POST /api/failures/{kind}/{id}/retry`. */
export type FailureKey = Pick<ProcessingFailure, 'kind' | 'id'>;
