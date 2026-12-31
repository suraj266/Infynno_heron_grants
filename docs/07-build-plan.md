# 7. Build plan

**Deadline: Thursday 31 December 2026, 7 pm.** We aim to submit by 5 pm.

Each stage ends with something that runs, follows the [coding standards](08-coding-standards.md), and updates the [requirements checklist](09-requirements-checklist.md). The app starts from the README commands from stage 1 onwards, because an app that doesn't start isn't evaluated.

| # | Stage | Done when | Target |
|---|---|---|---|
| 0 | Design | These documents are agreed and the schema checks pass | **Done** Tue night |
| 1 | Foundation: Compose, migrations, sign-in, roles and permissions, health checks, a first seed with the demo users | `docker compose up` works, all three roles can sign in, and the app survives stopping `api-1` and starting it again | **Done** Wed afternoon |
| 2 | Users, settings, applicants, rounds, upload, PDF reading | The three samples are read correctly, and an Officer can correct values | **Done** Wed evening |
| 3 | Workflow, rules, reviews, conflicts, awards, payments, history | An application goes from Submitted to Disbursed, and the concurrency and permission tests pass | **Done** Wed night |
| 4 | List, detail page, live updates, edit conflicts | Two browsers on different API copies see each other's changes | **Done** Thu early morning |
| 5 | Public API, webhooks, email | OpenAPI is published, and a test receiver verifies a signed webhook | **Done** Thu morning |
| 6 | Reports, CSV export, seed, 200,000 applications | Loading takes under 10 minutes and lists stay fast | **Done** Thu morning |
| 7 | Clean-machine test, README, Notes | A fresh clone works using only the README, it contains [everything the brief asks for](#what-the-readme-must-contain), and the assessors have access to the GitHub repository | **Done** Thu evening |
| + | Optional features: delivery log, rule preview, failures page, metrics, comments with mentions | Each is finished and tested before the next one starts | **Done** Thu afternoon |

## What the demo data must contain

| Item | Why |
|---|---|
| Two organisations, each with 2 Officers, 5 Reviewers and 3 Admins | A rule can ask for 4 reviews, and one conflict must still leave someone to replace it |
| Applicants of every type, some with a bank account and some conflicts | Rules, payments and conflicts can be tried at once |
| Rounds that are open, closed, and almost out of budget | Late applications and a refused award can be seen |
| Rules of both outcomes, one of them turned off | The rules page has something to show |
| Applications in all seven states, each with a real PDF, and one that couldn't be read | Every screen and button can be tried |

The 200,000 applications share a few PDF files, so each one still opens. They get external references `LOAD-1` to `LOAD-200000`, which is how a second run knows what is already there.

## What the README must contain

The brief lists these, and stage 7 checks them one by one:

- the setup, seed and large-data commands;
- the login of every demo user, and how to get an API key for each organisation;
- where the OpenAPI description is, and the rate limit;
- how to run the tests, and how to try a webhook locally;
- Notes: what came first, what was left out, and which PDF layouts can be read.

## If time runs short

Cut from the bottom up:

1. Everything on the "if you have time" list (not started before stage 7 is done)
2. Visual polish
3. Report charts (tables are enough)

Never cut: the clean start, separation between organisations, the workflow, the budget limit, or tests for those. Anything left out goes in the Notes.

## What the tests must cover

| Area | Cases |
|---|---|
| Separation | Every kind of record requested from the other organisation |
| Rules | Each operator, AND and OR, order, a disabled rule, no match, automatic decline, too few people |
| Scoring | 7.125 becomes 7.13; one to four reviews |
| Conflicts | Declared before, during and after reviewing, and after an award |
| Concurrency | Budget and last review place, through both API copies |
| Closing time | One millisecond before, exactly at, and after; days when clocks change |
| Reading PDFs | The samples, and our own PDFs with other labels, dates, currencies and missing values |
| Retries | Same external reference and same payment reference sent twice |

## Risks

| Risk | What we do |
|---|---|
| An image can't be downloaded on the evaluator's machine | Fixed versions, checked again on Thursday ([decision 15](decisions/015-compose-and-pinned-images.md)) |
| Works on Windows but not on Ubuntu | Linux line endings, no script that must be marked as executable, and a final test on Ubuntu |
| Loading 200,000 applications is too slow | Measured through the real command: 1.5 minutes, of the 10 that are allowed |
| LocalStack loses files on restart | It does. Small scripts save and reload them, tested by stopping and by killing the container ([decision 15](decisions/015-compose-and-pinned-images.md#keeping-files-when-localstack-restarts)) |
