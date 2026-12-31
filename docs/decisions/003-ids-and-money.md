# 3. BIGINT ids, and money as whole minor units

**Status:** Accepted, 29 December 2026

## Context

Ids appear in web addresses and the public API. Money amounts are compared by rules, added up against budgets and shown in reports, and must be exact.

## Options for ids

| Option | For | Against |
|---|---|---|
| **BIGINT, auto-increment** | Small, fast, sorted by creation | Can be guessed |
| Random UUID | Can't be guessed | InnoDB stores rows in id order, so random ids slow down inserts, and every index grows |
| UUIDv7 | Hard to guess, sorted by time | 16 bytes instead of 8 in every index, or 36 as readable text |

## Options for money

| Option | For | Against |
|---|---|---|
| FLOAT or DOUBLE | None | Not exact |
| DECIMAL(14,2) | Exact, easy to read; pg-aiguide's choice | The Node driver returns text, so code has to convert it before every calculation |
| **BIGINT, in pence or cents** | Exact, and the same whole number in MySQL, TypeScript and JSON | Must be formatted for people |

## Decision

BIGINT ids. Money is a BIGINT in minor units, in columns ending `_minor`. £24,000.00 is stored as `2400000`.

## Why

Guessing an id gains nothing, because every request is checked against the organisation and role. For money, one representation everywhere removes the most likely source of mistakes. This differs from pg-aiguide's NUMERIC advice, but meets its aim: never use floating point.

## Trade-offs

- Someone could estimate how many applications the whole deployment has from an id. We accept that.
- Only currencies with two decimal places are offered in settings (such as GBP, EUR and USD).
- Rounds copy the currency when they are created, so changing the setting affects only new rounds.
- An amount in a review rule is compared with the application's amount as a number, in the currency of its round. After changing the currency, an Admin should check the rules, and the settings page says so.
