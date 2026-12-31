# 11. Sessions in the database, with a cookie

**Status:** Accepted, 29 December 2026

## Context

Users sign in with email and password. When an Admin deactivates someone or changes their role, it must take effect at once, on every API copy.

## Options

| Option | For | Against |
|---|---|---|
| JWT in the browser | No lookup per request | Stays valid after deactivation until it expires; readable by scripts if kept in local storage |
| Sessions in Redis | Fast | Everyone is signed out if Redis restarts |
| **Sessions in MySQL** | Immediate effect, survives restarts | One small lookup per request |

## Decision

- A random 256-bit token in a cookie that scripts can't read (`HttpOnly`, `SameSite=Lax`). MySQL stores only its SHA-256.
- The user's role is read from the database on every request.
- Passwords are hashed with Argon2id.
- Repeated failed sign-ins are slowed down per email and per address. The message is the same whether or not the account exists.
- Requests that change data must come from our own origin.

## Why

One lookup by primary key per request is cheap, and in exchange "deactivated" really means deactivated.

## Trade-offs

The brief is tested over plain HTTP, where a `Secure` cookie may not be sent, so `COOKIE_SECURE` is a setting: off in Compose, on in production.
