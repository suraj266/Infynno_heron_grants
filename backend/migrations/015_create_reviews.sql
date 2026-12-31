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
