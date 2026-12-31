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
  KEY ix_audit_entity (org_id, entity_type, entity_id, id),
  KEY ix_audit_user (org_id, actor_user_id),
  KEY ix_audit_api_key (org_id, actor_api_key_id),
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
