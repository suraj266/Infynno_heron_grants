-- Every organisation has exactly three rows here, one for each built-in role. Users point at a
-- row instead of holding the role themselves, so custom roles can be added later without
-- changing users (decision 18). What each role may do is defined in shared/src/permissions.ts.
CREATE TABLE roles (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id      BIGINT UNSIGNED NOT NULL,
  code        ENUM('officer', 'reviewer', 'admin') NOT NULL COMMENT 'The built-in role. A custom role would have NULL here',
  name        VARCHAR(100)    NOT NULL COMMENT 'Shown to people',
  created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_roles_org_id (org_id, id),
  UNIQUE KEY uq_roles_code (org_id, code),
  UNIQUE KEY uq_roles_name (org_id, name),
  CONSTRAINT fk_roles_org FOREIGN KEY (org_id) REFERENCES organisations (id)
) ENGINE = InnoDB;
