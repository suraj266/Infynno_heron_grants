-- Copy of the rule's named users at the moment the application was sent to review.
CREATE TABLE application_review_users (
  org_id          BIGINT UNSIGNED NOT NULL,
  application_id  BIGINT UNSIGNED NOT NULL,
  user_id         BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (org_id, application_id, user_id),
  KEY ix_review_users_user (org_id, user_id),
  CONSTRAINT fk_review_users_application FOREIGN KEY (org_id, application_id) REFERENCES applications (org_id, id),
  CONSTRAINT fk_review_users_user FOREIGN KEY (org_id, user_id) REFERENCES users (org_id, id)
) ENGINE = InnoDB;
