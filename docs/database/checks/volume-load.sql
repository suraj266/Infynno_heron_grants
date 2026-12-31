-- 200,000 applications in one organisation, spread over 20 rounds and about 280 days.
SET SESSION cte_max_recursion_depth = 300000;
SET SESSION unique_checks = 0;
INSERT INTO organisations (id, name) VALUES (1, 'Volume');
INSERT INTO roles (id, org_id, code, name) VALUES (1, 1, 'officer', 'Officer'), (2, 1, 'reviewer', 'Reviewer'), (3, 1, 'admin', 'Admin');
INSERT INTO users (id, org_id, email, name, password_hash, role_id)
  WITH RECURSIVE n AS (SELECT 1 AS i UNION ALL SELECT i + 1 FROM n WHERE i < 60)
  SELECT i, 1, CONCAT('u', i, '@v.test'), CONCAT('User ', i), 'x', IF(i <= 10, 1, 2) FROM n;
INSERT INTO applicants (id, org_id, name, type)
  WITH RECURSIVE n AS (SELECT 1 AS i UNION ALL SELECT i + 1 FROM n WHERE i < 5000)
  SELECT i, 1, CONCAT('Applicant ', i), 1 + i % 4 FROM n;
INSERT INTO reviewer_conflicts (user_id, applicant_id, org_id)
  SELECT u.id, a.id, 1 FROM users u JOIN applicants a ON a.id % 250 = u.id WHERE u.role_id = 2;
INSERT INTO funding_rounds (id, org_id, name, currency, budget_minor, closes_local, closes_at)
  WITH RECURSIVE n AS (SELECT 1 AS i UNION ALL SELECT i + 1 FROM n WHERE i < 20)
  SELECT i, 1, CONCAT('Round ', i), 'GBP', 100000000000, '2026-12-01 17:00:00', '2026-12-01 17:00:00' FROM n;
INSERT INTO applications (id, org_id, round_id, applicant_id, state, processing_status, received_at, applicant_name,
    project_title, amount_requested_minor, programme, assigned_officer_id, sent_to_review_at, sent_to_review_by,
    required_reviews, review_group, priority, active_reviews, final_score, awarded_minor, decline_reason, decided_at, updated_at)
  WITH RECURSIVE n AS (SELECT 1 AS i UNION ALL SELECT i + 1 FROM n WHERE i < 200000),
  s AS (SELECT i, CRC32(i) AS h, CRC32(CONCAT(i, 's')) % 20 AS b, '2026-12-28' - INTERVAL (200000 - i) * 2 MINUTE AS r FROM n),
  t AS (SELECT *, CASE WHEN b = 0 THEN 'submitted' WHEN b = 1 THEN 'eligibility' WHEN b <= 4 THEN 'in_review' WHEN b <= 7 THEN 'scored'
                       WHEN b <= 12 THEN 'awarded' WHEN b <= 16 THEN 'declined' ELSE 'disbursed' END AS st FROM s)
  SELECT i, 1, 1 + (i - 1) DIV 10000, 1 + h % 5000, st, 'done', r, CONCAT('Applicant ', 1 + h % 5000),
    CONCAT('Project ', i), 100000 + h % 5000000, 1 + h % 6, 1 + h % 10,
    IF(b >= 2, r + INTERVAL 1 DAY, NULL), IF(b >= 2, 1 + h % 10, NULL), IF(b >= 2, 2, NULL), IF(b >= 2, 'reviewers', NULL),
    IF(b >= 2, 1 + h % 4, NULL), CASE WHEN b < 2 THEN 0 WHEN b <= 4 THEN h % 2 ELSE 2 END,
    IF(b >= 5, (h % 1001) / 100, NULL), IF(b BETWEEN 8 AND 12 OR b >= 17, 100000, NULL),
    IF(b BETWEEN 13 AND 16, 'Not a priority for this round', NULL), IF(b >= 8, r + INTERVAL 1 + h % 40 DAY, NULL), r
  FROM t;
UPDATE funding_rounds f JOIN (SELECT round_id, SUM(awarded_minor) AS total FROM applications GROUP BY round_id) a
  ON a.round_id = f.id SET f.awarded_minor = a.total;
INSERT INTO reviews (org_id, application_id, reviewer_id, status, impact, feasibility, value_for_money, created_at, submitted_at)
  SELECT 1, a.id, 11 + (a.id + k.slot * 7) % 50, IF(a.state = 'in_review', 'pending', 'submitted'),
    IF(a.state = 'in_review', NULL, a.id % 11), IF(a.state = 'in_review', NULL, a.id % 7), IF(a.state = 'in_review', NULL, a.id % 9),
    a.sent_to_review_at, IF(a.state = 'in_review', NULL, a.sent_to_review_at + INTERVAL 3 DAY)
  FROM applications a JOIN (SELECT 1 AS slot UNION ALL SELECT 2) k ON k.slot <= a.active_reviews;
ANALYZE TABLE applications, reviews, funding_rounds, reviewer_conflicts;
