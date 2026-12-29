# syntax=docker/dockerfile:1.7

# -----------------------------------------------------------------------------
# Stage 1: Build shared package, Prisma client, and API TypeScript output
# -----------------------------------------------------------------------------
FROM node:22-alpine AS builder

WORKDIR /app
RUN apk add --no-cache openssl

COPY package.json package-lock.json tsconfig.base.json tsconfig.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json

RUN npm ci

COPY packages/shared packages/shared
COPY apps/api apps/api

RUN npm run build -w @battery-teardown/shared \
 && npm run db:generate -w @battery-teardown/api \
 && npm run build -w @battery-teardown/api

# -----------------------------------------------------------------------------
# Stage 2: Controlled one-shot migration runner (keeps Prisma CLI out of runtime)
# -----------------------------------------------------------------------------
FROM node:22-alpine AS migrator

WORKDIR /app
RUN apk add --no-cache openssl \
 && addgroup -S -g 1001 bti \
 && adduser -S -u 1001 -G bti bti

COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder /app/apps/api/dist ./apps/api/dist

USER bti
CMD ["npm", "run", "db:migrate:deploy", "-w", "@battery-teardown/api"]

# -----------------------------------------------------------------------------
# Stage 3: Production-only dependencies
# -----------------------------------------------------------------------------
FROM node:22-alpine AS prod-deps

WORKDIR /app
RUN apk add --no-cache openssl

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json

RUN npm ci --omit=dev --ignore-scripts \
 && npm rebuild argon2

# Copy generated Prisma Client artifacts built in Stage 1
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/client ./node_modules/@prisma/client

# -----------------------------------------------------------------------------
# Stage 4: Hardened non-root API runtime
# -----------------------------------------------------------------------------
FROM node:22-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV EVIDENCE_STORAGE_DIR=/var/lib/bti/evidence

RUN apk add --no-cache openssl \
 && addgroup -S -g 1001 bti \
 && adduser -S -u 1001 -G bti bti \
 && mkdir -p /var/lib/bti/evidence \
 && chown -R bti:bti /var/lib/bti \
 && chmod 700 /var/lib/bti/evidence

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/prisma/schema.prisma ./apps/api/prisma/schema.prisma

USER bti
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/api/dist/index.js"]
