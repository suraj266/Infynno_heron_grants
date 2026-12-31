# 6. The job queue is a MySQL table

**Status:** Accepted, 29 December 2026

## Context

PDF reading, email, webhooks and CSV exports run in the background. None may be lost, and none may be sent for a change that was rolled back.

## Options

| Option | For | Against |
|---|---|---|
| BullMQ on Redis | Ready-made retries and delays | The change is in MySQL and the job in Redis. A crash between the two loses the job, or sends one for a change that never happened |
| SQS | Managed | Same problem, and one more service to run locally |
| **A `jobs` table in MySQL** | The job is saved in the same transaction as the change | We write the claiming and retry code ourselves |

## Decision

A `jobs` table. Workers claim jobs with `SELECT ... FOR UPDATE SKIP LOCKED`, so several workers never take the same one.

- Failed jobs are retried after a growing delay, up to 8 times by default, then marked `dead` and kept. An Admin sees on the Failures page what was given up on, and can run it again. That starts a new round of attempts.
- A claimed job has a lease of 5 minutes. If its worker crashes, another takes it when the lease ends. An attempt that takes longer than 4 minutes counts as failed, so a job that hangs can't stop its queue.
- After its last attempt, a job tells the feature it belongs to that it was given up, so that an application stops showing "being read". If the database is away at that moment, the job stays claimed and reports it again when the lease ends, up to 5 times.
- Each kind of job has its own queue, so a long export can't hold up emails.
- Each worker sends up to 10 webhooks and 3 emails at the same time. One receiver that takes the full 10 seconds to answer would otherwise hold up the webhooks of every organisation. The other queues do one job after another.

## Why

"Saved together or not at all" is exactly what a transaction gives. A MySQL table is fast enough: the work is measured in jobs per second, not thousands per second.

## Trade-offs

A job can run twice, if a worker crashes after the work but before saving. Handlers are written for that: reading a PDF again gives the same result, and webhook receivers get the same event id. An email could rarely arrive twice, which is better than not at all.

## How we know it works

In the [schema checks](../database/checks/check.sh), five workers claim ten jobs at the same moment, and no job is claimed twice.
