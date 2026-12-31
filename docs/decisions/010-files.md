# 10. Files go through the API, not through direct links

**Status:** Accepted, 29 December 2026

## Context

Applications contain personal data. Who may open one can change at any moment, for example when a reviewer declares a conflict.

## Options

| Option | For | Against |
|---|---|---|
| Signed S3 links | No load on the API | Work for anyone who has the link until they expire. Locally, the address S3 uses inside Docker isn't reachable from the browser |
| **The API checks permission and passes the file on** | Every download is checked, and it works the same everywhere | Files pass through the API |

## Decision

Uploads and downloads go through the API using the AWS SDK. Files are stored under random names in a private bucket.

- The limit is 10 MB (10,485,760 bytes), and the file must start like a PDF, whatever its name says. nginx has to allow slightly more, because its own default is 1 MB.
- An upload is held in memory until it is stored, because the API has to look at it first, and 10 MB is little. With 60 uploads of 10 MB at the same moment, neither API copy used more than about 250 MB. Downloads are streamed.
- PDFs are sent with headers that stop the browser treating them as a web page.
- CSV exports are stored the same way, and can be downloaded only by the person who asked for them. The worker sends a file to S3 in parts while it reads the rows, so the whole file is never in memory.
- A task that runs every hour deletes exports after 7 days: first the file, then its row. If the file can't be deleted, the row stays, and the next run tries again.

## Why

Files are small and downloads are occasional, so the extra load is minor and the permission check is always current.

## Trade-offs

If downloads ever became heavy, very short-lived signed links would be the next step.
