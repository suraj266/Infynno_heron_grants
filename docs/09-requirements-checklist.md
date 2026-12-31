# 9. Requirements checklist

Everything the brief makes mandatory, in its own order. A line is marked **Done** only when it works in the running app and has the proof in the last column.

The optional features were started only after every mandatory one was Done.

## Features

| # | Requirement | Stage | Status | Proof |
|---|---|---|---|---|
| 1 | Sign-in with email and password; a timezone for each user | 1 | **Done** | `sign-in.test.ts`, `profile.test.ts`; each role signed in through nginx |
| 2 | Applicants with name, type and IBAN; Officers can't see a saved IBAN, Admins only when paying | 2, 3 | **Done** | `applicants.test.ts`, `bank-accounts.test.ts`, `payments.test.ts`: a known IBAN is searched for in the responses, the history and the logs |
| 3 | Funding rounds with name, budget, closing date and time | 2 | **Done** | `rounds.test.ts` |
| 4 | PDF upload up to 10 MB into a round; time received; S3 storage | 2 | **Done** | `applications-upload.test.ts`: files of exactly 10 MB, one byte more, and not a PDF; the same through nginx |
| 5 | Automatic reading of 7 values and a programme, each with a confidence; status shown; values can be corrected; applicant linked | 2 | **Done** | `extraction-pdfs.test.ts` with the three samples and our own PDFs, `extraction-saving.test.ts`, `applications-changes.test.ts` |
| 6 | All seven states and their moves; nobody reviews what they sent; Admins move pending reviews | 3 | **Done** | `applications-states.test.ts`, `application-actions.test.ts`, `applications-changes.test.ts`, `applications-decisions.test.ts`, `reviews.test.ts`: every allowed move works, every other move is refused |
| 7 | Review rules: conditions, AND/OR, outcomes, order, default; add, edit, reorder, turn off, delete; the deciding rule is shown | 3 | **Done** | `match-rule.test.ts`, `rules.test.ts`, `choose-plan.test.ts` |
| 8 | Review places, three weighted scores, exact rounding, other reviews hidden until submitting | 3 | **Done** | `scoring.test.ts`, `reviews.test.ts` (the raw API response is checked), `reviews-concurrency.test.ts` |
| 9 | Conflicts: application hidden, review stops counting, replacement needed | 3 | **Done** | `conflicts.test.ts`: declared before, during and after reviewing, and after an award |
| 10 | Awards never exceed the round's budget | 3 | **Done** | `awards-concurrency.test.ts`: awards at the same moment through two API copies |
| 11 | Late applications, in the organisation's timezone; an Admin can accept one with a reason | 3 | **Done** | `applications-upload.test.ts`, `applications-decisions.test.ts`: one millisecond before, at, and after closing |
| 12 | List with 5 filters, sorting and paging; late ones marked; detail page with values, document, reviews and history | 2, 3 | **Done** | `applications-list.test.ts`, `applications-detail.test.ts`, `history.test.ts`; measured with 200,000 applications |
| 13 | Live updates; who is viewing; no overwriting of someone else's changes | 4 | **Done** | `live.test.ts` with two API copies, `live.test.tsx` for the pages; the same through nginx, also while a copy stops |
| 14 | Public API: keys, list, get, create, pay, cursors, rate limit with 429, OpenAPI | 5 | **Done** | `public-api.test.ts`: each endpoint, the limit through two API copies, the same upload many times at once; `api-keys.test.ts`; `openapi.test.ts`: every route is described, and real answers match |
| 15 | Webhooks for three events | 5 | **Done** | `webhooks.test.ts`: a real HTTP receiver checks the signature; retries, private addresses, and nothing sent for a change that is undone |
| 16 | Emails: review needed, scored, bank account changed | 5 | **Done** | `emails.test.ts`: who gets which, and what is dropped because it no longer makes sense; one email through real SMTP to Mailpit |
| 17 | Three reports with a date range; CSV export in the background | 6 | **Done** | `reports.test.ts`: days by the organisation's clock, and totals equal to those of the rounds; `exports.test.ts`, `export-cleanup.test.ts`; every report and an export of all 200,000 rows measured |
| 18 | Audit history on applications, reviews, conflicts, rules, API keys and bank accounts, including the key used | 3, 5 | **Done** | `history.test.ts`, `api-keys.test.ts`, `public-api.test.ts` for what a key did |
| 19 | Organisation settings: timezone, currency, default closing time | 2 | **Done** | `settings.test.ts`: changing the timezone moves open rounds |
| | From the "Users" part of the brief: three roles with their permissions, organisations kept apart, and Admins manage users | 1, 2 | **Done** | `permissions.test.ts` with every permission for every role, `users.test.ts`; every kind of record requested from the other organisation |

## Optional features

| Requirement | Status | Proof |
|---|---|---|
| Preview which applications a draft rule matches | **Done** | `rules.test.ts`: the preview and the real decision agree for every kind of condition; measured with 200,000 applications |
| Webhook delivery log, with sending again | **Done** | `webhooks.test.ts`, `webhooks.test.tsx` |
| Processing failures, with running again | **Done** | `failures.test.ts`: every kind, two Admins at once, the other organisation, conflicts of interest; `failures.test.tsx` |
| Metrics | **Done** | `metrics.test.ts`, also without the database; `prometheus.test.ts` |
| Comments with mentions | **Done** | `comments.test.ts`: who can read, write and be mentioned, with conflicts, the other organisation and reviews that are still open; `emails.test.ts`; `comments.test.tsx` |

## Technical requirements

| Requirement | Stage | Status |
|---|---|---|
| Node.js, TypeScript, Express, MySQL 8; React and TypeScript | 1 | **Done** |
| Everything in Docker Compose, including S3 storage and an email catcher | 1, 5 | **Done** |
| At least two API containers behind one entry point, and a worker | 1 | **Done** |
| Liveness and readiness endpoints | 1 | **Done** |
| AWS SDK for storage; all configuration in environment variables | 2 | **Done**: `config.test.ts`, and `settings-file.test.ts` checks that `.env.example` has every setting |
| Seed command: two organisations, each with every role, and useful data | 6 | **Done**: `seed.test.ts`, and every login tried |
| Load command: 200,000 applications in under 10 minutes | 6 | **Done** in 1.5 to 3 minutes: `load-applications.test.ts` |
| Starts on clean Ubuntu 24.04 (x86_64) with only Docker, using exactly the README commands | 7 | **Done** with Docker Engine 27.5.1: every command, and all tests |

## Submission

| Requirement | Stage | Status |
|---|---|---|
| README contains [everything the brief asks for](07-build-plan.md#what-the-readme-must-contain), including Notes | 7 | **Done** |
| GitHub repository, with access for the assessors | 7 | **Done** |
