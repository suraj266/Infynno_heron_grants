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
