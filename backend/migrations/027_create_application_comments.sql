-- What people write to each other about an application. Nobody can change or delete a comment, so
-- an answer never stands below something that was reworded later.
CREATE TABLE application_comments (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id          BIGINT UNSIGNED NOT NULL,
  application_id  BIGINT UNSIGNED NOT NULL,
  author_id       BIGINT UNSIGNED NOT NULL,
  body            VARCHAR(2000)   NOT NULL,
  created_at      DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_comments_org_id (org_id, id),
  KEY ix_comments_application (org_id, application_id, id),
  KEY ix_comments_author (org_id, author_id),
  CONSTRAINT fk_comments_application FOREIGN KEY (org_id, application_id) REFERENCES applications (org_id, id),
  CONSTRAINT fk_comments_author FOREIGN KEY (org_id, author_id) REFERENCES users (org_id, id),
  CONSTRAINT ck_comments_body CHECK (body <> '')
) ENGINE = InnoDB;
