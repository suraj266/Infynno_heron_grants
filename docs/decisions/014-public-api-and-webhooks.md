# 14. Public API keys, rate limits and signed webhooks

**Status:** Accepted, 29 December 2026

## Context

Partner systems connect without a person present. They retry after timeouts, and a webhook address is typed in by a user, so it could point somewhere it shouldn't.

## Decision

**Keys**
- Look like `hg_` plus a long random value. Shown once; only the SHA-256 is stored. A slow password hash isn't needed for a random value this long.
- Checked on every request, so revoking works at once.

**Rate limit**
- 120 requests per minute per key, counted in Redis so both API copies share the count. Past it: 429, with `Retry-After`.
- Wrong keys are limited by network address, as failed sign-ins are. The number is much higher, 1,000 in 15 minutes: a request counts until its key has been checked, and a partner may send many at once. A key of 32 random bytes can't be guessed anyway.

**Strict requests**
- A parameter or field that we don't know is refused with 422. Otherwise a typing mistake in a filter returns everything, and one in `external_reference` makes a repeated upload a second application.

**Safe retries**

| Repeated request | Answer |
|---|---|
| Same external reference, same file and round | The first application |
| Same external reference, different file or round | 409 |
| Same payment reference | The first result |
| Different payment reference on a paid application | 409 |

A payment through the API sends no `version` and no version of the bank account, because a partner never sees either. The checks for people stay as they are: only a key can leave them out ([decision 12](012-bank-accounts.md)).

**Webhooks**
- Signed with HMAC-SHA256 over the time and body, using a secret for each endpoint.
- Retried with growing delays for about a day. Each event has an id that stays the same on every retry.
- Private and internal addresses are refused, checked at the moment of connecting, and redirects aren't followed. `WEBHOOK_ALLOWED_HOSTS` lists exceptions. Compose sets it to `host.docker.internal`, which reaches the computer running Docker, and to `webhook-receiver`, a small receiver that comes with it, so an evaluator can receive webhooks. In production it is empty.

## Why

Counting requests in each API copy would double the real limit. Without the address check, an Admin could make our server call internal services, such as the AWS metadata address.

## Trade-offs

- Webhooks can arrive out of order after a retry. Each one carries the time and the application's version, so receivers can ignore older ones.
- More than 10 receivers that never answer can still slow down the others for a while. Turning their webhooks off by themselves would solve that, but then an Admin has to notice it.
- External references are unique within an organisation. Two partner systems that both number from 1 need a prefix.
