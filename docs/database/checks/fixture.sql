-- Two small organisations, used by the constraint and concurrency checks.
INSERT INTO organisations (id, name) VALUES (1, 'Org One'), (2, 'Org Two');
INSERT INTO roles (id, org_id, code, name) VALUES
  (1, 1, 'officer', 'Officer'), (2, 1, 'reviewer', 'Reviewer'), (3, 1, 'admin', 'Admin'),
  (4, 2, 'officer', 'Officer'), (5, 2, 'reviewer', 'Reviewer'), (6, 2, 'admin', 'Admin');
INSERT INTO users (id, org_id, email, name, password_hash, role_id) VALUES
  (1, 1, 'officer@one.test', 'Officer One', 'x', 1),
  (2, 1, 'admin@one.test', 'Admin One', 'x', 3),
  (9, 2, 'officer@two.test', 'Officer Two', 'x', 4);
INSERT INTO users (id, org_id, email, name, password_hash, role_id)
  WITH RECURSIVE n AS (SELECT 11 AS i UNION ALL SELECT i + 1 FROM n WHERE i < 20)
  SELECT i, 1, CONCAT('reviewer', i, '@one.test'), CONCAT('Reviewer ', i), 'x', 2 FROM n;
INSERT INTO applicants (id, org_id, name, type) VALUES (1, 1, 'Lantern', 'charity'), (2, 2, 'Other org applicant', 'school');
INSERT INTO funding_rounds (id, org_id, name, currency, budget_minor, awarded_minor, closes_local, closes_at) VALUES
  (1, 1, 'Round A', 'GBP', 10000, 8000, '2027-01-31 17:00:00', '2027-01-31 17:00:00'),
  (2, 2, 'Round B', 'GBP', 10000, 0, '2027-01-31 17:00:00', '2027-01-31 17:00:00');
-- 1 to 10: scored, ready to award. 11: in review with two places. 12: eligibility.
INSERT INTO applications (id, org_id, round_id, applicant_id, state, amount_requested_minor, programme,
    sent_to_review_at, sent_to_review_by, required_reviews, review_group, priority, active_reviews, final_score)
  WITH RECURSIVE n AS (SELECT 1 AS i UNION ALL SELECT i + 1 FROM n WHERE i < 10)
  SELECT i, 1, 1, 1, 'scored', 1500, 'health', NOW(3), 1, 2, 'reviewers', 'normal', 2, 7.50 FROM n;
INSERT INTO applications (id, org_id, round_id, applicant_id, state, amount_requested_minor, programme,
    sent_to_review_at, sent_to_review_by, required_reviews, review_group, priority) VALUES
  (11, 1, 1, 1, 'in_review', 1500, 'health', NOW(3), 1, 2, 'reviewers', 'normal');
INSERT INTO applications (id, org_id, round_id, state, external_reference) VALUES (12, 1, 1, 'eligibility', 'PORTAL-1');
INSERT INTO audit_events (id, org_id, actor_type, action, entity_type, entity_id) VALUES (1, 1, 'system', 'seed', 'organisation', 1);
INSERT INTO jobs (queue, payload) WITH RECURSIVE n AS (SELECT 1 AS i UNION ALL SELECT i + 1 FROM n WHERE i < 10)
  SELECT 'email', JSON_OBJECT('n', i) FROM n;
