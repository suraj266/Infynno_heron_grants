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
