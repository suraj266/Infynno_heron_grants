import type {
  ApplicationDetail,
  ApplicationState,
  ApplicationValues,
  DecidingRule,
  ExtractedValues,
  Priority,
  ProcessingStatus,
  ReviewGroup,
} from '@heron/shared';
import { insertedId, type Database, type Transaction } from '../../infrastructure/database.js';
import { toListItem, withListColumns } from './application-list.repository.js';
import { isLate } from './lateness.js';

interface NewApplication {
  roundId: number;
  receivedAt: Date;
  /** Only partners have one. The database makes sure that no other application has the same. */
  externalReference?: string;
  document: { storageKey: string; filename: string; sizeBytes: number; sha256: Buffer };
}

/** Adds a Submitted application that waits to be read, with its document. Returns its id. */
export async function insertApplication(
  tx: Transaction,
  organisationId: number,
  { roundId, receivedAt, externalReference, document }: NewApplication,
): Promise<number> {
  const result = await tx
    .insertInto('applications')
    .values({
      org_id: organisationId,
      round_id: roundId,
      received_at: receivedAt,
      external_reference: externalReference ?? null,
      state: 'submitted',
      processing_status: 'queued',
    })
    .executeTakeFirstOrThrow();
  const id = insertedId(result);
  await tx
    .insertInto('application_documents')
    .values({
      org_id: organisationId,
      application_id: id,
      storage_key: document.storageKey,
      original_filename: document.filename,
      size_bytes: document.sizeBytes,
      sha256: document.sha256,
    })
    .execute();
  return id;
}

/** What tells whether an upload is one that a partner has sent before. */
export interface ReferencedApplication {
  id: number;
  roundId: number;
  /** Of the file, which is the same only for the same file. */
  sha256: Buffer;
}

/** The application to which a partner has given this reference, if there is one. */
export async function findByExternalReference(
  db: Database,
  organisationId: number,
  externalReference: string,
): Promise<ReferencedApplication | undefined> {
  return db
    .selectFrom('applications')
    .innerJoin('application_documents as document', (join) =>
      join
        .onRef('document.org_id', '=', 'applications.org_id')
        .onRef('document.application_id', '=', 'applications.id'),
    )
    .select(['applications.id', 'applications.round_id as roundId', 'document.sha256'])
    .where('applications.org_id', '=', organisationId)
    .where('applications.external_reference', '=', externalReference)
    .executeTakeFirst();
}

/** What the row of an application and those it points to say, which is the same for everyone. */
export interface StoredApplication extends Omit<
  ApplicationDetail,
  'beforeReview' | 'reviewPlan' | 'reviews' | 'payment' | 'actions'
> {
  /** Null until the application is sent to review. */
  requiredReviews: number | null;
  reviewGroup: ReviewGroup | null;
  /** The places that are taken. */
  activeReviews: number;
}

/** One application that is known to exist. */
export async function getApplication(
  db: Database,
  organisationId: number,
  applicationId: number,
): Promise<StoredApplication> {
  const application = db
    .selectFrom('applications')
    .where('applications.org_id', '=', organisationId)
    .where('applications.id', '=', applicationId);
  const row = await withListColumns(application)
    .innerJoin('application_documents as document', (join) =>
      join
        .onRef('document.org_id', '=', 'applications.org_id')
        .onRef('document.application_id', '=', 'applications.id'),
    )
    .leftJoin('applicants as applicant', (join) =>
      join
        .onRef('applicant.org_id', '=', 'applications.org_id')
        .onRef('applicant.id', '=', 'applications.applicant_id'),
    )
    .leftJoin('users as sender', (join) =>
      join
        .onRef('sender.org_id', '=', 'applications.org_id')
        .onRef('sender.id', '=', 'applications.sent_to_review_by'),
    )
    .select([
      'applications.version',
      'applications.external_reference',
      'applications.charity_number',
      'applications.project_start_date',
      'applications.duration_months',
      'applications.contact_email',
      'applications.late_accepted_at',
      'applications.late_accepted_reason',
      'applications.sent_to_review_at',
      'applications.rule_snapshot',
      'applications.required_reviews',
      'applications.review_group',
      'applications.active_reviews',
      'applications.awarded_minor',
      'applications.decline_reason',
      'applications.decided_at',
      'sender.id as sender_id',
      'sender.name as sender_name',
      'applicant.id as applicant_id',
      'applicant.name as linked_applicant_name',
      'applicant.type as applicant_type',
      'document.original_filename',
      'document.size_bytes',
      'document.processing_error',
    ])
    // The worker writes this column, in exactly this shape.
    .select((eb) =>
      eb.ref('document.extracted_values').$castTo<ExtractedValues | null>().as('extracted'),
    )
    .executeTakeFirstOrThrow();

  return {
    ...toListItem(row),
    version: row.version,
    externalReference: row.external_reference,
    charityNumber: row.charity_number,
    projectStartDate: row.project_start_date,
    durationMonths: row.duration_months,
    contactEmail: row.contact_email,
    applicant:
      row.applicant_id !== null && row.linked_applicant_name !== null && row.applicant_type !== null
        ? { id: row.applicant_id, name: row.linked_applicant_name, type: row.applicant_type }
        : null,
    document: { filename: row.original_filename, sizeBytes: row.size_bytes },
    extracted: row.extracted,
    processingError: row.processing_error,
    roundClosesAt: row.round_closes_at.toISOString(),
    lateAccepted:
      row.late_accepted_at && row.late_accepted_reason !== null
        ? { at: row.late_accepted_at.toISOString(), reason: row.late_accepted_reason }
        : null,
    sentToReview:
      row.sent_to_review_at && row.sender_id !== null && row.sender_name !== null
        ? {
            at: row.sent_to_review_at.toISOString(),
            by: { id: row.sender_id, name: row.sender_name },
          }
        : null,
    decidingRule: row.rule_snapshot,
    requiredReviews: row.required_reviews,
    reviewGroup: row.review_group,
    activeReviews: row.active_reviews,
    decision: row.decided_at && {
      at: row.decided_at.toISOString(),
      awardedMinor: row.awarded_minor,
      declineReason: row.decline_reason,
    },
  };
}

/** Where the document of an application is stored, and its name. */
export async function getDocument(
  db: Database,
  organisationId: number,
  applicationId: number,
): Promise<{ storageKey: string; filename: string }> {
  return db
    .selectFrom('application_documents')
    .select(['storage_key as storageKey', 'original_filename as filename'])
    .where('org_id', '=', organisationId)
    .where('application_id', '=', applicationId)
    .executeTakeFirstOrThrow();
}

/** What a change to an application may depend on, read while holding its lock. */
export interface LockedApplication extends ApplicationValues {
  id: number;
  version: number;
  state: ApplicationState;
  processingStatus: ProcessingStatus;
  assignedOfficerId: number | null;
  applicantId: number | null;
  roundId: number;
  /** Of the round, which all its amounts are in. */
  currency: string;
  isLate: boolean;
  isLateAccepted: boolean;
  /** Null until it is sent to review. */
  sentToReviewBy: number | null;
  requiredReviews: number | null;
  reviewGroup: ReviewGroup | null;
  /** The places that are taken. */
  activeReviews: number;
  finalScore: string | null;
}

/**
 * Locks an application until the transaction ends, so that nobody else can change it in between.
 * Undefined if it doesn't exist in this organisation.
 */
export async function lockApplication(
  tx: Transaction,
  organisationId: number,
  applicationId: number,
): Promise<LockedApplication | undefined> {
  const row = await tx
    .selectFrom('applications')
    .innerJoin('funding_rounds as round', (join) =>
      join
        .onRef('round.org_id', '=', 'applications.org_id')
        .onRef('round.id', '=', 'applications.round_id'),
    )
    .select([
      'applications.id',
      'applications.version',
      'applications.state',
      'applications.processing_status as processingStatus',
      'applications.assigned_officer_id as assignedOfficerId',
      'applications.applicant_id as applicantId',
      'applications.applicant_name as applicantName',
      'applications.charity_number as charityNumber',
      'applications.project_title as projectTitle',
      'applications.amount_requested_minor as amountRequestedMinor',
      'applications.project_start_date as projectStartDate',
      'applications.duration_months as durationMonths',
      'applications.contact_email as contactEmail',
      'applications.programme',
      'applications.received_at',
      'applications.late_accepted_at',
      'applications.sent_to_review_by as sentToReviewBy',
      'applications.required_reviews as requiredReviews',
      'applications.review_group as reviewGroup',
      'applications.active_reviews as activeReviews',
      'applications.final_score as finalScore',
      'round.id as roundId',
      'round.currency',
      'round.closes_at',
    ])
    .where('applications.org_id', '=', organisationId)
    .where('applications.id', '=', applicationId)
    // Not the round, which comes last in the order of locks.
    .forUpdate('applications')
    .executeTakeFirst();
  if (!row) return undefined;

  const { received_at, closes_at, late_accepted_at, ...application } = row;
  return {
    ...application,
    isLate: isLate(received_at, closes_at),
    isLateAccepted: late_accepted_at !== null,
  };
}

/**
 * What a change can set. What is left out stays as it is. The version isn't part of it, because
 * `updateApplication` always raises it.
 */
export interface ApplicationChange extends Partial<ApplicationValues> {
  state?: ApplicationState;
  processingStatus?: ProcessingStatus;
  assignedOfficerId?: number | null;
  applicantId?: number | null;
  lateAcceptedAt?: Date;
  lateAcceptedReason?: string;
  sentToReviewAt?: Date | null;
  sentToReviewBy?: number | null;
  /** The rule that decided, with a copy of how it was. Without a match, neither is set. */
  ruleId?: number;
  ruleSnapshot?: DecidingRule;
  requiredReviews?: number | null;
  reviewGroup?: ReviewGroup | null;
  priority?: Priority | null;
  activeReviews?: number;
  /** With two decimals, such as "7.50". */
  finalScore?: string | null;
  awardedMinor?: number | null;
  declineReason?: string | null;
  decidedAt?: Date | null;
}

/**
 * Saves a change, and raises the version so that nobody can save over it from a page they opened
 * before.
 */
export async function updateApplication(
  tx: Transaction,
  organisationId: number,
  applicationId: number,
  change: ApplicationChange,
): Promise<void> {
  await tx
    .updateTable('applications')
    .set((eb) => ({
      state: change.state,
      processing_status: change.processingStatus,
      assigned_officer_id: change.assignedOfficerId,
      applicant_id: change.applicantId,
      applicant_name: change.applicantName,
      charity_number: change.charityNumber,
      project_title: change.projectTitle,
      amount_requested_minor: change.amountRequestedMinor,
      project_start_date: change.projectStartDate,
      duration_months: change.durationMonths,
      contact_email: change.contactEmail,
      programme: change.programme,
      late_accepted_at: change.lateAcceptedAt,
      late_accepted_reason: change.lateAcceptedReason,
      sent_to_review_at: change.sentToReviewAt,
      sent_to_review_by: change.sentToReviewBy,
      rule_id: change.ruleId,
      rule_snapshot: change.ruleSnapshot && JSON.stringify(change.ruleSnapshot),
      required_reviews: change.requiredReviews,
      review_group: change.reviewGroup,
      priority: change.priority,
      active_reviews: change.activeReviews,
      final_score: change.finalScore,
      awarded_minor: change.awardedMinor,
      decline_reason: change.declineReason,
      decided_at: change.decidedAt,
      version: eb('version', '+', 1),
    }))
    .where('org_id', '=', organisationId)
    .where('id', '=', applicationId)
    .execute();
}
