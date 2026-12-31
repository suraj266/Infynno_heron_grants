-- Whom a comment mentions. The text has their names as they were when it was written.
CREATE TABLE comment_mentions (
  org_id      BIGINT UNSIGNED NOT NULL,
  comment_id  BIGINT UNSIGNED NOT NULL,
  user_id     BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (org_id, comment_id, user_id),
  KEY ix_comment_mentions_user (org_id, user_id),
  CONSTRAINT fk_comment_mentions_comment FOREIGN KEY (org_id, comment_id) REFERENCES application_comments (org_id, id),
  CONSTRAINT fk_comment_mentions_user FOREIGN KEY (org_id, user_id) REFERENCES users (org_id, id)
) ENGINE = InnoDB;
