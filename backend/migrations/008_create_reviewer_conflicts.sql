CREATE TABLE reviewer_conflicts (
  org_id        BIGINT UNSIGNED NOT NULL,
  user_id       BIGINT UNSIGNED NOT NULL,
  applicant_id  BIGINT UNSIGNED NOT NULL,
  created_at    DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (org_id, user_id, applicant_id),
  KEY ix_conflicts_applicant (org_id, applicant_id),
  CONSTRAINT fk_conflicts_user FOREIGN KEY (org_id, user_id) REFERENCES users (org_id, id),
  CONSTRAINT fk_conflicts_applicant FOREIGN KEY (org_id, applicant_id) REFERENCES applicants (org_id, id)
) ENGINE = InnoDB;
