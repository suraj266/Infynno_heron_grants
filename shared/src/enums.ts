/**
 * Fixed lists used by both the backend and the frontend.
 * Each one matches an ENUM column in the database, in the same order.
 */

export const ROLES = ['officer', 'reviewer', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export const API_KEY_ACCESS = ['read', 'read_write'] as const;
export type ApiKeyAccess = (typeof API_KEY_ACCESS)[number];

export const APPLICANT_TYPES = [
  'charity',
  'social_enterprise',
  'community_group',
  'school',
] as const;
export type ApplicantType = (typeof APPLICANT_TYPES)[number];

export const APPLICATION_STATES = [
  'submitted',
  'eligibility',
  'in_review',
  'scored',
  'awarded',
  'declined',
  'disbursed',
] as const;
export type ApplicationState = (typeof APPLICATION_STATES)[number];

export const PROCESSING_STATUSES = ['queued', 'processing', 'done', 'failed'] as const;
export type ProcessingStatus = (typeof PROCESSING_STATUSES)[number];

/** Whether the system is still going to fill in values by itself. Until then, people wait. */
export function isBeingRead(status: ProcessingStatus): boolean {
  return status === 'queued' || status === 'processing';
}

export const PROGRAMMES = [
  'education',
  'health',
  'environment',
  'arts_culture',
  'community',
  'other',
] as const;
export type Programme = (typeof PROGRAMMES)[number];

export const REVIEW_GROUPS = ['reviewers', 'admins', 'users'] as const;
export type ReviewGroup = (typeof REVIEW_GROUPS)[number];

/** What a webhook can tell a partner about. */
export const WEBHOOK_EVENTS = [
  'application.status_changed',
  'application.awarded',
  'application.disbursed',
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

/** From least to most urgent. The database sorts by this order. */
export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type Priority = (typeof PRIORITIES)[number];

/** How the conditions of a review rule are combined: `all` is AND, `any` is OR. */
export const MATCH_MODES = ['all', 'any'] as const;
export type MatchMode = (typeof MATCH_MODES)[number];

/** A pending review holds a place, a submitted one counts, and a void one does neither. */
export const REVIEW_STATUSES = ['pending', 'submitted', 'void'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

/** Why a review doesn't count any more. */
export const VOID_REASONS = ['conflict', 'moved', 'reviewer_removed'] as const;
export type VoidReason = (typeof VOID_REASONS)[number];

/**
 * The currencies an organisation can choose from. All have two decimal places, which `money.ts`
 * relies on (docs/decisions/003-ids-and-money.md).
 */
export const CURRENCIES = [
  'AUD',
  'CAD',
  'CHF',
  'DKK',
  'EUR',
  'GBP',
  'INR',
  'NOK',
  'NZD',
  'SEK',
  'USD',
  'ZAR',
] as const;
export type Currency = (typeof CURRENCIES)[number];
