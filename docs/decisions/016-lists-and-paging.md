# 16. Page through lists by position, not by page number

**Status:** Accepted, 29 December 2026

## Context

An organisation can have hundreds of thousands of applications. Lists are filtered and sorted in several ways, and change while people are reading them.

## Options

| Option | For | Against |
|---|---|---|
| `LIMIT ... OFFSET ...` | Can jump to page 400 | Reads and throws away every earlier row; rows are repeated or skipped when the list changes |
| **"After this row" (keyset)** | Same speed on every page, and stable | Only next and previous |

## Decision

- Keyset paging in the web app and the public API. The cursor holds the sort value and id of the last row.
- The application list sorts by date received, final score, amount requested or last change. The list of applications to review sorts by priority. Each order has an index.
- Every sort ends with the id, so equal scores have a fixed order. Applications without a score or amount come last.
- The total is counted only up to 10,000, then shown as "10,000+".
- CSV exports read the same way, 5,000 rows at a time. All pages come from one snapshot of the database. Otherwise an application that changes in the meantime could move to another page, and be in the file twice or not at all.
- The cursor of the round ranking also holds the rank, so that equal scores share one across pages.
- The list query tells MySQL which index to use (an optimizer hint). Without it, MySQL sometimes started at the rounds and sorted every match, or walked through the index of the sort order past almost every row.
- It also forbids joins through a hash table (`NO_BNL()`), because those lose the order of the index. MySQL chooses one when it believes that a joined table is tiny. It believes that right after the first data was added, because it counts rows only now and then.

## Why

Measured on 200,000 applications, going 100,000 rows into the list took under 1 ms this way, and between 0.2 and 1.7 seconds with OFFSET.

Then we loaded 200,000 applications with the real command, and measured the running app through nginx, with the total above the list included:

| What | Time |
|---|---|
| The list without a filter, in any order | 7 to 17 ms |
| With a state, a round, a programme or a period, in any order | 11 to 72 ms |
| With a reviewer who gave a fifth of all reviews | 0.3 to 0.45 s |
| Applications to review, with 4,500 to choose from | 60 ms |
| Public API, any filter | 7 to 51 ms |
| Reports | 8 to 190 ms |
| History, with a million entries | 20 ms |
| CSV of all 200,000 (64 MB) | 5 s |

Without the hints that name an index, some lists took 2 to 4 seconds. Before `NO_BNL()`, the first look at the history after loading took 13 seconds. We checked the plans of all 64 list and report queries with outdated row counts, and none of them sorts everything any more.

An export has taken 50 seconds on a very busy computer with the worker limited to 96 MB of heap. A job may take 4 minutes.

## Trade-offs

The slowest cases left are the filter by a very busy reviewer, and a long period sorted by score or by the oldest change, which took 0.6 to 0.7 seconds: one index can't serve a range and another order at once.

No "jump to page 400". Filters are the better way to find something in a list this long.
