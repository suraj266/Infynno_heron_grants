-- Heron Grants: database schema (design version, MySQL 8.4)
-- The reasons behind it are in ../03-database-design.md.
--
-- Conventions
--   * All times are UTC, DATETIME(3). Every connection sets time_zone = '+00:00'.
--   * Money is a whole number of minor units (pence, cents) in *_minor columns.
--   * Every table except organisations and jobs has org_id, and foreign keys between them
--     include org_id, so a row can never point at another organisation's data.
--   * Join tables and one-to-one tables start their primary key with org_id, so the
--     same index also serves the foreign key.
--   * Foreign keys use the default NO ACTION: nothing is deleted by accident.

SET NAMES utf8mb4;

-- ---------------------------------------------------------------------------
-- Organisations and people
-- ---------------------------------------------------------------------------

CREATE TABLE organisations (
  id                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name                  VARCHAR(200)    NOT NULL,
  timezone              VARCHAR(64)     NOT NULL DEFAULT 'Europe/London',
  currency              CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'GBP',
  default_closing_time  TIME            NOT NULL DEFAULT '17:00:00',
  version               INT UNSIGNED    NOT NULL DEFAULT 1,
  created_at            DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at            DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id)
) ENGINE = InnoDB;

-- Every organisation has exactly three rows here, one for each built-in role. Users point at a
-- row instead of holding the role themselves, so custom roles can be added later without
-- changing users (decision 18). What each role may do is defined in shared/src/permissions.ts.
CREATE TABLE roles (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id      BIGINT UNSIGNED NOT NULL,
  code        ENUM('officer', 'reviewer', 'admin') NOT NULL COMMENT 'The built-in role. A custom role would have NULL here',
  name        VARCHAR(100)    NOT NULL COMMENT 'Shown to people',
  created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_roles_org_id (org_id, id),
  UNIQUE KEY uq_roles_code (org_id, code),
  UNIQUE KEY uq_roles_name (org_id, name),
  CONSTRAINT fk_roles_org FOREIGN KEY (org_id) REFERENCES organisations (id)
) ENGINE = InnoDB;

CREATE TABLE users (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id          BIGINT UNSIGNED NOT NULL,
  email           VARCHAR(254)    NOT NULL,
  name            VARCHAR(200)    NOT NULL,
  password_hash   VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  role_id         BIGINT UNSIGNED NOT NULL,
  timezone        VARCHAR(64)     NOT NULL DEFAULT 'Europe/London',
  deactivated_at  DATETIME(3)     NULL,
  created_at      DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_org_id (org_id, id),
  KEY ix_users_org_role (org_id, role_id),
  CONSTRAINT fk_users_org FOREIGN KEY (org_id) REFERENCES organisations (id),
  CONSTRAINT fk_users_role FOREIGN KEY (org_id, role_id) REFERENCES roles (org_id, id)
) ENGINE = InnoDB;

-- Only the SHA-256 of the session token is stored.
CREATE TABLE sessions (
  token_hash  BINARY(32)      NOT NULL,
  org_id      BIGINT UNSIGNED NOT NULL,
  user_id     BIGINT UNSIGNED NOT NULL,
  created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at  DATETIME(3)     NOT NULL,
  PRIMARY KEY (token_hash),
  KEY ix_sessions_user (org_id, user_id),
  KEY ix_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (org_id, user_id) REFERENCES users (org_id, id)
) ENGINE = InnoDB;

-- Only the SHA-256 of the key is stored. The full key is shown once.
CREATE TABLE api_keys (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id              BIGINT UNSIGNED NOT NULL,
  name                VARCHAR(100)    NOT NULL,
  prefix              VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  key_hash            BINARY(32)      NOT NULL,
  access              ENUM('read', 'read_write') NOT NULL,
  created_by_user_id  BIGINT UNSIGNED NOT NULL,
  created_at          DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_used_at        DATETIME(3)     NULL,
  revoked_at          DATETIME(3)     NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_api_keys_hash (key_hash),
  UNIQUE KEY uq_api_keys_org_id (org_id, id),
  KEY ix_api_keys_creator (org_id, created_by_user_id),
  CONSTRAINT fk_api_keys_creator FOREIGN KEY (org_id, created_by_user_id) REFERENCES users (org_id, id)
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------------
-- Applicants
-- ---------------------------------------------------------------------------

CREATE TABLE applicants (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id      BIGINT UNSIGNED NOT NULL,
  name        VARCHAR(200)    NOT NULL,
  type        ENUM('charity', 'social_enterprise', 'community_group', 'school') NOT NULL,
  version     INT UNSIGNED    NOT NULL DEFAULT 1,
  created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_applicants_org_id (org_id, id),
  KEY ix_applicants_name (org_id, name),
  CONSTRAINT fk_applicants_org FOREIGN KEY (org_id) REFERENCES organisations (id)
) ENGINE = InnoDB;

-- One row per change; the highest version is the current account.
-- The IBAN is encrypted by the application before it gets here.
CREATE TABLE applicant_bank_accounts (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id              BIGINT UNSIGNED NOT NULL,
  applicant_id        BIGINT UNSIGNED NOT NULL,
  version             INT UNSIGNED    NOT NULL,
  iban_encrypted      VARBINARY(255)  NOT NULL,
  encryption_key_id   VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by_user_id  BIGINT UNSIGNED NOT NULL,
  created_at          DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_bank_accounts_version (org_id, applicant_id, version),
  UNIQUE KEY uq_bank_accounts_org_id (org_id, id),
  KEY ix_bank_accounts_creator (org_id, created_by_user_id),
  CONSTRAINT fk_bank_accounts_applicant FOREIGN KEY (org_id, applicant_id) REFERENCES applicants (org_id, id),
  CONSTRAINT fk_bank_accounts_creator FOREIGN KEY (org_id, created_by_user_id) REFERENCES users (org_id, id)
) ENGINE = InnoDB;

CREATE TABLE reviewer_conflicts (
  org_id        BIGINT UNSIGNED NOT NULL,
  user_id       BIGINT UNSIGNED NOT NULL,
  applicant_id  BIGINT UNSIGNED NOT NULL,
  created_at    DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (org_id, user_id, applicant_id),
  KEY ix_conflicts_applicant (org_id, applicant_id),
  CONSTRAINT fk_conflicts_user FOREIGN KEY (org_id, user_id) REFERENCES users (org_id, id),
  CONSTRAINT fk_conflicts_applicant FOREIGN KEY (org_id, applicant_id) REFERENCES applicants (org_id, id)
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------------
-- Funding rounds and review rules
-- ---------------------------------------------------------------------------

CREATE TABLE funding_rounds (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id         BIGINT UNSIGNED NOT NULL,
  name           VARCHAR(200)    NOT NULL,
  currency       CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  budget_minor   BIGINT          NOT NULL,
  awarded_minor  BIGINT          NOT NULL DEFAULT 0,
  closes_local   DATETIME        NOT NULL COMMENT 'What the Admin typed, in the organisation timezone',
  closes_at      DATETIME(3)     NOT NULL COMMENT 'The same moment in UTC; used for every comparison',
  version        INT UNSIGNED    NOT NULL DEFAULT 1,
  created_at     DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at     DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_rounds_org_id (org_id, id),
  KEY ix_rounds_closes (org_id, closes_at),
  CONSTRAINT fk_rounds_org FOREIGN KEY (org_id) REFERENCES organisations (id),
  CONSTRAINT ck_rounds_budget CHECK (budget_minor >= 0),
  CONSTRAINT ck_rounds_within_budget CHECK (awarded_minor >= 0 AND awarded_minor <= budget_minor)
) ENGINE = InnoDB;

CREATE TABLE review_rules (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id            BIGINT UNSIGNED NOT NULL,
  name              VARCHAR(200)    NOT NULL,
  position          INT UNSIGNED    NOT NULL,
  enabled           BOOLEAN         NOT NULL DEFAULT TRUE,
  match_mode        ENUM('all', 'any') NOT NULL COMMENT 'all = AND, any = OR',
  conditions        JSON            NOT NULL COMMENT '[{field, operator, value}], validated by the application',
  outcome           ENUM('require_reviews', 'decline') NOT NULL,
  required_reviews  TINYINT UNSIGNED NULL,
  review_group      ENUM('reviewers', 'admins', 'users') NULL,
  priority          ENUM('low', 'normal', 'high', 'urgent') NULL,
  decline_reason    VARCHAR(1000)   NULL,
  version           INT UNSIGNED    NOT NULL DEFAULT 1,
  deleted_at        DATETIME(3)     NULL,
  created_at        DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at        DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_rules_org_id (org_id, id),
  KEY ix_rules_order (org_id, position, id),
  CONSTRAINT fk_rules_org FOREIGN KEY (org_id) REFERENCES organisations (id),
  CONSTRAINT ck_rules_conditions CHECK (JSON_TYPE(conditions) = 'ARRAY' AND JSON_LENGTH(conditions) >= 1),
  CONSTRAINT ck_rules_outcome CHECK (
    (outcome = 'require_reviews' AND required_reviews IS NOT NULL AND required_reviews BETWEEN 1 AND 4
       AND review_group IS NOT NULL AND priority IS NOT NULL AND decline_reason IS NULL)
    OR
    (outcome = 'decline' AND decline_reason IS NOT NULL
       AND required_reviews IS NULL AND review_group IS NULL AND priority IS NULL)
  )
) ENGINE = InnoDB;

-- The named users of a rule whose review_group is 'users'.
CREATE TABLE review_rule_users (
  org_id   BIGINT UNSIGNED NOT NULL,
  rule_id  BIGINT UNSIGNED NOT NULL,
  user_id  BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (org_id, rule_id, user_id),
  KEY ix_rule_users_user (org_id, user_id),
  CONSTRAINT fk_rule_users_rule FOREIGN KEY (org_id, rule_id) REFERENCES review_rules (org_id, id),
  CONSTRAINT fk_rule_users_user FOREIGN KEY (org_id, user_id) REFERENCES users (org_id, id)
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------------
-- Applications
-- ---------------------------------------------------------------------------

CREATE TABLE applications (
  id                      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id                  BIGINT UNSIGNED NOT NULL,
  round_id                BIGINT UNSIGNED NOT NULL,
  applicant_id            BIGINT UNSIGNED NULL,
  external_reference      VARCHAR(100) COLLATE utf8mb4_0900_bin NULL,

  state                   ENUM('submitted', 'eligibility', 'in_review', 'scored',
                               'awarded', 'declined', 'disbursed') NOT NULL DEFAULT 'submitted',
  processing_status       ENUM('queued', 'processing', 'done', 'failed') NOT NULL DEFAULT 'queued',
  received_at             DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  -- Current values: read from the PDF, then corrected by people.
  applicant_name          VARCHAR(200)    NULL,
  charity_number          VARCHAR(30)     NULL,
  project_title           VARCHAR(300)    NULL,
  amount_requested_minor  BIGINT          NULL,
  project_start_date      DATE            NULL,
  duration_months         SMALLINT UNSIGNED NULL,
  contact_email           VARCHAR(254)    NULL,
  programme               ENUM('education', 'health', 'environment', 'arts_culture', 'community', 'other') NULL,

  assigned_officer_id     BIGINT UNSIGNED NULL,
  late_accepted_at        DATETIME(3)     NULL,
  late_accepted_reason    VARCHAR(1000)   NULL,

  -- Set when the application is sent to review. Copied, so later rule edits change nothing here.
  sent_to_review_at       DATETIME(3)     NULL,
  sent_to_review_by       BIGINT UNSIGNED NULL,
  rule_id                 BIGINT UNSIGNED NULL COMMENT 'NULL after sending = the default rule decided',
  rule_snapshot           JSON            NULL,
  required_reviews        TINYINT UNSIGNED NULL,
  review_group            ENUM('reviewers', 'admins', 'users') NULL,
  priority                ENUM('low', 'normal', 'high', 'urgent') NULL,
  active_reviews          TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Pending plus submitted reviews that count',

  final_score             DECIMAL(4, 2)   NULL,
  awarded_minor           BIGINT          NULL,
  decline_reason          VARCHAR(1000)   NULL,
  decided_at              DATETIME(3)     NULL COMMENT 'When it was awarded or declined',

  version                 INT UNSIGNED    NOT NULL DEFAULT 1,
  updated_at              DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

  PRIMARY KEY (id),
  UNIQUE KEY uq_applications_org_id (org_id, id),
  UNIQUE KEY uq_applications_external_ref (org_id, external_reference),
  KEY ix_applications_received (org_id, received_at, id),
  KEY ix_applications_state (org_id, state, received_at, id),
  KEY ix_applications_round_state (org_id, round_id, state, received_at, id),
  KEY ix_applications_round_received (org_id, round_id, received_at, id),
  KEY ix_applications_round_score (org_id, round_id, final_score, id),
  KEY ix_applications_programme (org_id, programme, received_at, id),
  KEY ix_applications_score (org_id, final_score, id),
  KEY ix_applications_amount (org_id, amount_requested_minor, id),
  KEY ix_applications_inbox (org_id, state, priority DESC, received_at, id),
  KEY ix_applications_updated (org_id, updated_at, id),
  -- These two hold every column their report reads. MySQL doesn't choose them by itself,
  -- so the report queries name them with an INDEX hint.
  KEY ix_applications_decided (org_id, decided_at, received_at),
  KEY ix_applications_budget (org_id, state, round_id, programme, decided_at, awarded_minor),
  KEY ix_applications_applicant (org_id, applicant_id, state),
  KEY ix_applications_officer (org_id, assigned_officer_id),
  KEY ix_applications_sender (org_id, sent_to_review_by),
  KEY ix_applications_rule (org_id, rule_id),

  CONSTRAINT fk_applications_round FOREIGN KEY (org_id, round_id) REFERENCES funding_rounds (org_id, id),
  CONSTRAINT fk_applications_applicant FOREIGN KEY (org_id, applicant_id) REFERENCES applicants (org_id, id),
  CONSTRAINT fk_applications_officer FOREIGN KEY (org_id, assigned_officer_id) REFERENCES users (org_id, id),
  CONSTRAINT fk_applications_sender FOREIGN KEY (org_id, sent_to_review_by) REFERENCES users (org_id, id),
  CONSTRAINT fk_applications_rule FOREIGN KEY (org_id, rule_id) REFERENCES review_rules (org_id, id),

  CONSTRAINT ck_applications_amount CHECK (amount_requested_minor > 0),
  CONSTRAINT ck_applications_award CHECK (awarded_minor > 0 AND awarded_minor <= amount_requested_minor),
  CONSTRAINT ck_applications_score CHECK (final_score BETWEEN 0 AND 10),
  CONSTRAINT ck_applications_places CHECK (active_reviews <= COALESCE(required_reviews, 0)),
  CONSTRAINT ck_applications_late CHECK ((late_accepted_at IS NULL) = (late_accepted_reason IS NULL)),
  CONSTRAINT ck_applications_reviewable CHECK (
    state NOT IN ('in_review', 'scored', 'awarded', 'disbursed')
    OR (applicant_id IS NOT NULL AND amount_requested_minor IS NOT NULL AND programme IS NOT NULL
        AND sent_to_review_at IS NOT NULL AND sent_to_review_by IS NOT NULL
        AND required_reviews BETWEEN 1 AND 4 AND review_group IS NOT NULL AND priority IS NOT NULL)
  ),
  CONSTRAINT ck_applications_scored CHECK (
    state NOT IN ('scored', 'awarded', 'disbursed')
    OR (final_score IS NOT NULL AND active_reviews = required_reviews)
  ),
  CONSTRAINT ck_applications_in_review CHECK (state <> 'in_review' OR final_score IS NULL),
  CONSTRAINT ck_applications_awarded CHECK ((state IN ('awarded', 'disbursed')) = (awarded_minor IS NOT NULL)),
  CONSTRAINT ck_applications_declined CHECK ((state = 'declined') = (decline_reason IS NOT NULL)),
  CONSTRAINT ck_applications_decided CHECK (
    (state IN ('awarded', 'declined', 'disbursed')) = (decided_at IS NOT NULL)
  )
) ENGINE = InnoDB;

-- The uploaded file and what was read from it. Kept apart from applications
-- because the text is large and lists never need it.
CREATE TABLE application_documents (
  org_id             BIGINT UNSIGNED NOT NULL,
  application_id     BIGINT UNSIGNED NOT NULL,
  storage_key        VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  original_filename  VARCHAR(255)    NOT NULL,
  size_bytes         INT UNSIGNED    NOT NULL,
  sha256             BINARY(32)      NOT NULL,
  extracted_text     MEDIUMTEXT      NULL,
  extracted_values   JSON            NULL COMMENT '{field: {value, confidence, sourceText, warning}} exactly as first read',
  extractor_version  SMALLINT UNSIGNED NULL,
  processing_error   VARCHAR(1000)   NULL,
  processed_at       DATETIME(3)     NULL,
  PRIMARY KEY (org_id, application_id),
  CONSTRAINT fk_documents_application FOREIGN KEY (org_id, application_id) REFERENCES applications (org_id, id),
  CONSTRAINT ck_documents_size CHECK (size_bytes BETWEEN 1 AND 10485760)
) ENGINE = InnoDB;

-- Copy of the rule's named users at the moment the application was sent to review.
CREATE TABLE application_review_users (
  org_id          BIGINT UNSIGNED NOT NULL,
  application_id  BIGINT UNSIGNED NOT NULL,
  user_id         BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (org_id, application_id, user_id),
  KEY ix_review_users_user (org_id, user_id),
  CONSTRAINT fk_review_users_application FOREIGN KEY (org_id, application_id) REFERENCES applications (org_id, id),
  CONSTRAINT fk_review_users_user FOREIGN KEY (org_id, user_id) REFERENCES users (org_id, id)
) ENGINE = InnoDB;

CREATE TABLE reviews (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id              BIGINT UNSIGNED NOT NULL,
  application_id      BIGINT UNSIGNED NOT NULL,
  reviewer_id         BIGINT UNSIGNED NOT NULL,
  status              ENUM('pending', 'submitted', 'void') NOT NULL DEFAULT 'pending',
  impact              TINYINT UNSIGNED NULL,
  feasibility         TINYINT UNSIGNED NULL,
  value_for_money     TINYINT UNSIGNED NULL,
  -- 50% / 30% / 20% in tenths of a point: exact whole numbers from 0 to 100.
  score_tenths        TINYINT UNSIGNED GENERATED ALWAYS AS (5 * impact + 3 * feasibility + 2 * value_for_money) VIRTUAL,
  void_reason         ENUM('conflict', 'moved', 'reviewer_removed') NULL,
  created_at          DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  submitted_at        DATETIME(3)     NULL,
  voided_at           DATETIME(3)     NULL,
  -- NULL once void, so the unique key below only covers reviews that count.
  active_reviewer_id  BIGINT UNSIGNED GENERATED ALWAYS AS (IF(status = 'void', NULL, reviewer_id)) VIRTUAL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_reviews_one_active (org_id, application_id, active_reviewer_id),
  KEY ix_reviews_reviewer (org_id, reviewer_id, status, application_id),
  CONSTRAINT fk_reviews_application FOREIGN KEY (org_id, application_id) REFERENCES applications (org_id, id),
  CONSTRAINT fk_reviews_reviewer FOREIGN KEY (org_id, reviewer_id) REFERENCES users (org_id, id),
  CONSTRAINT ck_reviews_range CHECK (impact <= 10 AND feasibility <= 10 AND value_for_money <= 10),
  CONSTRAINT ck_reviews_submitted CHECK (
    status <> 'submitted'
    OR (impact IS NOT NULL AND feasibility IS NOT NULL AND value_for_money IS NOT NULL AND submitted_at IS NOT NULL)
  ),
  CONSTRAINT ck_reviews_void CHECK ((status = 'void') = (void_reason IS NOT NULL AND voided_at IS NOT NULL))
) ENGINE = InnoDB;

-- What people write to each other about an application. Nobody can change or delete a comment, so
-- an answer never stands below something that was reworded later.
CREATE TABLE application_comments (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id          BIGINT UNSIGNED NOT NULL,
  application_id  BIGINT UNSIGNED NOT NULL,
  author_id       BIGINT UNSIGNED NOT NULL,
  body            VARCHAR(2000)   NOT NULL,
  created_at      DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_comments_org_id (org_id, id),
  KEY ix_comments_application (org_id, application_id, id),
  KEY ix_comments_author (org_id, author_id),
  CONSTRAINT fk_comments_application FOREIGN KEY (org_id, application_id) REFERENCES applications (org_id, id),
  CONSTRAINT fk_comments_author FOREIGN KEY (org_id, author_id) REFERENCES users (org_id, id),
  CONSTRAINT ck_comments_body CHECK (body <> '')
) ENGINE = InnoDB;

-- Whom a comment mentions. The text has their names as they were when it was written.
CREATE TABLE comment_mentions (
  org_id      BIGINT UNSIGNED NOT NULL,
  comment_id  BIGINT UNSIGNED NOT NULL,
  user_id     BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (org_id, comment_id, user_id),
  KEY ix_comment_mentions_user (org_id, user_id),
  CONSTRAINT fk_comment_mentions_comment FOREIGN KEY (org_id, comment_id) REFERENCES application_comments (org_id, id),
  CONSTRAINT fk_comment_mentions_user FOREIGN KEY (org_id, user_id) REFERENCES users (org_id, id)
) ENGINE = InnoDB;

-- The primary key allows one payment per application.
CREATE TABLE payments (
  org_id                  BIGINT UNSIGNED NOT NULL,
  application_id          BIGINT UNSIGNED NOT NULL,
  reference               VARCHAR(100) COLLATE utf8mb4_0900_bin NOT NULL,
  bank_account_id         BIGINT UNSIGNED NULL COMMENT 'The exact account version the Admin was shown',
  recorded_by_user_id     BIGINT UNSIGNED NULL,
  recorded_by_api_key_id  BIGINT UNSIGNED NULL,
  paid_at                 DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (org_id, application_id),
  KEY ix_payments_bank_account (org_id, bank_account_id),
  KEY ix_payments_user (org_id, recorded_by_user_id),
  KEY ix_payments_api_key (org_id, recorded_by_api_key_id),
  KEY ix_payments_paid (org_id, paid_at),
  CONSTRAINT fk_payments_application FOREIGN KEY (org_id, application_id) REFERENCES applications (org_id, id),
  CONSTRAINT fk_payments_bank_account FOREIGN KEY (org_id, bank_account_id) REFERENCES applicant_bank_accounts (org_id, id),
  CONSTRAINT fk_payments_user FOREIGN KEY (org_id, recorded_by_user_id) REFERENCES users (org_id, id),
  CONSTRAINT fk_payments_api_key FOREIGN KEY (org_id, recorded_by_api_key_id) REFERENCES api_keys (org_id, id),
  CONSTRAINT ck_payments_one_actor CHECK ((recorded_by_user_id IS NULL) <> (recorded_by_api_key_id IS NULL))
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------------
-- History, webhooks, exports and background jobs
-- ---------------------------------------------------------------------------

-- Append-only: the triggers at the end of this file refuse updates and deletes.
CREATE TABLE audit_events (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id            BIGINT UNSIGNED NOT NULL,
  actor_type        ENUM('user', 'api_key', 'system') NOT NULL,
  actor_user_id     BIGINT UNSIGNED NULL,
  actor_api_key_id  BIGINT UNSIGNED NULL,
  action            VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  entity_type       VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  entity_id         BIGINT UNSIGNED NOT NULL COMMENT 'For a conflict: the reviewer; the applicant is in changes',
  application_id    BIGINT UNSIGNED NULL COMMENT 'Set for anything that belongs in one application''s history',
  changes           JSON            NULL COMMENT '{field: {from, to}}; never holds an IBAN, password, key or secret',
  request_id        VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at        DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_audit_org (org_id, id),
  KEY ix_audit_application (org_id, application_id, id),
  KEY ix_audit_user (org_id, actor_user_id),
  KEY ix_audit_api_key (org_id, actor_api_key_id),
  KEY ix_audit_type (org_id, entity_type, id),
  CONSTRAINT fk_audit_org FOREIGN KEY (org_id) REFERENCES organisations (id),
  CONSTRAINT fk_audit_application FOREIGN KEY (org_id, application_id) REFERENCES applications (org_id, id),
  CONSTRAINT fk_audit_user FOREIGN KEY (org_id, actor_user_id) REFERENCES users (org_id, id),
  CONSTRAINT fk_audit_api_key FOREIGN KEY (org_id, actor_api_key_id) REFERENCES api_keys (org_id, id),
  CONSTRAINT ck_audit_actor CHECK (
    (actor_type = 'user' AND actor_user_id IS NOT NULL AND actor_api_key_id IS NULL)
    OR (actor_type = 'api_key' AND actor_api_key_id IS NOT NULL AND actor_user_id IS NULL)
    OR (actor_type = 'system' AND actor_user_id IS NULL AND actor_api_key_id IS NULL)
  )
) ENGINE = InnoDB;

CREATE TABLE webhook_endpoints (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id             BIGINT UNSIGNED NOT NULL,
  url                VARCHAR(2000)   NOT NULL,
  secret_encrypted   VARBINARY(255)  NOT NULL,
  encryption_key_id  VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  enabled            BOOLEAN         NOT NULL DEFAULT TRUE,
  deleted_at         DATETIME(3)     NULL,
  created_at         DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at         DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_webhooks_org_id (org_id, id),
  CONSTRAINT fk_webhooks_org FOREIGN KEY (org_id) REFERENCES organisations (id)
) ENGINE = InnoDB;

CREATE TABLE webhook_endpoint_events (
  org_id       BIGINT UNSIGNED NOT NULL,
  endpoint_id  BIGINT UNSIGNED NOT NULL,
  event_type   ENUM('application.status_changed', 'application.awarded', 'application.disbursed') NOT NULL,
  PRIMARY KEY (org_id, endpoint_id, event_type),
  CONSTRAINT fk_webhook_events_endpoint FOREIGN KEY (org_id, endpoint_id) REFERENCES webhook_endpoints (org_id, id)
) ENGINE = InnoDB;

CREATE TABLE webhook_deliveries (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id            BIGINT UNSIGNED NOT NULL,
  endpoint_id       BIGINT UNSIGNED NOT NULL,
  application_id    BIGINT UNSIGNED NOT NULL,
  event_id          CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'Same on every retry; receivers use it to ignore repeats',
  event_type        ENUM('application.status_changed', 'application.awarded', 'application.disbursed') NOT NULL,
  payload           JSON            NOT NULL,
  status            ENUM('pending', 'delivered', 'failed') NOT NULL DEFAULT 'pending',
  attempts          SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  last_status_code  SMALLINT UNSIGNED NULL,
  last_error        VARCHAR(500)    NULL,
  created_at        DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  delivered_at      DATETIME(3)     NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_deliveries_event (endpoint_id, event_id),
  KEY ix_deliveries_endpoint (org_id, endpoint_id, id),
  KEY ix_deliveries_application (org_id, application_id),
  CONSTRAINT fk_deliveries_endpoint FOREIGN KEY (org_id, endpoint_id) REFERENCES webhook_endpoints (org_id, id),
  CONSTRAINT fk_deliveries_application FOREIGN KEY (org_id, application_id) REFERENCES applications (org_id, id)
) ENGINE = InnoDB;

CREATE TABLE exports (
  id                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id                BIGINT UNSIGNED NOT NULL,
  requested_by_user_id  BIGINT UNSIGNED NOT NULL,
  filters               JSON            NOT NULL,
  status                ENUM('queued', 'running', 'ready', 'failed') NOT NULL DEFAULT 'queued',
  rows_written          INT UNSIGNED    NOT NULL DEFAULT 0,
  storage_key           VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at            DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  finished_at           DATETIME(3)     NULL,
  expires_at            DATETIME(3)     NULL,
  PRIMARY KEY (id),
  KEY ix_exports_user (org_id, requested_by_user_id, id),
  CONSTRAINT fk_exports_user FOREIGN KEY (org_id, requested_by_user_id) REFERENCES users (org_id, id),
  CONSTRAINT ck_exports_ready CHECK (status <> 'ready' OR storage_key IS NOT NULL)
) ENGINE = InnoDB;

-- The background queue. A job is inserted in the same transaction as the change
-- that needs it, claimed with FOR UPDATE SKIP LOCKED, and deleted when done.
CREATE TABLE jobs (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  queue         ENUM('extraction', 'email', 'webhook', 'export', 'maintenance') NOT NULL,
  payload       JSON            NOT NULL,
  status        ENUM('ready', 'running', 'dead') NOT NULL DEFAULT 'ready',
  run_at        DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT 'While running: when the lease ends',
  attempts      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  max_attempts  TINYINT UNSIGNED NOT NULL DEFAULT 8,
  locked_by     VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  last_error    VARCHAR(1000)   NULL,
  created_at    DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_jobs_claim (queue, status, run_at, id)
) ENGINE = InnoDB;

CREATE TRIGGER audit_events_no_update BEFORE UPDATE ON audit_events
  FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_events is append-only';

CREATE TRIGGER audit_events_no_delete BEFORE DELETE ON audit_events
  FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_events is append-only';
