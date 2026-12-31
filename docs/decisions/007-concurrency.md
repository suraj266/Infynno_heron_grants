# 7. Row locks, a version number, and limits in the database

**Status:** Accepted, 29 December 2026

## Context

With two API copies, two people can do conflicting things at the same moment: award the last of the budget, take the last review place, or edit the same application.

## Options

| Option | For | Against |
|---|---|---|
| Check, then write | Simple | Both requests can pass the check before either writes |
| Locks in Redis | Works across copies | The lock can expire while the transaction is still running |
| SERIALIZABLE isolation | The database handles it | Many more deadlocks and retries |
| **Row locks, plus limits the database enforces** | Exact, and still safe if the code has a bug | Locks must always be taken in the same order |

## Decision

| Problem | Solution |
|---|---|
| Budget | `UPDATE ... SET awarded_minor = awarded_minor + ? WHERE awarded_minor + ? <= budget_minor`. No row changed means refused. A CHECK backs it up |
| Review places | The same pattern with `active_reviews` and `required_reviews`, plus a unique key so nobody holds two places |
| State changes | Lock the application with `FOR UPDATE`, then check its state again |
| Two people editing | The browser sends the `version` it loaded. If it has changed, the API answers 409 and the user can reload |
| Conflict declared while taking a place | Both lock the reviewer's row first |

Locks are always taken in the order organisation, user, application, round. The organisation is locked in one of two ways:

- **Alone**, by the three kinds of change that everything else depends on: its settings, its users (so that two Admins can't remove each other), and its review rules (so that an application is always sent with one complete set of rules).
- **Shared**, by every other change that locks a row and writes history. MySQL takes this lock anyway when the history row is saved, because that row points to the organisation. Taking it first keeps the order. Shared locks don't wait for each other.

Isolation is `READ COMMITTED`, and a deadlock is retried up to three times.

## Why

MySQL's default, `REPEATABLE READ`, can keep showing the data from before a lock was obtained, so an ordinary read after locking could still use old values. `READ COMMITTED` always sees the latest committed data.

`awarded_minor` and `active_reviews` repeat what could be counted from other rows. That is deliberate: a CHECK can only look at its own row, and keeping the total there is what lets the database refuse an overspend.

## Trade-offs

Awards in the same round wait for each other for a few milliseconds. The two totals could drift if someone edits data by hand, so a test compares them with the real sums.

## How we know it works

In the [schema checks](../database/checks/check.sh), ten awards arrive at once with budget for one, and ten reviewers at once for two places. Exactly one award and two reviewers get through.

The order of locks was tested under load: one Admin renamed users while two others assigned applications for 12 seconds. Without the shared lock, 12 of 324 renames failed. With it, none of 407 did. `lock-order.test.ts` checks every kind of change that takes it.
