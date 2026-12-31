# 3. Database design

MySQL 8.4, 24 tables. The full definition is in [schema.sql](database/schema.sql), and it has been loaded and tested on a real MySQL 8.4 ([how](#checking-it-yourself)).

![All tables](images/09-erd-overview.png)

## Conventions

| Topic | Rule | Why |
|---|---|---|
| Organisation | `org_id` on every table except `organisations` and `jobs`, and in every foreign key between them | The database refuses links between organisations ([decision 2](decisions/002-organisation-isolation.md)) |
| Ids | `BIGINT UNSIGNED`, auto-increment | Small, and new rows go at the end of the table ([decision 3](decisions/003-ids-and-money.md)) |
| Money | Whole pence or cents, in columns ending `_minor` | Exact ([decision 3](decisions/003-ids-and-money.md)) |
| Time | `DATETIME(3)`, always UTC | No silent conversion ([decision 4](decisions/004-dates-and-closing-times.md)) |
| Fixed lists | `ENUM` | Refuses unknown values and is readable in queries |
| Text | `utf8mb4`; keys, hashes and codes in `ascii` | Any language for people's text, small indexes for codes |
| Deleting | Foreign keys never cascade | Nothing disappears as a side effect |
| Names | `pk`, `uq_`, `ix_`, `fk_`, `ck_` | An error message says which rule was broken |

## How we used pg-aiguide

[pg-aiguide](https://github.com/timescale/pg-aiguide) is a set of database design rules for PostgreSQL. The brief requires MySQL, so each rule was either followed or replaced by the MySQL way of reaching the same goal.

| pg-aiguide's rule | In this design |
|---|---|
| Normalise first; repeat data only for a measured reason | Followed. The exceptions are [listed below](#data-we-repeat-on-purpose) |
| `BIGINT` identity ids unless ids must be unguessable | Followed, with `AUTO_INCREMENT` |
| `NOT NULL` wherever a value is required, with sensible defaults | Followed |
| Index every foreign key, because the database may not | MySQL creates a missing index by itself. We define them all, so that their column order also suits our queries |
| Index the queries that really run | Followed, and [measured](#speed-with-200000-applications) |
| `NUMERIC` for money, never floating point | Same goal, using `BIGINT` minor units |
| `TIMESTAMPTZ` for time | MySQL has no such type: `DATETIME(3)` in UTC |
| `TEXT` with a length check | `VARCHAR(n)`, which checks the length and can be indexed |
| `CHECK` constraints for business rules | Followed. MySQL enforces them |
| Partial unique index ("unique among active rows") | MySQL has none. A generated column becomes `NULL` for inactive rows, and `NULL`s don't collide |
| Row-level security between tenants | MySQL has none. Composite foreign keys, plus an organisation id required by every repository function |
| `JSONB` only for data without a fixed shape | Followed: rule conditions, values read from PDFs, history, webhook payloads |

One MySQL difference shapes many choices: InnoDB stores a table **in primary key order**, and every other index includes the primary key. So ids are short and increasing, and join tables start their key with `org_id`.

## Applications and reviews

![Applications and reviews](images/10-erd-applications.png)

**`applications`** holds the current values: read from the PDF first, then corrected by people. What was originally read stays in `application_documents.extracted_values`, so the two can be compared.

**`application_documents`** is separate because the text of a PDF can be large, and no list needs it.

**`reviews`** keeps void reviews instead of deleting them. `active_reviewer_id` is generated: it is the reviewer's id, or `NULL` once the review is void. A unique key on it means one *active* review per person and application.

**`payments`** uses the application as its primary key, so a second payment is impossible.

**`application_comments`** are never changed or deleted. **`comment_mentions`** has one row for each person a comment mentions, so the text isn't searched for names again.

### Rules the database enforces itself

| Rule | How |
|---|---|
| Awards never exceed a round's budget | `ck_rounds_within_budget` |
| An award never exceeds the amount requested | `ck_applications_award` |
| No more active reviews than places | `ck_applications_places` |
| An application in review has an applicant, amount, programme and review plan | `ck_applications_reviewable` |
| A scored application has a score and all its reviews | `ck_applications_scored` |
| A declined application has a reason | `ck_applications_declined` |
| Scores are 0 to 10, and complete when submitted | `ck_reviews_range`, `ck_reviews_submitted` |
| One active review per person and application | `uq_reviews_one_active` |
| One external reference per organisation | `uq_applications_external_ref` |
| History can't be changed | Two triggers on `audit_events` |

The application checks these too, to give a helpful message. The database is the safety net for when that code has a bug.

Some rules need several tables or the current user, such as "not the person who sent it" and conflicts of interest. Those are checked in the service, [inside the transaction](decisions/007-concurrency.md).

### Scores without rounding errors

The weights are 50%, 30% and 20%. `score_tenths` is `5 × impact + 3 × feasibility + 2 × value for money`, a whole number from 0 to 100. The final score is the average divided by 10, rounded once to two decimals. No floating point is involved.

## People and rules

![People and rules](images/11-erd-people-and-rules.png)

- **`roles`** has exactly three rows for each organisation, and users point at one of them. This is what lets custom roles be added later without changing `users` ([decision 18](decisions/018-roles-and-permissions.md)).
- **`users.email`** is unique across all organisations, because sign-in asks only for an email and password.
- **`sessions`** and **`api_keys`** store only a SHA-256. A copy of the database can't be used to sign in.
- **`applicant_bank_accounts`** gets a new row for each change, with the IBAN already encrypted ([decision 12](decisions/012-bank-accounts.md)).
- **`review_rules`** keeps its conditions as JSON, and its named users in a normal table ([decision 13](decisions/013-review-rules.md)).

## History, webhooks, exports and jobs

![Operations](images/12-erd-operations.png)

- **`audit_events`** is append-only ([decision 17](decisions/017-audit-history.md)).
- **`webhook_deliveries`** is both the record of what was sent and the log that Admins see. An index by status finds the failed ones among many that arrived.
- **There is no table of failures.** The page for them reads where each happened: the application, the delivery, the export, or for emails the dead job. So nothing has to be kept in step.
- **`jobs`** has no `org_id` column, because workers take jobs for every organisation. The payload says which one a job belongs to.

## Data we repeat on purpose

| Column | Could be worked out from | Why it is stored |
|---|---|---|
| `funding_rounds.awarded_minor` | The sum of awards | A `CHECK` can only see its own row. This is what makes overspending impossible |
| `applications.active_reviews` | Counting reviews | The same, for review places |
| `applications.final_score` | The reviews | Lists sort and filter by it |
| `applications.rule_snapshot`, `required_reviews`, `review_group`, `priority` | The rule | The rule may change later, and the decision must not |
| `funding_rounds.currency` | The organisation | Changing the setting must not change existing amounts |

Each is updated in the same transaction as its source. A test compares the totals with the real sums.

"Late" and "pending days" are **not** stored, because they change when a deadline moves or a day passes.

## Speed with 200,000 applications

The [volume test](database/checks/volume-load.sql) creates 200,000 applications and about 315,000 reviews in one organisation, then times the queries behind each screen.

| Query | First version | Now |
|---|---|---|
| Newest applications, first page | 0.4 ms | 0.1 ms |
| The same list, 100,000 rows further on | 0.7 ms | 0.1 ms |
| Filter by state | 3.1 ms | 0.6 ms |
| Filter by round and state | 0.4 ms | 0.1 ms |
| Filter by programme and state | 3.5 ms | 0.8 ms |
| Sort by final score | 0.2 ms | under 0.1 ms |
| Sort by amount requested | not measured | under 0.1 ms |
| One week, sorted by final score | 97 ms | 6.1 ms |
| **Filter by reviewer** | **6,501 ms** | **25 ms** |
| Reviewer's inbox, Urgent first | not measured | 2.9 ms |
| Public API: changed since | 0.2 ms | 0.3 ms |
| Public API: changed since, one state | not measured | 0.8 ms |
| Public API: one round and state | not measured | 5.3 ms |
| Counting matches, up to 10,001 | 84 ms | 6.4 ms |
| Report: round ranking (10,000 in the round) | 52 ms | 6.5 ms |
| **Report: budget use by programme** | **3,945 ms** | **96 ms** |
| **Report: average days to decision** | **795 ms** | **50 ms** |
| Report: pending reviews per reviewer | 150 ms | 70 ms |
| CSV export: one page of 5,000 rows, in the background | 569 ms | 268 ms |

These are times inside MySQL on a developer laptop. The computer was busier during the first run than the last, and the same query varied by five times or more between runs, so small differences mean nothing; the three rows in bold are real changes. Loading the data took 26 seconds in the run shown here, and up to 284 seconds when the computer was busy. The real command does more work, such as writing a history of a million entries, and took 94 seconds. The limit in the brief is 10 minutes. [Decision 16](decisions/016-lists-and-paging.md#why) has the times of the finished app.

What the first version taught us:

- **Filter by reviewer.** The unique key on `reviews` didn't start with `org_id`. We changed it to `(org_id, application_id, active_reviewer_id)`, as we already did for other tables.
- **An index is no use if MySQL doesn't pick it.** We added two indexes holding every column the budget and average-days reports need, but MySQL kept using a worse one. `EXPLAIN` showed it. Both reports now name their index with a hint (`/*+ INDEX(...) */`), which made them two to three times faster in a side-by-side test on 20,000 applications.
- **Counting twice can be faster than once.** The dashboard counts applications by state, programme and month, without those hidden by a conflict of interest. In one query, MySQL looked up the applicant of all 200,000: 748 ms by programme. Now an index alone counts all of them (67 ms), and a second query counts the few hidden ones (1 ms), which are taken away.
- **Each sort needs its own index.** We measured two sorts with and without one, in the same session: the reviewer's inbox by priority took 78 ms without and 3 ms with, and sorting by amount 258 ms without and 0.1 ms with.
- **Never use `OFFSET` for deep pages.** Going 100,000 rows into the list took between 0.2 and 1.7 seconds with `OFFSET`, and under 1 ms by position ([decision 16](decisions/016-lists-and-paging.md)).

### Why there are 18 indexes on `applications`

Every index makes writing a little slower. Here reading matters far more: an application changes only a limited number of times, and lists are read all day.

| Index starts with (after `org_id`) | Used by |
|---|---|
| `received_at` | The default list, date ranges |
| `state` | Filter by state |
| `state, priority` | Reviewer's inbox: Urgent first, then the oldest |
| `round_id, state` and `round_id, received_at` | A round's applications |
| `round_id, final_score` and `final_score` | Sorting by score, round ranking |
| `amount_requested_minor` | Sorting by amount |
| `programme` | Filter by programme |
| `updated_at` | "Changed since" in the public API |
| `decided_at` and `state, round_id, programme` | Reports |
| `applicant_id`, `assigned_officer_id`, `sent_to_review_by`, `rule_id` | Foreign keys, conflicts, an Officer's work |
| `id` and `external_reference` (unique) | Foreign keys from other tables, repeated uploads |

## Changing the schema later

Migrations are numbered SQL files. They run once, in order, before the API starts.

- **One change per file.** MySQL can't roll back a schema change, so a file that fails halfway would leave a mess.
- **Add first, remove later.** While a release is rolling out, old and new code run side by side: add a column, deploy, then remove the old one in the next release.
- **New indexes** are built with `ALGORITHM=INPLACE, LOCK=NONE`, so people can keep working.
- **Adding a value to an `ENUM`** is instant only if no `CHECK` mentions the column. We tested both cases. `applications.state` is used in several checks, so adding a state would copy the whole table and needs a quiet moment. We accept that, because the brief fixes the states.

## Checking it yourself

Needs only Docker, and Bash (Git Bash on Windows):

```bash
bash docs/database/checks/check.sh constraints concurrency   # about a minute
bash docs/database/checks/check.sh                           # everything
```

It starts a temporary MySQL 8.4 in memory and removes it at the end.

| Part | What it does | Last result |
|---|---|---|
| Constraints | Tries to break each rule, and confirms that valid data is accepted | 36 of 36 passed |
| Concurrency | Ten awards, ten reviewers and five workers at the same moment | 3 of 3 passed |
| Volume | Loads 200,000 applications and times the queries | See the table above |
