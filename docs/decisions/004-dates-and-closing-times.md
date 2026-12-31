# 4. Store UTC, and keep the closing time as it was typed

**Status:** Accepted, 29 December 2026

## Context

Users, organisations and servers can be in different timezones, and clocks change twice a year. Being wrong by an hour would mark an on-time application as late.

## Options

| Option | For | Against |
|---|---|---|
| Local times | Easy to read | Can't be compared across timezones |
| UTC only | Easy to compare | Loses what the Admin meant if the timezone setting changes |
| **UTC, plus the closing time as typed** | Comparisons are simple and the meaning is kept | Two columns to keep in step |

## Decision

- Every time is `DATETIME(3)` in UTC, and every connection sets `time_zone = '+00:00'`.
- `funding_rounds.closes_local` is what the Admin typed. `closes_at` is that moment in UTC, worked out by Luxon in the organisation's timezone.
- `received_at` comes from the database clock.
- Lateness is `received_at >= closes_at`, worked out when needed and never stored.

## Why

`TIMESTAMP` converts silently using the connection's timezone and ends in 2038, so we use `DATETIME`. One database clock means the two API copies can't disagree. Because lateness isn't stored, it can't be out of date when a deadline is extended.

## Trade-offs

If a typed time doesn't exist (clocks going forward) Luxon moves it on by the gap. If it happens twice (clocks going back) we use the first. Neither affects a normal 17:00 closing time.
