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
