# The API, the worker and the one-off commands. Built from the repository root, because the
# backend uses the shared package:  docker build -f backend/Dockerfile .

# Node, and pdftotext, which reads the uploaded PDFs (docs/decisions/009-reading-pdfs.md).
FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends poppler-utils \
  && rm -rf /var/lib/apt/lists/*

FROM runtime AS base
WORKDIR /app
# Only the package files first, so that changing code doesn't install every dependency again.
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/

# Everything needed to compile the code and run the tests.
FROM base AS build
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json vitest.config.ts ./
COPY shared shared
COPY backend backend
RUN npx tsc -b shared backend

# docker compose run --rm test
FROM build AS test
COPY frontend frontend
# One test compares them.
COPY compose.yaml .env.example ./
CMD ["npx", "vitest", "run"]

FROM base AS production-dependencies
RUN npm ci --omit=dev --workspace=@heron/shared --workspace=@heron/backend --no-audit --no-fund

FROM runtime AS production
ENV NODE_ENV=production
WORKDIR /app
COPY --from=production-dependencies /app/node_modules node_modules
COPY shared/package.json shared/
COPY --from=build /app/shared/dist shared/dist
COPY backend/package.json backend/
COPY backend/migrations backend/migrations
COPY --from=build /app/backend/dist backend/dist
WORKDIR /app/backend
USER node
CMD ["node", "--enable-source-maps", "dist/api.js"]
