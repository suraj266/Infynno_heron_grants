# 8. Live updates over WebSocket, passed between copies by Redis

**Status:** Accepted, 29 December 2026

## Context

Open pages must update without reloading, and show who else is viewing. The person making the change and the person watching may be connected to different API copies.

## Options

| Option | For | Against |
|---|---|---|
| Ask every few seconds | Simplest | Delay, and constant load |
| Server-sent events | Simple, one-way | Over HTTP/1.1 browsers allow about six connections per site, so a seventh open tab would hang |
| **WebSocket** | Two-way, which "I am viewing this" needs, and not held to that limit | Reconnecting is up to us |

## Decision

One WebSocket per tab. After a commit, the API or the worker publishes "application 42 changed" to Redis, and every copy passes it to the pages concerned. The page then fetches the data through the normal API.

- **No change can be forgotten.** Every change to an application writes a history entry, and the function that writes it also announces the change. The announcement waits for the commit, so a page never loads the old data.
- **Who is viewing** is kept in Redis for 50 seconds and renewed every 20 while the page is open, so a closed laptop disappears by itself.
- **Every 20 seconds** the API checks each connection: does the browser still answer, is the session still valid, and may this person still see the application? It also sends the page a sign of life. A page that hears nothing for 50 seconds connects again.
- **Lists** load again at most once every 3 seconds, and not while the tab is in the background. Otherwise a partner uploading 500 applications would make every open page ask 500 times.
- **An open form** isn't changed. It says that something is newer, keeps what was typed, and offers to load the new values. If the person saves anyway, the API refuses the old `version` ([decision 7](007-concurrency.md)).

## Why

Messages carry no application data, so they can't leak a score or a hidden review. Reviewers aren't told which application changed in lists, only that their list did.

## Trade-offs

A message can be lost if Redis restarts. When a copy hears Redis again, it tells all its pages to refetch. Pages also refetch when they reconnect and when the tab gets focus. Without Redis everything works except live updates. The connection checks the page's origin, because browsers don't do that for WebSockets.
