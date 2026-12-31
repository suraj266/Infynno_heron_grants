# 2. Architecture

## The parts

![Containers](images/02-containers.png)

| Part | Job | If it stops |
|---|---|---|
| nginx | The one entry point. Serves the React app and shares API requests and WebSockets between the API copies | The app is unreachable |
| api-1, api-2 | Sign-in, permissions, business rules, public API, live updates. They keep nothing in memory that matters | nginx uses the other copy; browsers reconnect |
| worker | Slow or unreliable work: reading PDFs, email, webhooks, CSV files | Jobs wait in MySQL and continue later |
| migrate | Applies database changes, then exits. The API and worker start after it succeeds | Nothing starts against an old schema |
| MySQL 8.4 | Everything that must not be lost, including the job queue | The readiness check fails |
| Redis | Live update messages, who is viewing, rate limit counters | The app works without live updates; rate limits fall back to each API copy's own counter |
| LocalStack S3 | PDFs and CSV files | Upload and download fail with a clear message. Files are reloaded from a volume when it returns |
| Mailpit | Catches email so we can read it locally | Emails are retried |

The API and worker are the same codebase and image, started with different commands. The reasons are in [decision 5](decisions/005-code-structure.md).

## Inside the backend

Each feature (applications, reviews, rounds, and so on) has the same three layers:

| Layer | Knows about | Doesn't know about |
|---|---|---|
| Route | HTTP, input validation, who is signed in | SQL |
| Service | Permissions, business rules, transactions | HTTP |
| Repository | SQL, always with an organisation id | Rules |

The web app and the public API have separate routes but call the **same services**, so a rule can't hold in one and be missing from the other.

### Folders

Backend and frontend are separate: each has its own `package.json`, Dockerfile and container. `shared` is small, and holds only what both must agree on. The reasons are in [decision 5](decisions/005-code-structure.md).

```
heron-grants/
├── README.md                  Setup, seed, logins, tests, Notes
├── compose.yaml               All containers
├── package.json               Links backend, frontend and shared (npm workspaces)
├── package-lock.json
├── tsconfig.base.json
├── .env.example               Every setting, with an explanation
├── .gitattributes             Linux line endings
│
├── backend/                   Express API and the worker
│   ├── Dockerfile
│   ├── package.json
│   ├── migrations/            Numbered SQL files, applied in order
│   ├── src/
│   │   ├── api.ts             Starts the API
│   │   ├── worker.ts          Starts the worker
│   │   ├── app.ts             The Express app and its routes
│   │   ├── services.ts        Creates every service, for the app and live updates
│   │   ├── config.ts          Reads and checks environment variables
│   │   ├── features/
│   │   │   ├── auth/          Sign-in and sessions
│   │   │   ├── users/
│   │   │   ├── organisations/ Settings: timezone, currency, default closing time
│   │   │   ├── applicants/    Including bank accounts
│   │   │   ├── conflicts/
│   │   │   ├── rounds/
│   │   │   ├── rules/         Rules, and finding the first match
│   │   │   ├── applications/  Upload, list, workflow, awards, payments
│   │   │   ├── extraction/    Reading values from PDFs
│   │   │   ├── reviews/       Places and scoring
│   │   │   ├── comments/      Comments and whom they mention
│   │   │   ├── reports/
│   │   │   ├── dashboard/     The numbers on the first page
│   │   │   ├── exports/       CSV files
│   │   │   ├── audit/
│   │   │   ├── api-keys/
│   │   │   ├── webhooks/
│   │   │   ├── emails/
│   │   │   ├── live/          WebSocket, and who is viewing
│   │   │   └── health/        Liveness and readiness
│   │   ├── public-api/        /api/v1 and its OpenAPI description
│   │   ├── middleware/        Session, API key, rate limit, errors
│   │   ├── infrastructure/    MySQL, Redis, S3, SMTP, logging, encryption
│   │   ├── jobs/              Claiming and retrying background jobs
│   │   └── commands/          migrate, seed, load-large
│   └── tests/
│       ├── unit/              Scoring, rules, reading PDFs
│       ├── integration/       Against a real MySQL
│       └── fixtures/          Test PDFs
│
├── frontend/                  React app
│   ├── Dockerfile             Builds the app and puts it into nginx
│   ├── package.json
│   ├── vite.config.ts
│   ├── index.html
│   └── src/
│       ├── main.tsx
│       ├── router.tsx         Pages, and the permission each needs
│       ├── api/               API calls and the WebSocket
│       ├── features/          One folder for each area of the app
│       ├── components/        Button, Table, Form, Dialog
│       ├── lib/               Showing dates and money
│       └── styles/
│
├── shared/
│   ├── package.json
│   └── src/
│       ├── enums.ts           States, roles, programmes
│       ├── permissions.ts     What each role may do
│       ├── scoring.ts         Scores, only with whole numbers
│       ├── describe-rule.ts   Review rules in words, for the pages and the history
│       └── schemas/           Zod schemas and the types made from them
│
├── infra/
│   ├── nginx/                 The entry point in front of both API copies
│   └── localstack/            S3 for this computer, which keeps its files when it restarts
│
└── docs/                      This documentation
```

Every backend feature is laid out the same way, one file for each layer:

```
features/reviews/
├── reviews.routes.ts          HTTP: input and response
├── reviews.service.ts         Permissions, rules, transactions
├── reviews.repository.ts      SQL only, always with an organisation id
└── review-eligibility.ts      Who can review what, asked by everything that shows or changes it
```

## Main flows

### Uploading and reading a PDF

![Upload and reading](images/04-upload-and-reading.png)

The file is stored first and the database rows after it. If the second step fails, all that remains is a file that nothing refers to, which costs a little space and does no harm. The other order could leave an application whose document doesn't exist.

### Sending to review

![Sending to review](images/05-send-to-review.png)

### Awarding within the budget

![Two awards at once](images/06-award-budget.png)

### A conflict declared after reviewing

![Conflict after review](images/07-conflict-after-review.png)

### Live updates across two API copies

![Live updates](images/08-live-updates.png)

The message says only *which* application changed. The browser then asks for it through the normal API, so the permission check is always the same one.

## Every change follows one pattern

1. Start a transaction and lock the rows involved, always in the order **organisation, user, application, round**.
2. Check permission, state and version against the locked rows.
3. Write the change, its history entry, and any email, webhook or other jobs.
4. Commit.
5. Tell Redis, so open pages refresh.

Because step 3 is a single transaction, we can't have a change without its history, or a status change whose webhook was never queued.

## Technology

| Need | Choice | Why |
|---|---|---|
| Required by the brief | Node.js, TypeScript, Express, MySQL 8, React | |
| SQL | Kysely over mysql2 | Typed queries while still writing real SQL (`FOR UPDATE`, `SKIP LOCKED`, window functions), which larger ORMs hide |
| Validation | Zod | One schema gives the type, the check and the OpenAPI description |
| Web app | Vite, TanStack Query, React Router | Query's cache fits "refetch when told something changed" |
| Dates and timezones | Luxon in the backend | Handles clock changes when a closing time is turned into UTC. The web app only shows dates, which browsers can do themselves |
| Live updates | `ws` on the server, the browser's own `WebSocket` on the page | We need only connections and messages. Redis already passes them between the copies |
| Password hashing | Argon2id | Current recommended choice |
| PDF text | `pdftotext` (Poppler) in the image | See [decision 9](decisions/009-reading-pdfs.md) |
| Tests | Vitest, against real MySQL | Locks and constraints can't be tested with fakes |

## Planned commands

The evaluator has only Docker, so every command is a `docker compose` command, after copying the settings file. The final wording goes in the README.

| Purpose | Command |
|---|---|
| Create the settings file | `cp .env.example .env` |
| Start everything | `docker compose up -d --build --wait` |
| Load the demo data: two organisations, each with every role | `docker compose run --rm tools seed` |
| Load 200,000 applications | `docker compose run --rm tools load-large` |
| Run the tests | `docker compose run --rm test` |

`tools` is the backend image with a different start command. `test` is the same code with the test tools added, which the running app doesn't need. Neither starts by itself. An Admin creates API keys on the API keys page.

- **The tests use their own database, bucket and Redis prefix**, and start two API copies of their own. Running them never touches the demo data.
- **`seed` and `load-large` can be run again.** They add only what is missing. An interrupted `load-large` goes on where it stopped. An interrupted `seed` can't, and says that it needs an empty database. Neither sends emails or webhooks.

## Health checks

- `GET /health/live`: the process is running. It checks nothing else, so a database problem doesn't restart healthy containers.
- `GET /health/ready`: MySQL answers and migrations are applied. Redis isn't included, because the app can work without it.

Both can also be opened through nginx on port 8080.

## Metrics

`GET /metrics` on each copy of the API answers in the text format of Prometheus:

| Metric | Meaning |
|---|---|
| `http_requests_total` | Requests by method, route and status |
| `http_request_duration_seconds` | How long they took, as a histogram, so that the numbers of several copies can be added up |
| `heron_jobs` | Background jobs by queue: ready, running, or dead, which means given up on |
| `heron_job_wait_seconds` | How long the oldest job that is due has been waiting for a worker |
| `heron_database_up` | 0 while this copy can't use the database |

- **It names no organisation or person.** A route is the pattern, such as `/api/rules/:id`, and never the address that someone typed.
- **There is no sign-in.** nginx passes on only `/api` and `/health`, so `/metrics` can't be reached from outside.
- **The worker needs no address of its own.** The API reads the queues from the `jobs` table.

On shutdown the API first reports not ready, then finishes open requests and closes WebSockets. The worker finishes its current job.

## Moving to AWS

| Local | AWS |
|---|---|
| nginx | Application Load Balancer, with CloudFront for the web app |
| api and worker containers | ECS services, scaled separately |
| MySQL | RDS or Aurora MySQL. `DATABASE_CA_FILE` makes the app check the server's certificate, and the parameter `log_bin_trust_function_creators=1` lets migrations create the triggers that protect the history |
| Redis | ElastiCache |
| LocalStack S3 | S3, through the same AWS SDK calls |
| Mailpit | SES over SMTP |
| Environment variables | The same names, filled from Secrets Manager |
