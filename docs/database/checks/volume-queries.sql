-- One query per line: label | SQL. check.sh runs EXPLAIN ANALYZE on each.
List, newest first|SELECT id FROM applications WHERE org_id = 1 ORDER BY received_at DESC, id DESC LIMIT 51
List, 100,000 rows in (keyset)|SELECT id FROM applications WHERE org_id = 1 AND (received_at < '2026-08-11' OR (received_at = '2026-08-11' AND id < 100000)) ORDER BY received_at DESC, id DESC LIMIT 51
List, 100,000 rows in (OFFSET, for comparison)|SELECT id, project_title FROM applications WHERE org_id = 1 ORDER BY received_at DESC, id DESC LIMIT 51 OFFSET 100000
Filter by state|SELECT id FROM applications WHERE org_id = 1 AND state = 'scored' ORDER BY received_at DESC, id DESC LIMIT 51
Filter by round and state|SELECT id FROM applications WHERE org_id = 1 AND round_id = 7 AND state = 'scored' ORDER BY received_at DESC, id DESC LIMIT 51
Filter by programme and state|SELECT id FROM applications WHERE org_id = 1 AND programme = 'health' AND state = 'scored' ORDER BY received_at DESC, id DESC LIMIT 51
Sort by final score|SELECT id, final_score FROM applications WHERE org_id = 1 AND final_score IS NOT NULL ORDER BY final_score DESC, id DESC LIMIT 51
Sort by amount requested|SELECT id FROM applications WHERE org_id = 1 AND amount_requested_minor IS NOT NULL ORDER BY amount_requested_minor DESC, id DESC LIMIT 51
Round sorted by final score|SELECT id, final_score FROM applications WHERE org_id = 1 AND round_id = 7 AND final_score IS NOT NULL ORDER BY final_score DESC, id DESC LIMIT 51
One week, sorted by final score|SELECT id, final_score FROM applications WHERE org_id = 1 AND received_at >= '2026-06-01' AND received_at < '2026-06-08' AND final_score IS NOT NULL ORDER BY final_score DESC, id DESC LIMIT 51
Filter by reviewer|SELECT a.id FROM applications a WHERE a.org_id = 1 AND EXISTS (SELECT 1 FROM reviews r WHERE r.org_id = 1 AND r.application_id = a.id AND r.reviewer_id = 20 AND r.status IN ('pending', 'submitted')) ORDER BY a.received_at DESC, a.id DESC LIMIT 51
Reviewer inbox, by priority|SELECT a.id FROM applications a WHERE a.org_id = 1 AND a.state = 'in_review' AND a.active_reviews < a.required_reviews AND (a.review_group = 'reviewers' OR (a.review_group = 'users' AND EXISTS (SELECT 1 FROM application_review_users u WHERE u.org_id = 1 AND u.application_id = a.id AND u.user_id = 20))) AND a.sent_to_review_by <> 20 AND NOT EXISTS (SELECT 1 FROM reviewer_conflicts c WHERE c.org_id = 1 AND c.user_id = 20 AND c.applicant_id = a.applicant_id) AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.org_id = 1 AND r.application_id = a.id AND r.reviewer_id = 20) ORDER BY a.priority DESC, a.received_at, a.id LIMIT 51
API changed since|SELECT id FROM applications WHERE org_id = 1 AND updated_at >= '2026-10-01' ORDER BY updated_at, id LIMIT 101
API changed since, one state|SELECT id FROM applications WHERE org_id = 1 AND state = 'awarded' AND updated_at >= '2026-10-01' ORDER BY updated_at, id LIMIT 101
API one round and state|SELECT id FROM applications WHERE org_id = 1 AND round_id = 7 AND state = 'awarded' ORDER BY updated_at, id LIMIT 101
Count, capped at 10,001|SELECT COUNT(*) FROM (SELECT 1 FROM applications WHERE org_id = 1 AND state = 'awarded' LIMIT 10001) c
Report: round ranking (10,000 in round)|SELECT id, final_score, RANK() OVER (ORDER BY final_score DESC) FROM applications WHERE org_id = 1 AND round_id = 7 AND final_score IS NOT NULL
Report: budget use by programme|SELECT /*+ INDEX(applications ix_applications_budget) */ round_id, programme, SUM(awarded_minor), SUM(IF(state = 'disbursed', awarded_minor, 0)) FROM applications WHERE org_id = 1 AND state IN ('awarded', 'disbursed') GROUP BY round_id, programme
Report: average days to decision|SELECT /*+ INDEX(applications ix_applications_decided) */ AVG(TIMESTAMPDIFF(SECOND, received_at, decided_at)) / 86400 FROM applications WHERE org_id = 1 AND decided_at IS NOT NULL
Report: pending reviews per reviewer|SELECT reviewer_id, COUNT(*) FROM reviews WHERE org_id = 1 AND status = 'pending' GROUP BY reviewer_id
Export, one 5,000-row page|SELECT * FROM applications WHERE org_id = 1 AND id > 100000 ORDER BY id LIMIT 5000
