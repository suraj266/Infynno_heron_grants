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
