# 17. One append-only history table

**Status:** Accepted, 29 December 2026

## Context

Admins must see who changed what and when: on applications, reviews, conflicts, rules, API keys and bank accounts, including changes made through the API.

## Options

| Option | For | Against |
|---|---|---|
| Database triggers that record changes | Can't be forgotten | Don't know which user or API key made the request |
| A history table per entity | Exact columns | Six similar tables and screens |
| **One `audit_events` table, written by the services** | One place to write and to search | Code must remember to write it |

## Decision

- Each entry has who (user, API key or system), what, when, and the old and new values as JSON.
- It is written in the same transaction as the change.
- Beyond what the brief lists, it also covers rounds, users, settings, webhooks and each view of a bank account. A budget or closing time changed without a trace would be hard to explain.
- Triggers refuse any update or delete on the table.
- Secrets are never written. A bank account change says that it changed, not what it changed to.

## Why

Reviewers must not see others' scores before submitting, and the history would be an easy way around that. So Officers and Reviewers get a short timeline of states, and only Admins see full entries. An Admin who could still review the application doesn't see its review entries.

## Trade-offs

The table grows with use. It has an index for each way we search it. If it became very large, old entries could be moved to cheaper storage.
