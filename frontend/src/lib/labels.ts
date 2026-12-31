import type {
  ApiKeyAccess,
  ApplicationField,
  EmailType,
  ProcessingStatus,
  ReviewCriterion,
  ReviewStatus,
  Role,
  VoidReason,
  WebhookEvent,
} from '@heron/shared';

/** What each role is called on screen. */
export const ROLE_LABELS: Readonly<Record<Role, string>> = {
  officer: 'Officer',
  reviewer: 'Reviewer',
  admin: 'Admin',
};

/** How far the system is with reading a PDF, in words. */
export const PROCESSING_LABELS: Readonly<Record<ProcessingStatus, string>> = {
  queued: 'Waiting to be read',
  processing: 'Reading PDF',
  done: 'Read',
  failed: "Couldn't be read",
};

/** What each value of an application is called on screen. */
export const APPLICATION_FIELD_LABELS: Readonly<Record<ApplicationField, string>> = {
  applicantName: 'Applicant name',
  charityNumber: 'Charity number',
  projectTitle: 'Project title',
  amountRequestedMinor: 'Amount requested',
  projectStartDate: 'Project start',
  durationMonths: 'Duration',
  contactEmail: 'Contact email',
  programme: 'Programme',
};

/** What reviews score, as it is called on screen. */
export const CRITERION_LABELS: Readonly<Record<ReviewCriterion, string>> = {
  impact: 'Impact',
  feasibility: 'Feasibility',
  valueForMoney: 'Value for money',
};

/** How far a review is, as it is called on screen. */
export const REVIEW_STATUS_LABELS: Readonly<Record<ReviewStatus, string>> = {
  pending: 'Pending',
  submitted: 'Submitted',
  void: "Doesn't count",
};

/** Why a review doesn't count any more, in words. */
export const VOID_REASON_LABELS: Readonly<Record<VoidReason, string>> = {
  conflict: 'Conflict of interest',
  moved: 'Moved to someone else',
  reviewer_removed: 'Reviewer left or has another role',
};

/** What an API key may do, as it is called on screen. */
export const API_KEY_ACCESS_LABELS: Readonly<Record<ApiKeyAccess, string>> = {
  read: 'Read',
  read_write: 'Read and write',
};

/** What webhooks tell about, as it is called on screen. */
export const WEBHOOK_EVENT_LABELS: Readonly<Record<WebhookEvent, string>> = {
  'application.status_changed': 'Every change of state',
  'application.awarded': 'Grant awarded',
  'application.disbursed': 'Grant paid',
};

/** What an email is about, as it is called on screen. */
export const EMAIL_LABELS: Readonly<Record<EmailType, string>> = {
  review_needed: 'A review is needed',
  review_moved: 'A review was moved to them',
  reviewer_missing: 'Nobody can review',
  application_scored: 'All reviews are in',
  mentioned: 'A comment mentions them',
  bank_account_changed: 'A bank account changed',
};
