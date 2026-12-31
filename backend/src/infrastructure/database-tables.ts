/**
 * Every table as TypeScript sees it. The migrations are the source; docs/database/schema.sql
 * explains the columns. The names are the database's own, so a query reads like its SQL.
 *
 * What the driver returns: BIGINT as number, DECIMAL and DATE as string, DATETIME as a Date in
 * UTC, BOOLEAN as boolean, BINARY as Buffer, and JSON already parsed. JSON is written as text.
 */
import type {
  ApiKeyAccess,
  ApplicantType,
  ApplicationState,
  AuditAction,
  AuditEntityType,
  CreateExportInput,
  DecidingRule,
  ExportStatus,
  HistoryEntry,
  MatchMode,
  Priority,
  ProcessingStatus,
  Programme,
  ReviewGroup,
  ReviewStatus,
  Role,
  RuleCondition,
  VoidReason,
  WebhookDelivery,
  WebhookEvent,
} from '@heron/shared';
import type { Generated, GeneratedAlways, JSONColumnType } from 'kysely';

/** The kinds of background job. Each has its own queue, so a slow kind can't hold up the others. */
export type JobQueue = 'extraction' | 'email' | 'webhook' | 'export' | 'maintenance';

type JsonObject = Record<string, unknown>;
type NullableJsonObject = JSONColumnType<JsonObject | null, string | null, string | null>;

interface OrganisationsTable {
  id: Generated<number>;
  name: string;
  timezone: Generated<string>;
  currency: Generated<string>;
  /** Such as `17:00:00`, in the organisation's timezone. */
  default_closing_time: Generated<string>;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

interface RolesTable {
  id: Generated<number>;
  org_id: number;
  code: Role;
  name: string;
  created_at: Generated<Date>;
}

interface UsersTable {
  id: Generated<number>;
  org_id: number;
  email: string;
  name: string;
  password_hash: string;
  role_id: number;
  timezone: Generated<string>;
  deactivated_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

interface SessionsTable {
  token_hash: Buffer;
  org_id: number;
  user_id: number;
  created_at: Generated<Date>;
  expires_at: Date;
}

interface ApiKeysTable {
  id: Generated<number>;
  org_id: number;
  name: string;
  prefix: string;
  key_hash: Buffer;
  access: ApiKeyAccess;
  created_by_user_id: number;
  created_at: Generated<Date>;
  last_used_at: Date | null;
  revoked_at: Date | null;
}

interface ApplicantsTable {
  id: Generated<number>;
  org_id: number;
  name: string;
  type: ApplicantType;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

interface ApplicantBankAccountsTable {
  id: Generated<number>;
  org_id: number;
  applicant_id: number;
  version: number;
  iban_encrypted: Buffer;
  encryption_key_id: string;
  created_by_user_id: number;
  created_at: Generated<Date>;
}

interface ReviewerConflictsTable {
  org_id: number;
  user_id: number;
  applicant_id: number;
  created_at: Generated<Date>;
}

interface FundingRoundsTable {
  id: Generated<number>;
  org_id: number;
  name: string;
  currency: string;
  budget_minor: number;
  awarded_minor: Generated<number>;
  /** The date and time the Admin typed, held in the Date's UTC fields. Not a moment in time. */
  closes_local: Date;
  closes_at: Date;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

interface ReviewRulesTable {
  id: Generated<number>;
  org_id: number;
  name: string;
  position: number;
  enabled: Generated<boolean>;
  match_mode: MatchMode;
  /** Checked by `ruleConditionSchema` before it is saved. */
  conditions: JSONColumnType<RuleCondition[]>;
  outcome: 'require_reviews' | 'decline';
  required_reviews: number | null;
  review_group: ReviewGroup | null;
  priority: Priority | null;
  decline_reason: string | null;
  version: Generated<number>;
  deleted_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

interface ReviewRuleUsersTable {
  org_id: number;
  rule_id: number;
  user_id: number;
}

interface ApplicationsTable {
  id: Generated<number>;
  org_id: number;
  round_id: number;
  applicant_id: number | null;
  external_reference: string | null;
  state: Generated<ApplicationState>;
  processing_status: Generated<ProcessingStatus>;
  received_at: Generated<Date>;
  applicant_name: string | null;
  charity_number: string | null;
  project_title: string | null;
  amount_requested_minor: number | null;
  project_start_date: string | null;
  duration_months: number | null;
  contact_email: string | null;
  programme: Programme | null;
  assigned_officer_id: number | null;
  late_accepted_at: Date | null;
  late_accepted_reason: string | null;
  sent_to_review_at: Date | null;
  sent_to_review_by: number | null;
  rule_id: number | null;
  /** The rule as it was when it decided (docs/decisions/013-review-rules.md). */
  rule_snapshot: JSONColumnType<DecidingRule | null, string | null, string | null>;
  required_reviews: number | null;
  review_group: ReviewGroup | null;
  priority: Priority | null;
  active_reviews: Generated<number>;
  /** Text such as `7.50`, so the two decimals stay exact. */
  final_score: string | null;
  awarded_minor: number | null;
  decline_reason: string | null;
  decided_at: Date | null;
  version: Generated<number>;
  updated_at: Generated<Date>;
}

interface ApplicationDocumentsTable {
  org_id: number;
  application_id: number;
  storage_key: string;
  original_filename: string;
  size_bytes: number;
  sha256: Buffer;
  extracted_text: string | null;
  extracted_values: NullableJsonObject;
  extractor_version: number | null;
  processing_error: string | null;
  processed_at: Date | null;
}

interface ApplicationReviewUsersTable {
  org_id: number;
  application_id: number;
  user_id: number;
}

interface ApplicationCommentsTable {
  id: Generated<number>;
  org_id: number;
  application_id: number;
  author_id: number;
  body: string;
  created_at: Generated<Date>;
}

interface CommentMentionsTable {
  org_id: number;
  comment_id: number;
  user_id: number;
}

interface ReviewsTable {
  id: Generated<number>;
  org_id: number;
  application_id: number;
  reviewer_id: number;
  status: Generated<ReviewStatus>;
  impact: number | null;
  feasibility: number | null;
  value_for_money: number | null;
  score_tenths: GeneratedAlways<number | null>;
  void_reason: VoidReason | null;
  created_at: Generated<Date>;
  submitted_at: Date | null;
  voided_at: Date | null;
  active_reviewer_id: GeneratedAlways<number | null>;
}

interface PaymentsTable {
  org_id: number;
  application_id: number;
  reference: string;
  bank_account_id: number | null;
  recorded_by_user_id: number | null;
  recorded_by_api_key_id: number | null;
  paid_at: Generated<Date>;
}

interface AuditEventsTable {
  id: Generated<number>;
  org_id: number;
  actor_type: 'user' | 'api_key' | 'system';
  actor_user_id: number | null;
  actor_api_key_id: number | null;
  action: AuditAction;
  entity_type: AuditEntityType;
  entity_id: number;
  application_id: number | null;
  changes: JSONColumnType<HistoryEntry['changes'] | null, string | null, string | null>;
  request_id: string | null;
  created_at: Generated<Date>;
}

interface WebhookEndpointsTable {
  id: Generated<number>;
  org_id: number;
  url: string;
  secret_encrypted: Buffer;
  encryption_key_id: string;
  enabled: Generated<boolean>;
  deleted_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

interface WebhookEndpointEventsTable {
  org_id: number;
  endpoint_id: number;
  event_type: WebhookEvent;
}

interface WebhookDeliveriesTable {
  id: Generated<number>;
  org_id: number;
  endpoint_id: number;
  application_id: number;
  event_id: string;
  event_type: WebhookEvent;
  payload: JSONColumnType<JsonObject>;
  status: Generated<WebhookDelivery['status']>;
  attempts: Generated<number>;
  last_status_code: number | null;
  last_error: string | null;
  created_at: Generated<Date>;
  delivered_at: Date | null;
}

interface ExportsTable {
  id: Generated<number>;
  org_id: number;
  requested_by_user_id: number;
  filters: JSONColumnType<CreateExportInput>;
  status: Generated<ExportStatus>;
  rows_written: Generated<number>;
  storage_key: string | null;
  created_at: Generated<Date>;
  finished_at: Date | null;
  expires_at: Date | null;
}

interface JobsTable {
  id: Generated<number>;
  queue: JobQueue;
  payload: JSONColumnType<JsonObject>;
  status: Generated<'ready' | 'running' | 'dead'>;
  /** When the job may start or, while it is running, when its worker's lease ends. */
  run_at: Generated<Date>;
  attempts: Generated<number>;
  max_attempts: Generated<number>;
  locked_by: string | null;
  last_error: string | null;
  created_at: Generated<Date>;
}

/** Kept by the migration runner. It is the one table that no migration file creates. */
interface SchemaMigrationsTable {
  name: string;
  checksum: string;
  applied_at: Generated<Date>;
}

/** Every table by its name in the database. */
export interface Tables {
  organisations: OrganisationsTable;
  roles: RolesTable;
  users: UsersTable;
  sessions: SessionsTable;
  api_keys: ApiKeysTable;
  applicants: ApplicantsTable;
  applicant_bank_accounts: ApplicantBankAccountsTable;
  reviewer_conflicts: ReviewerConflictsTable;
  funding_rounds: FundingRoundsTable;
  review_rules: ReviewRulesTable;
  review_rule_users: ReviewRuleUsersTable;
  applications: ApplicationsTable;
  application_documents: ApplicationDocumentsTable;
  application_review_users: ApplicationReviewUsersTable;
  application_comments: ApplicationCommentsTable;
  comment_mentions: CommentMentionsTable;
  reviews: ReviewsTable;
  payments: PaymentsTable;
  audit_events: AuditEventsTable;
  webhook_endpoints: WebhookEndpointsTable;
  webhook_endpoint_events: WebhookEndpointEventsTable;
  webhook_deliveries: WebhookDeliveriesTable;
  exports: ExportsTable;
  jobs: JobsTable;
  schema_migrations: SchemaMigrationsTable;
}
