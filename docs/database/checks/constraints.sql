-- Each line tries something the schema must refuse (or accept) and checks that
-- the refusal comes from the constraint we expect, not from some other error.
CREATE TABLE check_results (id INT AUTO_INCREMENT PRIMARY KEY, label VARCHAR(200), ok BOOLEAN, detail VARCHAR(500));
DELIMITER //
CREATE PROCEDURE attempt(IN label VARCHAR(200), IN expected VARCHAR(100), IN statement_text TEXT)
BEGIN
  DECLARE message TEXT DEFAULT NULL;
  DECLARE CONTINUE HANDLER FOR SQLEXCEPTION GET DIAGNOSTICS CONDITION 1 message = MESSAGE_TEXT;
  SET @s = statement_text;
  PREPARE p FROM @s;
  IF message IS NULL THEN EXECUTE p; DEALLOCATE PREPARE p; END IF;
  INSERT INTO check_results (label, ok, detail) VALUES (label,
    IF(expected = 'accepted', message IS NULL, message IS NOT NULL AND LOCATE(expected, message) > 0),
    LEFT(COALESCE(message, 'accepted'), 500));
END //
DELIMITER ;

CALL attempt('Application cannot use another organisation''s round', 'fk_applications_round',
  'INSERT INTO applications (org_id, round_id) VALUES (1, 2)');
CALL attempt('Application cannot use another organisation''s applicant', 'fk_applications_applicant',
  'UPDATE applications SET applicant_id = 2 WHERE id = 12');
CALL attempt('Review cannot be given to another organisation''s user', 'fk_reviews_reviewer',
  'INSERT INTO reviews (org_id, application_id, reviewer_id) VALUES (1, 11, 9)');
CALL attempt('User cannot have another organisation''s role', 'fk_users_role',
  'UPDATE users SET role_id = 5 WHERE id = 1');
CALL attempt('An organisation cannot have the same built-in role twice', 'uq_roles_code',
  'INSERT INTO roles (org_id, code, name) VALUES (1, ''officer'', ''Second officer'')');
CALL attempt('Awards cannot exceed the round budget', 'ck_rounds_within_budget',
  'UPDATE funding_rounds SET awarded_minor = 10001 WHERE id = 1');
CALL attempt('Budget cannot be lowered below what is awarded', 'ck_rounds_within_budget',
  'UPDATE funding_rounds SET budget_minor = 7999 WHERE id = 1');
CALL attempt('Award cannot exceed the amount requested', 'ck_applications_award',
  'UPDATE applications SET state = ''awarded'', awarded_minor = 1501, decided_at = NOW(3) WHERE id = 1');
CALL attempt('Award up to the amount requested is accepted', 'accepted',
  'UPDATE applications SET state = ''awarded'', awarded_minor = 1500, decided_at = NOW(3) WHERE id = 1');
CALL attempt('Cannot be scored without a final score', 'ck_applications_scored',
  'UPDATE applications SET final_score = NULL WHERE id = 2');
CALL attempt('Cannot be declined without a reason', 'ck_applications_declined',
  'UPDATE applications SET state = ''declined'', decided_at = NOW(3) WHERE id = 2');
CALL attempt('Cannot go to review without an applicant', 'ck_applications_reviewable',
  'UPDATE applications SET state = ''in_review'' WHERE id = 12');
CALL attempt('More active reviews than places', 'ck_applications_places',
  'UPDATE applications SET active_reviews = 3 WHERE id = 11');
CALL attempt('First review by reviewer 11', 'accepted',
  'INSERT INTO reviews (id, org_id, application_id, reviewer_id) VALUES (100, 1, 11, 11)');
CALL attempt('Same reviewer cannot hold two active reviews', 'uq_reviews_one_active',
  'INSERT INTO reviews (org_id, application_id, reviewer_id) VALUES (1, 11, 11)');
CALL attempt('A void review frees the reviewer key', 'accepted',
  'UPDATE reviews SET status = ''void'', void_reason = ''moved'', voided_at = NOW(3) WHERE id = 100');
CALL attempt('New review after the void one', 'accepted',
  'INSERT INTO reviews (id, org_id, application_id, reviewer_id) VALUES (101, 1, 11, 11)');
CALL attempt('Score above 10', 'ck_reviews_range', 'UPDATE reviews SET impact = 11 WHERE id = 101');
CALL attempt('Submitted without all three scores', 'ck_reviews_submitted',
  'UPDATE reviews SET status = ''submitted'', impact = 5, submitted_at = NOW(3) WHERE id = 101');
CALL attempt('Repeated external reference in one organisation', 'uq_applications_external_ref',
  'INSERT INTO applications (org_id, round_id, external_reference) VALUES (1, 1, ''PORTAL-1'')');
CALL attempt('Same external reference in another organisation', 'accepted',
  'INSERT INTO applications (org_id, round_id, external_reference) VALUES (2, 2, ''PORTAL-1'')');
CALL attempt('One payment per application', 'accepted',
  'INSERT INTO payments (application_id, org_id, reference, recorded_by_user_id) VALUES (1, 1, ''PAY-1'', 2)');
CALL attempt('Second payment for the same application', 'payments.PRIMARY',
  'INSERT INTO payments (application_id, org_id, reference, recorded_by_user_id) VALUES (1, 1, ''PAY-2'', 2)');
CALL attempt('Rule needing 5 reviews', 'ck_rules_outcome',
  'INSERT INTO review_rules (org_id, name, position, match_mode, conditions, outcome, required_reviews, review_group, priority) VALUES (1, ''r'', 1, ''all'', ''[{}]'', ''require_reviews'', 5, ''reviewers'', ''high'')');
CALL attempt('Decline rule without a reason', 'ck_rules_outcome',
  'INSERT INTO review_rules (org_id, name, position, match_mode, conditions, outcome) VALUES (1, ''r'', 1, ''all'', ''[{}]'', ''decline'')');
CALL attempt('File over 10 MB', 'ck_documents_size',
  'INSERT INTO application_documents (application_id, org_id, storage_key, original_filename, size_bytes, sha256) VALUES (12, 1, ''k'', ''f.pdf'', 10485761, REPEAT(''a'', 32))');
CALL attempt('History cannot be changed', 'append-only', 'UPDATE audit_events SET action = ''x'' WHERE id = 1');
CALL attempt('History cannot be deleted', 'append-only', 'DELETE FROM audit_events WHERE id = 1');
CALL attempt('Adding an ENUM value is instant when no CHECK uses the column', 'accepted',
  'ALTER TABLE applicants MODIFY type ENUM(''charity'', ''social_enterprise'', ''community_group'', ''school'', ''council'') NOT NULL, ALGORITHM = INSTANT');
CALL attempt('Adding an ENUM value needs a table copy when a CHECK uses it', 'ALGORITHM=INSTANT is not supported',
  'ALTER TABLE exports MODIFY status ENUM(''queued'', ''running'', ''ready'', ''failed'', ''expired'') NOT NULL DEFAULT ''queued'', ALGORITHM = INSTANT');
CALL attempt('Adding a CHECK does need a table copy', 'ALGORITHM=INPLACE is not supported',
  'ALTER TABLE exports ADD CONSTRAINT ck_x CHECK (rows_written >= 0), ALGORITHM = INPLACE');

-- Custom roles aren't built, but this proves that adding them later needs no change to users.
CALL attempt('Later: a role may have no built-in code', 'accepted',
  'ALTER TABLE roles MODIFY code ENUM(''officer'', ''reviewer'', ''admin'') NULL');
CALL attempt('Later: a table for the permissions of each role', 'accepted',
  'CREATE TABLE role_permissions (org_id BIGINT UNSIGNED NOT NULL, role_id BIGINT UNSIGNED NOT NULL, permission VARCHAR(64) NOT NULL, PRIMARY KEY (org_id, role_id, permission), FOREIGN KEY (org_id, role_id) REFERENCES roles (org_id, id))');
CALL attempt('Later: a custom role', 'accepted', 'INSERT INTO roles (id, org_id, name) VALUES (100, 1, ''Manager'')');
CALL attempt('Later: a user with the custom role', 'accepted', 'UPDATE users SET role_id = 100 WHERE id = 1');

-- Rounding: 7.1, 7.1, 7.1 and 7.2 average 7.125, which must become 7.13.
INSERT INTO reviews (org_id, application_id, reviewer_id, status, impact, feasibility, value_for_money, submitted_at) VALUES
  (1, 2, 12, 'submitted', 7, 8, 6, NOW(3)), (1, 2, 13, 'submitted', 7, 8, 6, NOW(3)),
  (1, 2, 14, 'submitted', 7, 8, 6, NOW(3)), (1, 2, 15, 'submitted', 8, 8, 4, NOW(3));
INSERT INTO check_results (label, ok, detail)
  SELECT 'Average 7.125 rounds half up to 7.13', ROUND(SUM(score_tenths) / (10 * COUNT(*)), 2) = 7.13,
         CONCAT('tenths ', GROUP_CONCAT(score_tenths), ' -> ', ROUND(SUM(score_tenths) / (10 * COUNT(*)), 2))
  FROM reviews WHERE application_id = 2;

SELECT IF(ok, 'PASS', 'FAIL') AS result, label, IF(ok, '', detail) AS detail FROM check_results ORDER BY id;
SELECT CONCAT(SUM(ok), ' of ', COUNT(*), ' constraint checks passed') AS summary FROM check_results;
