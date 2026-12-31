# 2. Keep organisations apart with org_id in every foreign key

**Status:** Accepted, 29 December 2026

## Context

Many organisations share one deployment with real applicant and financial data. A leak between them would be the worst bug this product could have, and one forgotten filter is enough to cause it.

## Options

| Option | For | Against |
|---|---|---|
| A database per organisation | Strongest separation | Migrations, connections and backups multiply with every customer |
| `org_id` column, filtered in code | Simple | Nothing catches a mistake |
| **`org_id` column, filtered in code, and included in every foreign key** | The database refuses links between organisations | Each parent table needs one more index |

## Decision

- Every table except `organisations` and `jobs` has `org_id NOT NULL`.
- Foreign keys are pairs: `(org_id, round_id)` points at `funding_rounds (org_id, id)`.
- Repository functions can't be called without an organisation id, which comes from the session or API key and never from the request.
- Another organisation's record gives 404, not 403, so nobody learns that it exists.

## Why

PostgreSQL's row-level security would be the usual tool, but MySQL doesn't have it. Composite foreign keys stop wrong *links* even if the code is wrong. Wrong *reads* are covered by the repository layer and by tests.

## Trade-offs

The database can't catch a read with a missing filter. A test signs in to organisation B and requests every kind of organisation A record, including files, exports and live updates.

## How we know it works

The [schema checks](../database/checks/constraints.sql) try to link an application to another organisation's round and applicant, and a review to another organisation's user. All are refused.
