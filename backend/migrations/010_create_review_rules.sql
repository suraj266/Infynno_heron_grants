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
