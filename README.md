# Heron Grants

A web app for foundations to run their funding rounds: upload grant applications as PDFs, read them automatically, review and score them by configurable rules, and award and pay grants within a budget.

**Contents:** [Start](#start) · [Demo logins](#demo-logins) · [What to try](#what-to-try) · [200,000 applications](#200000-applications) · [Public API](#public-api) · [Webhooks](#webhooks) · [Emails](#emails) · [Tests](#tests) · [Notes](#notes) · [How it is built](#how-it-is-built)

## Start

You need Docker Engine with Compose v2, and nothing else. Run these in the folder of this file:

```bash
cp .env.example .env
docker compose up -d --build --wait
docker compose run --rm tools seed
```

The first command creates the settings file, `.env`. The second builds and starts everything, and returns when the app is ready. The third adds the demo data. Running it again changes nothing.

| Address | What is there |
|---|---|
| **http://localhost:8080** | The app |
| http://localhost:8080/api/docs | The description of the public API |
| http://localhost:8025 | Every email that the app has sent |

The settings in `.env` work as they are, and [`.env.example`](.env.example) explains each one. To change one, such as a port that is already in use, edit `.env` and run the second command again.

## Demo logins

Everyone's password is `heron-demo-2026`.

| | Riverbank Foundation (London, GBP) | Northlight Trust (New York, USD) |
|---|---|---|
| **Officers** | `officer1@riverbank.example` | `officer1@northlight.example` |
| | `officer2@riverbank.example` | `officer2@northlight.example` |
| **Reviewers** | `reviewer1@riverbank.example` | `reviewer1@northlight.example` |
| | `reviewer2@riverbank.example` | `reviewer2@northlight.example` |
| | `reviewer3@riverbank.example` | `reviewer3@northlight.example` |
| | `reviewer4@riverbank.example` | `reviewer4@northlight.example` |
| | `reviewer5@riverbank.example` | `reviewer5@northlight.example` |
| **Admins** | `admin1@riverbank.example` | `admin1@northlight.example` |
| | `admin2@riverbank.example` | `admin2@northlight.example` |
| | `admin3@riverbank.example` | `admin3@northlight.example` |

## What to try

The demo has applications in every state, of the last two months. In Riverbank Foundation:

| Sign in as | Then |
|---|---|
| `officer1` | **Applications:** upload one of your own PDFs. Or open the newest application, a scan that couldn't be read, and "Winter lunch club", which came in after its round had closed |
| `reviewer1` | **Reviews:** submit the scores for "A helpline for carers at night". It is the last review, so the application becomes Scored |
| `admin1` | Award "Solar roof for the workshop": it asks for £12,000, and the Green Places Fund has £4,500 left. Then look at **Review rules**, **Reports**, and the history of any application |

Open the same application in two browsers to see who else is looking at it, and their changes as they happen.

## 200,000 applications

```bash
docker compose run --rm tools load-large
```

This adds 200,000 applications to Riverbank Foundation, in ten rounds of the last two years, and shows its progress. It takes 2 to 3 minutes on a laptop. If it is interrupted, run it again: it goes on where it stopped.

They have reviews, scores, payments and a history. Only five PDF files are shared by all of them, so their values differ from what is in the PDF.

## Public API

Each organisation has a read-write key for the demo:

| Organisation | API key |
|---|---|
| Riverbank Foundation | `hg_riverbank-demo-key-2026` |
| Northlight Trust | `hg_northlight-demo-key-2026` |

```bash
curl -H "Authorization: Bearer hg_riverbank-demo-key-2026" "http://localhost:8080/api/v1/applications?state=awarded"
```

**To make a key of your own,** sign in as an Admin of the organisation, open **API keys** and choose "New key". It is shown once.

**The OpenAPI description** is at http://localhost:8080/api/v1/openapi.json, and as a page where you can try each request at http://localhost:8080/api/docs.

Each key may make 120 requests in a minute, and then gets the answer 429. [API design](docs/05-api-design.md) explains paging, errors and safe repeats.

## Webhooks

A small receiver is included. It prints what it gets, and checks the signature:

1. Sign in as an Admin, open **Webhooks**, and add the address `http://webhook-receiver:4000/`. Copy the secret that is shown.
2. Start the receiver with that secret:

   ```bash
   WEBHOOK_SECRET=whsec_... docker compose --profile webhooks up webhook-receiver
   ```

3. Pick up a submitted application. The receiver prints `application.status_changed` and `Signature: correct`.

To receive them in a program of your own on this computer, use `http://host.docker.internal:<port>/`. Other private addresses are refused.

## Emails

All emails go to a local mailbox at http://localhost:8025. Nothing leaves the computer.

| When | Who gets one |
|---|---|
| An application needs a review from a group | Everyone in that group who may review it |
| An application is scored | The Officer who sent it to review |
| An applicant's bank account changes | All Admins |
| An Admin moves a review to someone else | That person |
| An application needs a review that nobody can give | All Admins |

## Tests

```bash
docker compose run --rm test
```

This runs every test, against a real MySQL, Redis, S3 and mail server. The tests use databases of their own, so the demo data stays as it is.

## Try stopping a server

Two copies of the API run behind one entry point. Stop one, keep using the app, and start it again:

```bash
docker compose stop api-1
docker compose start api-1
```

`curl -i http://localhost:8080/health/ready` shows in the `X-Served-By` header which copy answered. `/health/live` says that a copy is running, and `/health/ready` that it can also reach its database.

## Stop

```bash
docker compose down       # keeps the data
docker compose down -v    # also deletes it
```

## Notes

### What came first, and what was left out

Everything that the brief makes mandatory is there. The [requirements checklist](docs/09-requirements-checklist.md) names the proof for each line.

We spent most of the time on what is hard to repair later: organisations that can't see each other, awards that can't go over a budget even when two Admins act at once, scores that are rounded exactly, bank accounts that are never shown or logged, and changes by two people that don't overwrite each other. Each has tests that run against a real MySQL, with two copies of the API where it matters.

Not built, on purpose:

- **The optional features** of the brief: a preview of what a draft rule matches, a delivery log for webhooks, a page for processing failures, metrics, and comments. A webhook shows how its last delivery went. Older ones, and emails that couldn't be sent, are only in the database and the logs.
- **Roles that an Admin can create.** The app has exactly the three roles of the brief. The code asks for permissions and never for a role, and roles have a table of their own, so [custom roles can be added](docs/decisions/018-roles-and-permissions.md) without touching the features.
- **Inviting users by email and resetting a password.** An Admin sets the first password.

Where the brief leaves room, we made a choice and wrote it down in [Requirements](docs/01-requirements.md). The ones you will notice first:

- A late application is marked, and needs an Admin to accept it before it can go to review.
- Budgets are in the currency that the round started with, even if the organisation changes its currency later.
- A total above 10,000 is shown as "10,000+", because counting further would make every list slow.

### Which PDFs can be read

PDFs with text in English, as online forms and word processors make them. The values are found by their labels, in many wordings ("Applicant", "Organisation name", "Name of charity").

| | Read | Not read, or only with a low confidence |
|---|---|---|
| **Layout** | "Label: value", with a colon, dash, dots or only a space; values below their labels; tables with labels on the left or on top; numbered questions; a cover page before the form; letters, with a lower confidence | Scans and photos, which have no text; several applications in one table; an applicant that stands only in a letterhead |
| **Dates** | `2027-01-11`, 11 January 2027, 11/01/2027. The day comes first in the last form, unless another date in the PDF shows that the month does | Seasons, such as "Spring 2027" |
| **Amounts** | £48,500.00, €25 000, 48.500,00, £12k, GBP 5000, and the total of an "Amount requested" column | A list of costs that doesn't say how much is asked for |
| **Duration** | Months, years or weeks, also in words, or worked out from the start and end date | A duration asked for in the same question as the start date |

A value that isn't found stays empty. One that needs a second look, such as 03/04/2027 or an amount in another currency than the round's, gets a lower confidence and a warning. [Decision 9](docs/decisions/009-reading-pdfs.md) explains how it works and how often it is right.

## How it is built

TypeScript throughout: Express and MySQL 8 behind a React app, with Redis for messages between the API copies and S3 storage for files.

| Folder | What is in it |
|---|---|
| [`backend`](backend) | The API, the worker, and the [migrations](backend/migrations) |
| [`frontend`](frontend) | The web app |
| [`shared`](shared) | What both must agree on: permissions, statuses, and the shape of requests |
| [`infra`](infra) | Settings of nginx, and S3 for this computer |
| [`docs`](docs) | The design, and why we chose it |

## Documentation

Read in this order:

1. [Requirements](docs/01-requirements.md): what we are building, and the choices we made where the brief leaves room
2. [Architecture](docs/02-architecture.md): the parts, the main flows and the technology
3. [Database design](docs/03-database-design.md): tables, rules and measured speed
4. [Workflow and review rules](docs/04-workflow-and-rules.md): states, rules, scoring and conflicts
5. [API design](docs/05-api-design.md): the public API, errors and webhooks
6. [Security](docs/06-security.md): risks, protections and tests
7. [Build plan](docs/07-build-plan.md): stages up to the deadline
8. [Coding standards](docs/08-coding-standards.md): structure, comments, reuse and checks
9. [Requirements checklist](docs/09-requirements-checklist.md): everything the brief makes mandatory, and its status

[**Decisions**](docs/decisions/README.md) records why each important choice was made.

![Containers](docs/images/02-containers.png)

## Working on the code

With Node.js 24 installed:

```bash
npm ci
npm run check    # formatting, types, lint, and the tests that need no database
```

The database design has [checks of its own](docs/database/checks), and diagrams are made from the `.mmd` files in [`docs/diagrams`](docs/diagrams).
