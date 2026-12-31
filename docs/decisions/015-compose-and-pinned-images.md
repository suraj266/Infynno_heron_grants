# 15. LocalStack instead of MinIO, and fixed image versions

**Status:** Accepted, 29 December 2026

## Context

The app is started on a clean Ubuntu machine with only Docker. If it doesn't start, it isn't evaluated, so every image must be downloadable without an account.

We checked the images on 29 December 2026:

| Image | Result |
|---|---|
| `minio/minio`, on Docker Hub and Quay | **Not available.** MinIO stopped publishing its free images |
| `localstack/localstack:4.4` | Available. S3 upload and download worked without an account or token |
| `localstack/localstack:latest` | Available, but newer versions are reported to need an account token |
| `mysql:8.4`, `redis:7.4-alpine`, `nginx:1.28-alpine`, `node:24-bookworm-slim`, `axllent/mailpit:v1.27` | Available for x86_64 |

## Decision

- LocalStack 4.4, running only S3.
- Every image has a fixed version and digest, never `latest`, so the evaluator gets exactly the images we tested.
- Everything builds inside Docker, so apart from copying the settings file, the README needs only `docker compose` commands.
- Every setting is in `.env`, a copy of `.env.example`, and `compose.yaml` has no values of its own ([below](#settings)).
- Two named API services, `api-1` and `api-2`, so either can be stopped to test the other. A restarted container can get a new address, and nginx normally looks addresses up only once, so it is set to look them up again. We tested it: with `api-1` stopped, 20 of 20 requests that change data were answered by `api-2`, and `api-1` was used again after it returned with another address.
- The worker gets `host.docker.internal:host-gateway`, because Linux doesn't define that name by itself. Webhooks to the evaluator's own computer need it.
- Files used inside containers keep Linux line endings through `.gitattributes`, because we develop on Windows.

## Why

The brief allows MinIO or LocalStack. Many existing guides still use the MinIO image, and following one would have broken the app on the evaluator's machine.

## Trade-offs

- The LocalStack image is about 500 MB.
- LocalStack's free version forgets everything when it restarts, so we save the files ourselves, as described below.

## Settings

`.env.example` lists every setting with an explanation and a value for a local computer. `compose.yaml` hands them on to the containers. We first had defaults in `compose.yaml`, so that the app started without `.env`. Then the same value stood in two files, and passwords in a file that belongs in Git. Now there is one place, at the cost of one more command: `cp .env.example .env`. Without it, Compose stops at once and names the missing settings.

Some values are still fixed, because they describe how the containers fit together and not how the app is set up:

- The ports inside the containers, which nginx and the health checks use.
- Where the tests find MySQL, Redis, S3 and Mailpit. With the addresses of `.env`, running the tests could reach a real database or mail server.
- `NODE_ENV=production` in the image, because the image is only built for that.

## Keeping files when LocalStack restarts

We stored files in LocalStack 4.4 and restarted it. The files **and the bucket** were gone, while MySQL would still list every document. We tested three fixes:

| Fix | Result |
|---|---|
| Use LocalStack's own scripts for shutting down | Doesn't work: S3 has already stopped by then |
| Save new files to a volume every 3 seconds, and load them again at start | 20 of 20 files were back after a crash, and also in a new container. But a file uploaded just before a normal restart was lost |
| **The same, and save once more before LocalStack is told to stop** | A file uploaded just before stopping was back every time, also when the container was stopped again while it was still starting |

Small scripts do this: [one](../../infra/localstack/init-s3.sh) loads the saved files when LocalStack is ready, [one](../../infra/localstack/watch-files.sh) saves new ones, and [one](../../infra/localstack/entrypoint.sh) starts and stops LocalStack. They are copied into an image of our own, because LocalStack only runs executable files, and Git on Windows easily loses that mark: the app would then start here and fail on Ubuntu. Deletions are copied too, so a file that was deleted on purpose doesn't return. We tested this in Compose by killing the container: 19 of 19 files came back, and the deleted one didn't.

A file uploaded in the last seconds before a crash (not a normal stop or restart) can still be lost. Its application then shows that the PDF couldn't be read. That is acceptable for a local setup, and real S3 doesn't have the problem. The API must start only after the files are loaded, so the health check waits for that too.
