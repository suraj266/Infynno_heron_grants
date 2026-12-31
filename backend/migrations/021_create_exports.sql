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
