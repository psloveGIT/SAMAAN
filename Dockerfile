# ==============================================================================
# SAMAAN Production Multi-Stage Dockerfile (Node 20 Alpine — Iran VPS Ready)
# Zero Prisma / zero external binary downloads / 100% self-hosted PWA & assets
# ==============================================================================

# --- Stage 1: Build Vite React PWA + Compile TypeScript Express Server ---
FROM node:20-alpine AS builder

WORKDIR /app

# Install full dependencies (dev + prod) for Vite PWA and esbuild server compilation
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then \
      npm ci --no-audit --no-fund; \
    else \
      npm install --no-audit --no-fund; \
    fi

# Copy application source
COPY tsconfig.json vite.config.ts index.html metadata.json server.ts ./
COPY public ./public
COPY src ./src

# Build root-domain self-hosted React PWA (dist/) and Node 20 ESM server bundle (dist-server/server.mjs)
ENV NODE_ENV=production
ENV VITE_BASE_PATH=/
RUN npm run build && npm run build:server

# Remove devDependencies cleanly so only production runtime packages enter Stage 2
RUN npm prune --omit=dev

# --- Stage 2: Minimal Non-Root Production Runtime ---
FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    SAMAAN_STORAGE_MODE=postgres \
    SAMAAN_UPLOADS_DIR=/app/uploads

# Create dedicated non-root user & group (UID/GID 1001)
RUN addgroup -g 1001 -S samaan \
 && adduser -u 1001 -S samaan -G samaan \
 && mkdir -p /app/uploads /app/data \
 && chown -R samaan:samaan /app

# Copy production package metadata, pruned node_modules, compiled PWA, server bundle, and SQL migrations
COPY --from=builder --chown=samaan:samaan /app/package.json ./package.json
COPY --from=builder --chown=samaan:samaan /app/node_modules ./node_modules
COPY --from=builder --chown=samaan:samaan /app/dist ./dist
COPY --from=builder --chown=samaan:samaan /app/dist-server ./dist-server
COPY --from=builder --chown=samaan:samaan /app/src/server/migrations ./src/server/migrations

USER samaan

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "const port = process.env.PORT || '3000'; fetch('http://127.0.0.1:' + port + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1));"

CMD ["node", "dist-server/server.mjs"]
