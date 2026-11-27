# Drive API (Bun). Runs migrations, then starts the server on $PORT (default 4800).
FROM oven/bun:1.3.14 AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM oven/bun:1.3.14-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
COPY drizzle ./drizzle
# Local file storage (used when S3_ENDPOINT is empty); mounted as a volume by docker-compose.yml.
RUN mkdir -p /app/data/files /app/data/uploads && chown -R bun:bun /app/data
USER bun
EXPOSE 4800
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4800) + '/api/v1/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["sh", "-c", "bun run scripts/migrate.ts && exec bun run src/index.ts"]
