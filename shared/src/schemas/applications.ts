import { z } from 'zod';
import {
  APPLICATION_STATES,
  PROGRAMMES,
  type ApplicantType,
  type ApplicationState,
  type Priority,
  type ProcessingStatus,
  type Programme,
  type ReviewGroup,
} from '../enums.js';
import type { Page } from '../paging.js';
import {
  amountSchema,
  dateSchema,
  emailSchema,
  idSchema,
  pagingSchema,
  reasonSchema,
  textLineSchema,
  versionSchema,
  type NamedRecord,
} from './common.js';
import type { Review } from './reviews.js';
import type { DecidingRule } from './rules.js';

/** The largest PDF we accept: 10 MB. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** The values that are read from the PDF and can be corrected by a person. */
export interface ApplicationValues {
  applicantName: string | null;
  charityNumber: string | null;
  projectTitle: string | null;
  /** In the currency of the round. */
  amountRequestedMinor: number | null;
  /** Such as "2027-01-11". */
  projectStartDate: string | null;
  durationMonths: number | null;
  contactEmail: string | null;
  programme: Programme | null;
}

/** The names of those values, in the order they are shown. */
export const APPLICATION_FIELDS = [
  'applicantName',
  'charityNumber',
  'projectTitle',
  'amountRequestedMinor',
  'projectStartDate',
  'durationMonths',
  'contactEmail',
  'programme',
] as const satisfies readonly (keyof ApplicationValues)[];
export type ApplicationField = (typeof APPLICATION_FIELDS)[number];

/** What the system read for one value. It stays as it was when a person corrects the value. */
export interface ExtractedValue<Value = string | number | null> {
  /** Null if nothing was found. */
  value: Value;
  /** From 0 (not found) to 1 (certain). */
  confidence: number;
  /** The text in the PDF that it came from. */
  sourceText: string | null;
  /** What a person should check, such as an amount in another currency than the round's. */
  warning: string | null;
}

/** Everything that was read from one PDF. */
export type ExtractedValues = {
  [Field in ApplicationField]: ExtractedValue<ApplicationValues[Field]>;
};

/** One row of the application list. */
export interface ApplicationListItem extends Pick<
  ApplicationValues,
  'applicantName' | 'projectTitle' | 'amountRequestedMinor' | 'programme'
> {
  id: number;
  round: { id: number; name: string; currency: string };
  state: ApplicationState;
  processingStatus: ProcessingStatus;
  receivedAt: string;
  /** Received at or after the round's closing moment. */
  isLate: boolean;
  assignedOfficer: NamedRecord | null;
  priority: Priority | null;
  /** With two decimals, such as "7.50". Text, because a number would drop the last zero. */
  finalScore: string | null;
  updatedAt: string;
}

/** `GET /api/applications` */
export interface ApplicationList extends Page<ApplicationListItem> {
  /** How many match the filters. Counting stops at a limit, and then `isExact` is false. */
  total: { count: number; isExact: boolean };
}

/** One row of the applications that wait for a review by whoever asks. */
export interface ToReviewItem extends ApplicationListItem {
  /** Whether they already took a place, and only have to give their scores. */
  hasPlace: boolean;
  openPlaces: number;
}

/** `GET /api/applications/to-review`: the most urgent first, and then the oldest. */
export interface ToReviewList extends Page<ToReviewItem> {
  total: ApplicationList['total'];
}

/** `GET /api/applications/filter-options`: what the list can be filtered by, sorted by name. */
export interface ApplicationFilterOptions {
  rounds: NamedRecord[];
  /** Everyone who may give reviews, or has given one. */
  reviewers: NamedRecord[];
}

/** The steps of the workflow that people take. */
export const WORKFLOW_ACTIONS = [
  'pick_up',
  'assign',
  'edit',
  'accept_late',
  'send_to_review',
  'award',
  'decline',
  'record_payment',
] as const;
export type WorkflowAction = (typeof WORKFLOW_ACTIONS)[number];

/** What people do with the reviews of an application. */
export const REVIEW_ACTIONS = [
  'take_review',
  'submit_review',
  'move_review',
  'add_reviewer',
] as const;
export type ReviewAction = (typeof REVIEW_ACTIONS)[number];

/** Everything that a page can show a button for. */
export type ApplicationAction = WorkflowAction | ReviewAction;

/** What can still be missing before an application may go to review. */
export const REVIEW_PREPARATIONS = [
  'link_applicant',
  'enter_amount',
  'choose_programme',
  'accept_late',
] as const;
export type ReviewPreparation = (typeof REVIEW_PREPARATIONS)[number];

/** Which reviews an application needs, and how far they are. */
export interface ReviewPlan {
  required: number;
  group: ReviewGroup;
  /** The people of a group of named users. Empty for the other groups. */
  people: NamedRecord[];
  /** Places that nobody has taken. */
  openPlaces: number;
  /**
   * How many people could take an open place now. With fewer than `openPlaces`, the application
   * can't be completed until an Admin adds someone.
   */
  availablePeople: number;
  /** How many have been given, also while the reviews themselves are hidden. */
  submitted: number;
  /**
   * Whether this person could still give a review of their own. Until then the reviews of others
   * are left out. Whoever can move reviews still sees who has one, but not the scores.
   */
  areScoresHidden: boolean;
}

/** How an application was paid. */
export interface Payment {
  reference: string;
  paidAt: string;
  /** The name of the Admin or API key that recorded it. */
  recordedBy: string;
}

/** `GET /api/applications/{id}` */
export interface ApplicationDetail extends ApplicationListItem, ApplicationValues {
  version: number;
  externalReference: string | null;
  /** The applicant from the list that this application was linked to. */
  applicant: (NamedRecord & { type: ApplicantType }) | null;
  document: { filename: string; sizeBytes: number };
  /** What the system read, or null until it has. */
  extracted: ExtractedValues | null;
  /** Why the PDF couldn't be read, in words for a person. */
  processingError: string | null;
  /** The round's closing moment, for showing why an application is late. */
  roundClosesAt: string;
  lateAccepted: { at: string; reason: string } | null;
  /** What has to be done before it can go to review. Empty outside Eligibility. */
  beforeReview: ReviewPreparation[];
  sentToReview: { at: string; by: NamedRecord } | null;
  /**
   * The review rule that decided what happens, as it was at that moment. Null before then, and
   * also when no rule matched and the default applied.
   */
  decidingRule: DecidingRule | null;
  /** Null until it is sent to review, and if a rule declined it. */
  reviewPlan: ReviewPlan | null;
  /** Every review, the oldest first, including those that don't count any more. */
  reviews: Review[];
  /** The award, or the reason for declining it. */
  decision: { at: string; awardedMinor: number | null; declineReason: string | null } | null;
  payment: Payment | null;
  /** What this person can do now. The API works it out, so the page doesn't repeat its rules. */
  actions: ApplicationAction[];
}

export const APPLICATION_SORTS = ['received', 'updated', 'score', 'amount'] as const;
export type ApplicationSort = (typeof APPLICATION_SORTS)[number];

/** An id in a web address, which is text. */
const idInAddress = z.coerce.number().int().positive();

/** Query of `GET /api/applications`. */
export const listApplicationsSchema = pagingSchema.extend({
  round: idInAddress.optional(),
  state: z.enum(APPLICATION_STATES).optional(),
  programme: z.enum(PROGRAMMES).optional(),
  /** Only those that this user has reviewed, or took a place on. */
  reviewer: idInAddress.optional(),
  /** Days in the user's timezone. Both are included. */
  receivedFrom: dateSchema.optional(),
  receivedTo: dateSchema.optional(),
  sort: z.enum(APPLICATION_SORTS).default('received'),
  direction: z.enum(['asc', 'desc']).default('desc'),
});
export type ListApplicationsInput = z.infer<typeof listApplicationsSchema>;

/** The fields sent with the file to `POST /api/applications`. In a form upload, all are text. */
export const uploadApplicationSchema = z.object({
  roundId: z.coerce.number('Choose a round').int('Choose a round').positive('Choose a round'),
});

/** An optional text: trimmed, and null when nothing is left. */
function optionalText(maxLength: number) {
  return textLineSchema
    .max(maxLength, `Use at most ${maxLength} characters`)
    .transform((text) => text || null)
    .nullable();
}

/**
 * Body of `PATCH /api/applications/{id}`. Only what is sent is changed, and null empties a value.
 */
export const updateApplicationSchema = z.object({
  version: versionSchema,
  applicantName: optionalText(200).optional(),
  charityNumber: optionalText(30).optional(),
  projectTitle: optionalText(300).optional(),
  amountRequestedMinor: amountSchema.nullable().optional(),
  projectStartDate: dateSchema.nullable().optional(),
  durationMonths: z
    .number('Enter a whole number of months')
    .int('Enter a whole number of months')
    .min(1, 'Enter at least 1 month')
    .max(600, 'Enter at most 600 months')
    .nullable()
    .optional(),
  contactEmail: emailSchema.nullable().optional(),
  programme: z.enum(PROGRAMMES, 'Choose a programme').nullable().optional(),
  /** Links the application to an applicant from the list, or null to unlink it. */
  applicantId: idSchema.nullable().optional(),
});
export type UpdateApplicationInput = z.infer<typeof updateApplicationSchema>;

/** Body of `POST /api/applications/{id}/pick-up`. */
export const pickUpApplicationSchema = z.object({ version: versionSchema });
export type PickUpApplicationInput = z.infer<typeof pickUpApplicationSchema>;

/** Body of `POST /api/applications/{id}/assign`. */
export const assignApplicationSchema = z.object({
  version: versionSchema,
  /** Who becomes responsible: an active user who may process applications. */
  officerId: idSchema,
});
export type AssignApplicationInput = z.infer<typeof assignApplicationSchema>;

/** Body of `POST /api/applications/{id}/accept-late`. */
export const acceptLateSchema = z.object({ version: versionSchema, reason: reasonSchema });
export type AcceptLateInput = z.infer<typeof acceptLateSchema>;

/** Body of `POST /api/applications/{id}/send-to-review`. The review rules decide what follows. */
export const sendToReviewSchema = z.object({ version: versionSchema });
export type SendToReviewInput = z.infer<typeof sendToReviewSchema>;

/** Body of `POST /api/applications/{id}/decline`. */
export const declineApplicationSchema = z.object({ version: versionSchema, reason: reasonSchema });
export type DeclineApplicationInput = z.infer<typeof declineApplicationSchema>;

/** Body of `POST /api/applications/{id}/award`. */
export const awardApplicationSchema = z.object({
  version: versionSchema,
  /** At most the amount requested, in the currency of the round. */
  amountMinor: amountSchema,
});
export type AwardApplicationInput = z.infer<typeof awardApplicationSchema>;

/** Answer of `POST /api/applications/{id}/bank-account/view`. Every view is in the history. */
export interface PayeeBankAccount {
  payee: NamedRecord;
  /** Null if nobody has entered one. */
  bankAccount: { iban: string; version: number; savedAt: string; savedBy: string } | null;
}

/** Body of `POST /api/applications/{id}/payment`. */
export const recordPaymentSchema = z.object({
  version: versionSchema,
  reference: textLineSchema
    .min(1, 'Enter the payment reference')
    .max(100, 'Use at most 100 characters'),
  /**
   * The version of the bank account that the Admin was shown, or null if there was none. If it
   * has changed since, the payment is refused.
   */
  bankAccountVersion: versionSchema.nullable(),
});
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
