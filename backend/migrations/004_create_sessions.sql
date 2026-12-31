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
