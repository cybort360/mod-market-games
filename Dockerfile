# MOD production image: one long-running Node process (HTTP + in-process market ingestion and
# maintenance). Needs a PostgreSQL database. Not designed for serverless/edge runtimes: ingestion
# caches, rate limiters and the maintenance sweep live in process memory and need a persistent process.

# ---- build: install all deps, produce the minified client bundle ----
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY scripts ./scripts
COPY src ./src
COPY public ./public
RUN NODE_ENV=production node scripts/build-client.ts && npx tsc -p tsconfig.build.json --noEmit

# ---- runtime: production deps only, non-root ----
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 NODE_OPTIONS=--max-old-space-size=384
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY src ./src
COPY public ./public
COPY scripts/migrate.ts ./scripts/migrate.ts
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health/live').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# Migrations run as a separate release step (`node scripts/migrate.ts`); see docs/DEPLOYMENT.md.
CMD ["node", "src/server/main.ts"]
