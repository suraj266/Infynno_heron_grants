-- The named users of a rule whose review_group is 'users'.
CREATE TABLE review_rule_users (
  org_id   BIGINT UNSIGNED NOT NULL,
  rule_id  BIGINT UNSIGNED NOT NULL,
  user_id  BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (org_id, rule_id, user_id),
  KEY ix_rule_users_user (org_id, user_id),
  CONSTRAINT fk_rule_users_rule FOREIGN KEY (org_id, rule_id) REFERENCES review_rules (org_id, id),
  CONSTRAINT fk_rule_users_user FOREIGN KEY (org_id, user_id) REFERENCES users (org_id, id)
) ENGINE = InnoDB;
