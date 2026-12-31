# 18. Three fixed roles, checked by permission, ready for custom roles

**Status:** Accepted, 30 December 2026

## Context

The brief has exactly three roles: Officer, Reviewer and Admin. Real customers often ask for more later, such as a Manager who can award but can't change settings. We want that to be an easy addition, without building it now.

## Options

| Option | For | Against |
|---|---|---|
| A role column on `users`, and `if (role === 'admin')` in the code | Least work now | Custom roles would mean changing every one of those checks |
| **A `roles` table with the three built-in roles, and permission names in the code** | Custom roles later need one new table and a small change where a session is loaded | One more join when reading who is signed in |
| Custom roles now | The feature is ready | The brief doesn't ask for it, and its screens and tests would take time from what it does ask for |

## Decision

- **The code asks what someone may do, never who they are.** A route or service checks `rounds.manage`, not "is this an Admin?".
- One file, `shared/src/permissions.ts`, says which role has which permission. The backend enforces it. The frontend uses the same file to hide buttons, but never relies on it for safety.
- API keys use the same permissions, so web users and partner systems pass through one check.
- In the database, users point at a row in `roles`. Each organisation has exactly three rows, and the database refuses a fourth.

| Permission | Allows | Officer | Reviewer | Admin |
|---|---|---|---|---|
| `applications.view_all` | See every application, not only those to review | Yes | | Yes |
| `applications.upload` | Upload a PDF | Yes | | Yes |
| `applications.process` | Pick up, correct, link an applicant, send to review, decline as ineligible | Yes | | Yes |
| `applications.manage_any` | The same on someone else's application; assign; accept late ones | | | Yes |
| `applications.decide` | Award or decline a Scored application | | | Yes |
| `applications.export` | Export a list to CSV | Yes | | Yes |
| `applicants.manage` | Add and change applicants | Yes | | Yes |
| `bank_accounts.change` | Enter or change a bank account | Yes | | Yes |
| `bank_accounts.view` | See it while paying | | | Yes |
| `payments.record` | Record a payment | | | Yes |
| `reviews.take` | Take a place in a group they belong to, and declare conflicts | | Yes | Yes |
| `reviews.move` | Move a pending review, or add a person to a named group | | | Yes |
| `rounds.manage`, `rules.manage`, `users.manage`, `settings.manage`, `api_keys.manage`, `webhooks.manage`, `reports.view`, `failures.manage`, `audit.view` | Each Admin page | | | Yes |

A read-only API key has `applications.view_all`. A read-write key also has `applications.upload` and `payments.record`.

**A permission is only the first check.** Being the assigned Officer, having a conflict, or having sent the application to review depends on the application, so the services check those as well.

## Adding custom roles later

1. One migration adds a `role_permissions` table, fills it from the current file, and allows `roles.code` to be empty for custom roles.
2. Loading a session also reads the role's permissions from that table and puts them on the actor, where they already are today. The checks in routes, services and pages stay as they are. The two places that show the role (the navigation and Home) use `roles.name`.
3. Add the page and endpoints where an Admin creates roles.
4. Decide two things the brief can't answer: whether "all Reviewers" in a rule includes a custom role, and that at least one active user always keeps `users.manage`.

## Why

We prepare what would be expensive to change later (checks spread through the code, and what users point at), and leave out what is cheap to add later (a table and a page).

## Trade-offs

Three things still use the built-in role itself, because the brief defines them that way: the groups "all Reviewers" and "all Admins", emails to all Admins, and protecting the last Admin. They are kept together in `backend/src/features/users`.

## How we know it works

The [schema checks](../database/checks/constraints.sql) refuse a second Officer role and another organisation's role. They also carry out step 1, add a "Manager" role and give it to a user, without changing the `users` table. In the code, tests check every permission for every role, both directly and through real requests.
