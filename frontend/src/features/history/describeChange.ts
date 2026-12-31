/**
 * The changes of a history entry in words. They come from JSON that is kept for ever, so a value
 * can be of any kind, and a field can be one that only an older or newer version of the app knows.
 * Nothing is left out for that reason: what isn't known is shown as it was stored.
 */
import {
  APPLICANT_TYPE_LABELS,
  formatMoney,
  PRIORITY_LABELS,
  PROGRAMME_LABELS,
  REVIEW_GROUP_LABELS,
  STATE_LABELS,
  type NamedRecord,
} from '@heron/shared';
import { formatDay } from '../../lib/dates';
import {
  API_KEY_ACCESS_LABELS,
  APPLICATION_FIELD_LABELS,
  CRITERION_LABELS,
  EMAIL_LABELS,
  REVIEW_STATUS_LABELS,
  ROLE_LABELS,
  VOID_REASON_LABELS,
  WEBHOOK_EVENT_LABELS,
} from '../../lib/labels';
import { formatMonths } from '../applications/formatValue';

/** Turns a stored value into text. The currency is that of the amounts in the entry. */
type Format = (value: unknown, currency: string | null) => string;

/** What each field is called on screen. */
const FIELD_LABELS: Readonly<Record<string, string>> = {
  ...APPLICATION_FIELD_LABELS,
  ...CRITERION_LABELS,
  applicantId: 'Applicant',
  assignedOfficerId: 'Officer',
  awardedMinor: 'Amount awarded',
  bankAccountVersion: 'Version of the account',
  budgetMinor: 'Budget',
  closesOn: 'Closing date',
  closesTime: 'Closing time',
  declineReason: 'Reason',
  defaultClosingTime: 'Default closing time',
  filename: 'File',
  processingError: 'Problem',
  requiredReviews: 'Reviews needed',
  reviewerId: 'Reviewer',
  reviewGroup: 'Who can review',
  roundId: 'Round',
  url: 'Address',
  voidReason: 'Reason',
};

/** How the values of a field are written, where showing them as they are isn't enough. */
const FORMATS: Readonly<Record<string, Format>> = {
  access: oneOf(API_KEY_ACCESS_LABELS),
  amountRequestedMinor: asMoney,
  awardedMinor: asMoney,
  budgetMinor: asMoney,
  closesOn: asDay,
  email: oneOf(EMAIL_LABELS),
  event: oneOf(WEBHOOK_EVENT_LABELS),
  events: listOf(WEBHOOK_EVENT_LABELS),
  durationMonths: (value) => (typeof value === 'number' ? formatMonths(value) : asText(value)),
  priority: oneOf(PRIORITY_LABELS),
  programme: oneOf(PROGRAMME_LABELS),
  projectStartDate: asDay,
  reviewGroup: oneOf(REVIEW_GROUP_LABELS),
  role: oneOf(ROLE_LABELS),
  state: oneOf(STATE_LABELS),
  status: oneOf(REVIEW_STATUS_LABELS),
  type: oneOf(APPLICANT_TYPE_LABELS),
  voidReason: oneOf(VOID_REASON_LABELS),
};

/** What a field is called: "Budget" for `budgetMinor`, and "Final score" for `finalScore`. */
export function describeField(field: string): string {
  return FIELD_LABELS[field] ?? inWords(field);
}

/** The value of a field as people read it. */
export function describeValue(field: string, value: unknown, currency: string | null): string {
  if (value === null || value === undefined || value === '') return 'None';
  return (FORMATS[field] ?? asText)(value, currency);
}

function oneOf(labels: Readonly<Record<string, string>>): Format {
  return (value) => (typeof value === 'string' ? labels[value] : undefined) ?? asText(value);
}

function listOf(labels: Readonly<Record<string, string>>): Format {
  const format = oneOf(labels);
  return (value) =>
    Array.isArray(value) ? value.map((item) => format(item, null)).join(', ') : asText(value);
}

function asMoney(value: unknown, currency: string | null): string {
  return typeof value === 'number' && currency !== null
    ? formatMoney(value, currency)
    : asText(value);
}

function asDay(value: unknown): string {
  return typeof value === 'string' ? formatDay(value) : asText(value);
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return isNamedRecord(value) ? value.name : JSON.stringify(value);
}

/** The API sends a user, applicant or round with the name it has today. */
function isNamedRecord(value: unknown): value is NamedRecord {
  return (
    typeof value === 'object' && value !== null && 'name' in value && typeof value.name === 'string'
  );
}

/** "finalScore" becomes "Final score". */
function inWords(field: string): string {
  const words = field.replaceAll(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
  return words.charAt(0).toUpperCase() + words.slice(1);
}
