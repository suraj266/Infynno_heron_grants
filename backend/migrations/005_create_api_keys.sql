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
