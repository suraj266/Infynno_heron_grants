CREATE TABLE applicants (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id      BIGINT UNSIGNED NOT NULL,
  name        VARCHAR(200)    NOT NULL,
  type        ENUM('charity', 'social_enterprise', 'community_group', 'school') NOT NULL,
  version     INT UNSIGNED    NOT NULL DEFAULT 1,
  created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_applicants_org_id (org_id, id),
  KEY ix_applicants_name (org_id, name),
  CONSTRAINT fk_applicants_org FOREIGN KEY (org_id) REFERENCES organisations (id)
) ENGINE = InnoDB;
