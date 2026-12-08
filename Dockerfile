# syntax=docker/dockerfile:1
# Price Change Explainer (Scenario 2): production image. Build: docker compose build. Run: docker compose up -d.

# ---- build ----
FROM node:22-slim AS build
WORKDIR /src
# python/make/g++ only matter if a prebuilt native module (better-sqlite3, argon2) is missing for this platform
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---- run ----
FROM node:22-slim AS run
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    NUXT_DB_PATH=/data/pce.sqlite \
    NUXT_APP_DATA_DIR=/data \
    NUXT_SAP_EXPORT_DIR=/data/export \
    NUXT_EXPORT_DIR=/input/exports \
    NUXT_COMPANY_DIR=/input/company_files \
    PCE_BACKUP_DIR=/data/backups
WORKDIR /app
COPY --from=build --chown=node:node /src/.output ./.output
# backup / restore run inside the container: docker compose exec app node scripts/backup.mjs
COPY --from=build --chown=node:node /src/scripts/dbtool.mjs /src/scripts/backup.mjs /src/scripts/restore.mjs /src/scripts/retention.mjs ./scripts/
RUN mkdir -p /data /input && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", ".output/server/index.mjs"]
