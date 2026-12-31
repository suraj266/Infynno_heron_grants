# Decisions

One file for each decision that would be expensive to change, or that someone will ask "why?" about.

| # | Decision | In one line |
|---|---|---|
| [1](001-mysql-84.md) | MySQL 8.4 | The supported version of MySQL 8; pg-aiguide's rules adapted to it |
| [2](002-organisation-isolation.md) | Separating organisations | `org_id` in every foreign key, so the database refuses mistakes |
| [3](003-ids-and-money.md) | Ids and money | BIGINT ids; money in whole pence or cents |
| [4](004-dates-and-closing-times.md) | Dates and closing times | Everything in UTC, plus the closing time as typed |
| [5](005-code-structure.md) | Code structure | One repository with backend, frontend and shared folders; the backend runs as an API and a worker |
| [6](006-job-queue-in-mysql.md) | Job queue | A MySQL table, so a job is saved together with its change |
| [7](007-concurrency.md) | Several people at once | Row locks and version numbers, with limits the database enforces |
| [8](008-live-updates.md) | Live updates | WebSocket, with Redis between the API copies |
| [9](009-reading-pdfs.md) | Reading PDFs | `pdftotext`, then label rules |
| [10](010-files.md) | Files | Streamed through the API, so every download is checked |
| [11](011-sign-in.md) | Sign-in | Sessions in MySQL, with a cookie |
| [12](012-bank-accounts.md) | Bank accounts | Encrypted, versioned, shown only when paying |
| [13](013-review-rules.md) | Review rules | JSON conditions, copied onto the application |
| [14](014-public-api-and-webhooks.md) | Public API and webhooks | Hashed keys, a shared rate limit, signed webhooks |
| [15](015-compose-and-pinned-images.md) | Docker images | LocalStack, because MinIO's images are gone; fixed versions |
| [16](016-lists-and-paging.md) | Paging | By position, not page number |
| [17](017-audit-history.md) | History | One append-only table |
| [18](018-roles-and-permissions.md) | Roles and permissions | Three fixed roles, checked by permission, so custom roles can be added later |

## Adding or changing a decision

1. Copy the headings below into the next numbered file and add it to the table.
2. If a decision changes, don't rewrite the old file. Set its status to "Replaced by N" and write a new one, so the reasoning stays readable.

```markdown
# N. Title

**Status:** Proposed | Accepted | Replaced by N, date

## Context        What makes a decision necessary
## Options        A table with what is for and against each
## Decision       What we do
## Why            The reason it beat the others
## Trade-offs     What we give up
## How we know it works   (when something tests it)
```
