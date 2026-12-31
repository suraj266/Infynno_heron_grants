# 13. Rule conditions as JSON, copied onto the application

**Status:** Accepted, 29 December 2026

## Context

Admins build rules in the app. Conditions have different kinds of value: an amount, a list of programmes, an applicant. Rules can be edited or deleted while applications they decided are still in review.

## Options

| Option | For | Against |
|---|---|---|
| A table with one row per condition | Fully normalised | The value column has to hold several types anyway, and a rule is always read and saved whole |
| **Conditions in a JSON column** | One rule, one row; saved in one step | The database can't check what is inside |
| A general rules library | Many features | Far more than six operators need, and harder to explain |

## Decision

- Conditions are JSON, checked by a Zod schema when saved: a known field, an operator that suits it, and a value of the right type. The database checks that there is at least one.
- Named users are in a normal table with foreign keys, because they are real links.
- When a rule decides, its name, conditions and outcome are copied onto the application.
- Deleted rules are only marked as deleted, so history can still name them.

## Why

The copy answers "why did this need three reviews?" correctly, even years later. Without it, editing a rule would quietly rewrite the past.

## Trade-offs

A rule could mention an applicant that no longer matters. Applicants are never deleted, so the reference can't break.
