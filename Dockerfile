# syntax=docker/dockerfile:1.7
# DIY Forests: one Next.js server (standalone output) + Prisma migrations. Built for ECS Fargate (linux/amd64).
#
#   docker build --platform linux/amd64 -t diy-forests .
#
# Stages: deps (npm ci) -> builder (prisma generate + next build) -> prisma-cli (just the Prisma CLI, for
# `migrate deploy` at startup) -> runtime (non-root, standalone output only).

ARG NODE_IMAGE=node:22-bookworm-slim

FROM --platform=linux/amd64 ${NODE_IMAGE} AS base
# Prisma's engines need OpenSSL; it is not in the slim image.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV NEXT_TELEMETRY_DISABLED=1

# ---- deps: exact install from the lockfile ----
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund

# ---- builder ----
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate \
  && npm run build
# The container entrypoint and the admin CLI scripts, bundled to plain JS so they run in the runtime image (no tsx
# there). npm packages stay external and resolve from the standalone node_modules (@prisma/client).
RUN npx esbuild scripts/docker-entrypoint.ts scripts/create-admin.ts scripts/admin-list.ts \
  scripts/admin-remove.ts scripts/admin-reset-2fa.ts --bundle --platform=node --format=esm \
  --target=node22 --packages=external --outdir=dist-scripts --out-extension:.js=.mjs

# ---- prisma-cli: only the Prisma CLI (same version as the lockfile), for migrations at startup ----
# (migrate deploy uses the schema engine only, so the query-engine library is removed.)
FROM base AS prisma-cli
WORKDIR /prisma-cli
COPY package.json package-lock.json /tmp/app/
RUN node -e ' \
  const lock = require("/tmp/app/package-lock.json"); \
  const app = require("/tmp/app/package.json"); \
  const v = lock.packages["node_modules/prisma"].version; \
  require("fs").writeFileSync("package.json", JSON.stringify({ \
    name: "prisma-cli", private: true, dependencies: { prisma: v }, overrides: app.overrides || {} \
  })); \
  console.log("prisma", v);' \
  && npm install --omit=dev --no-audit --no-fund \
  && rm -f node_modules/@prisma/engines/libquery_engine-* \
  && rm -rf /tmp/app /root/.npm

# ---- runtime ----
FROM base AS runtime
WORKDIR /app
ENV NODE_ENV=production \
  PORT=3000 \
  HOSTNAME=0.0.0.0 \
  npm_config_cache=/tmp/.npm \
  npm_config_update_notifier=false
# tini reaps zombies and forwards SIGTERM, so ECS stops drain cleanly.
RUN apt-get update \
  && apt-get install -y --no-install-recommends tini \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 1001 app \
  && useradd --system --uid 1001 --gid app --home-dir /app --shell /usr/sbin/nologin app

COPY --from=builder --chown=app:app /app/.next/standalone ./
COPY --from=builder --chown=app:app /app/.next/static ./.next/static
COPY --from=builder --chown=app:app /app/public ./public
COPY --from=builder --chown=app:app /app/prisma ./prisma
COPY --from=builder --chown=app:app /app/dist-scripts ./scripts
COPY --from=prisma-cli --chown=app:app /prisma-cli/node_modules ./prisma-cli/node_modules
# data/ always exists (it holds README.md); GeoLite2-City.mmdb is included only if it was there at build time.
COPY --from=builder --chown=app:app /app/data ./data
# The standalone output brings the root package.json, whose scripts need tsx and the source tree. This one's
# scripts run the bundled files instead, so `npm run admin:create` works in the container.
COPY --chown=app:app docker/runtime-package.json ./package.json
# The only folder the app user can write in /app: EMAIL_TRANSPORT=file writes tmp/emails/ (local checks only;
# production uses SES). Everything else in the image stays read-only to the app.
RUN mkdir -p /app/tmp && chown app:app /app/tmp

USER app
EXPOSE 3000
ENTRYPOINT ["/usr/bin/tini", "--"]
# Checks the config, migrates (one container at a time), then starts server.js in the same process.
CMD ["node", "scripts/docker-entrypoint.mjs"]
