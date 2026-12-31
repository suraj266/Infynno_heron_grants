#!/usr/bin/env bash
# Checks the schema on a throwaway MySQL 8.4: that the migrations build it, constraints, concurrency, and speed
# with 200,000 applications. Needs only Docker.
#   bash check.sh                          everything (one to several minutes)
#   bash check.sh migrations constraints concurrency  only these parts (quick)
#   ROWS=20000 bash check.sh volume        a smaller volume test
set -euo pipefail
cd "$(dirname "$0")"
NAME=heron-schema-check-$$
ROWS=${ROWS:-200000}
PARTS=("$@"); [ $# -gt 0 ] || PARTS=(migrations constraints concurrency volume)
for p in "${PARTS[@]}"; do case $p in migrations|constraints|concurrency|volume) ;; *) echo "Unknown part: $p"; exit 2;; esac; done
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true' EXIT
# The data lives in memory (tmpfs): faster, and nothing is left behind.
docker run -d --name "$NAME" --tmpfs /var/lib/mysql:size=3g -e MYSQL_ROOT_PASSWORD=check mysql:8.4 \
  --log-bin-trust-function-creators=1 --transaction-isolation=READ-COMMITTED \
  --default-time-zone=+00:00 --innodb-buffer-pool-size=1G \
  --innodb-redo-log-capacity=1G --skip-log-bin >/dev/null

sql() { docker exec -i -e MYSQL_PWD=check "$NAME" mysql -h127.0.0.1 -uroot --default-character-set=utf8mb4 "$@"; }
for _ in $(seq 1 60); do sql -e 'SELECT 1' >/dev/null 2>&1 && break; sleep 1; done

for db in "${PARTS[@]}"; do
  sql -e "CREATE DATABASE $db"
  sql "$db" < ../schema.sql
done

# The migrations must build exactly what schema.sql describes.
migrations() {
  sql -e "CREATE DATABASE migrated"
  cat ../../../backend/migrations/*.sql | sql migrated
  dump() { docker exec -e MYSQL_PWD=check "$NAME" mysqldump -h127.0.0.1 -uroot --no-data --skip-comments --triggers "$1"; }
  if diff <(dump migrations) <(dump migrated); then echo "PASS	The migrations and schema.sql build the same database"
  else echo "FAIL	The migrations and schema.sql differ"; fi
}

constraints() { sql constraints < fixture.sql; sql constraints -N < constraints.sql; }

concurrency() {
  sql concurrency < fixture.sql
  # Ten Admins award 15.00 each at once; the round has 20.00 left, so one can win.
  for i in $(seq 1 10); do sql concurrency -N -e "
    START TRANSACTION; SELECT state INTO @s FROM applications WHERE id = $i FOR UPDATE;
    UPDATE funding_rounds SET awarded_minor = awarded_minor + 1500 WHERE id = 1 AND awarded_minor + 1500 <= budget_minor;
    SET @won = ROW_COUNT(); DO SLEEP(0.1);
    UPDATE applications SET state = 'awarded', awarded_minor = 1500, decided_at = NOW(3) WHERE id = $i AND @won = 1; COMMIT;" & done; wait
  # Ten reviewers take a place at once; the application has two places.
  for i in $(seq 11 20); do sql concurrency -N -e "
    START TRANSACTION; UPDATE applications SET active_reviews = active_reviews + 1 WHERE id = 11 AND active_reviews < required_reviews;
    SET @won = ROW_COUNT(); DO SLEEP(0.1);
    INSERT INTO reviews (org_id, application_id, reviewer_id) SELECT 1, 11, $i FROM DUAL WHERE @won = 1; COMMIT;" & done; wait
  # Five workers claim two of the ten jobs each at once; every one gets its two, and no job is claimed twice.
  for i in $(seq 1 5); do sql concurrency -N -e "
    START TRANSACTION; SELECT GROUP_CONCAT(id) INTO @ids FROM (SELECT /*+ INDEX(jobs ix_jobs_claim) */ id FROM jobs WHERE queue = 'email' AND status = 'ready'
      AND run_at <= NOW(3) ORDER BY run_at, id LIMIT 2 FOR UPDATE SKIP LOCKED) j;
    UPDATE jobs SET status = 'running', locked_by = 'worker-$i', attempts = attempts + 1 WHERE FIND_IN_SET(id, @ids);
    DO SLEEP(0.3); COMMIT;" & done; wait
  sql concurrency -N -e "
    SELECT IF(awarded_minor = 9500 AND (SELECT COUNT(*) FROM applications WHERE state = 'awarded') = 1, 'PASS', 'FAIL'),
      CONCAT('10 awards at once: round total ', awarded_minor, ' of ', budget_minor) FROM funding_rounds WHERE id = 1;
    SELECT IF(active_reviews = 2 AND (SELECT COUNT(*) FROM reviews WHERE application_id = 11) = 2, 'PASS', 'FAIL'),
      CONCAT('10 reviewers at once: ', active_reviews, ' of ', required_reviews, ' places taken') FROM applications WHERE id = 11;
    SELECT IF(MAX(attempts) = 1 AND SUM(status = 'running') = 10, 'PASS', 'FAIL'), CONCAT('5 workers at once: ', SUM(status = 'running'), ' jobs claimed, none twice') FROM jobs;"
}

volume() {
  local start=$SECONDS
  sed "s/200000/$ROWS/g" volume-load.sql | sql volume >/dev/null
  echo "$ROWS applications and their reviews loaded in $((SECONDS - start)) s"
  # Each query runs twice in one session; the second, warm run is the one reported.
  { echo "SET SESSION max_execution_time = 10000;"
    grep -v '^--' volume-queries.sql | tr -d '\r' | while IFS='|' read -r label query; do
      echo "EXPLAIN ANALYZE $query; SELECT '## $label'; EXPLAIN ANALYZE $query;"
    done; } | sql volume -N -r | awk '
      /^## / { label = substr($0, 4); next }
      label && match($0, /actual time=[0-9.e+-]+\.\.[0-9.e+-]+/) {
        split(substr($0, RSTART, RLENGTH), t, /\.\./); printf "%9.1f ms  %s\n", t[2], label; label = "" }'
}

out=$(mktemp -d)
for p in "${PARTS[@]}"; do $p > "$out/$p" 2>&1 & done; wait
for p in "${PARTS[@]}"; do cat "$out/$p"; echo; done
! grep -qE '^FAIL|^ERROR' "$out"/*
