# 12. Bank accounts are encrypted, versioned and shown only when paying

**Status:** Accepted, 29 December 2026

## Context

Officers can enter an IBAN but never see it again. Only Admins can see it, when they pay. Changing a bank account just before a payment is a well-known kind of fraud.

## Options

| Option | For | Against |
|---|---|---|
| Plain text, hidden by the API | Simple | Readable in every backup and by anyone with database access |
| Encrypted by the database | Little code | The key reaches the database and possibly its logs |
| **Encrypted by the application** | The database never sees the IBAN or the key | We manage the key |

## Decision

- AES-256-GCM in the application. The key comes from the environment, and its id is stored with each value so keys can be replaced.
- Every change adds a **new row**, and nothing is overwritten.
- The IBAN is returned by a single endpoint: Admins only, for an Awarded application only. Each view is written to the audit history.
- Everyone else sees only "Bank account saved on 12 January by Sam", without even the last digits.
- The payment records which version the Admin was shown. If it changed in between, the payment is refused and they must look again.
- IBANs are checked with their built-in checksum before saving.

## Why

The versions make it possible to answer "which account did we pay, and who entered it?", which matters most when something has gone wrong.

## Trade-offs

Losing the key means losing the IBANs. Someone then has to enter them again, which works without the old key. In production the key belongs in Secrets Manager, not beside the backups. The IBAN must also never reach logs or history, so a test searches both for it.
