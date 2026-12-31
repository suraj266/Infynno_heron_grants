# Builds the web app and puts it into nginx, the entry point of the whole system.
# Built from the repository root:  docker build -f frontend/Dockerfile .

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --workspace=@heron/shared --workspace=@heron/frontend --no-audit --no-fund
COPY tsconfig.base.json ./
COPY shared shared
COPY frontend frontend
RUN npm run build --workspace=@heron/frontend

FROM nginx:1.28-alpine@sha256:a8b39bd9cf0f83869a2162827a0caf6137ddf759d50a171451b335cecc87d236
COPY infra/nginx/nginx.conf /etc/nginx/nginx.conf
COPY infra/nginx/page-headers.conf /etc/nginx/page-headers.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
