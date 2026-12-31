# 5. One repository: backend, frontend and a small shared folder

**Status:** Accepted, 29 December 2026

## Context

The brief asks for several API copies, at least one background worker, a React frontend, and one GitHub repository. It doesn't say how to arrange the folders. The deadline is Thursday 31 December, 7 pm.

## Options for the backend

| Option | For | Against |
|---|---|---|
| Separate services per feature | Can be scaled and deployed apart | Transactions across services, more to run and to fail |
| **One codebase with two start commands** | Shared rules and types, one image to build | API and worker are released together |
| Worker inside the API process | Fewest containers | Reading a PDF would slow down requests |

## Options for the folders

| Option | For | Against |
|---|---|---|
| Two repositories | Fully independent | The brief asks for one repository that starts with one set of commands |
| `backend/` and `frontend/` only | Simplest | Request and response types are written twice, and can drift apart |
| **`backend/`, `frontend/` and a small `shared/`** | Clearly separate, with each type written once | Docker images are built from the top folder, so that they can include `shared` |

## Decision

- `backend/` holds the API and the worker: one image, two start commands. Database migrations are here too, because only the backend uses the database.
- `frontend/` holds the React app.
- `shared/` holds only what both sides must agree on: states, roles and their permissions, how a score is worked out, how money and IBANs are written, and the Zod schemas for requests and responses. Every rule is still checked in the backend.
- npm workspaces link the three.
- Backend code is grouped by feature, and each feature has routes, a service and a repository. The full layout is in [Architecture](../02-architecture.md#folders).

## Why

Awarding a grant changes the application, the budget, the history and the webhook queue together. In one codebase with one database, that is a single transaction.

With shared types, changing a field in the backend makes the frontend build fail at once, instead of a page breaking later.

## Trade-offs

If one part ever needs its own service, the feature folders are the place to cut.
