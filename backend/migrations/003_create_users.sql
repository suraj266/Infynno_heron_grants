CREATE TABLE users (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id          BIGINT UNSIGNED NOT NULL,
  email           VARCHAR(254)    NOT NULL,
  name            VARCHAR(200)    NOT NULL,
  password_hash   VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  role_id         BIGINT UNSIGNED NOT NULL,
  timezone        VARCHAR(64)     NOT NULL DEFAULT 'Europe/London',
  deactivated_at  DATETIME(3)     NULL,
  created_at      DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_org_id (org_id, id),
  KEY ix_users_org_role (org_id, role_id),
  CONSTRAINT fk_users_org FOREIGN KEY (org_id) REFERENCES organisations (id),
  CONSTRAINT fk_users_role FOREIGN KEY (org_id, role_id) REFERENCES roles (org_id, id)
) ENGINE = InnoDB;
