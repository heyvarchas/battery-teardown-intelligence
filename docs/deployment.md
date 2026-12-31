# Deployment & Operations Guide

This guide covers deploying and operating the Battery Teardown Intelligence Platform in a controlled pilot or production environment.

## 1. Architecture & Service Dependencies

```text
[TLS Reverse Proxy / Load Balancer]
                │ HTTPS (443)
                ▼
     [web container :8080]  (nginxinc/nginx-unprivileged, static SPA + /api proxy)
                │ HTTP (internal bti_internal network)
                ▼
     [api container :3000]  (non-root node:22-alpine, Express 5 + Prisma)
        │              │
        ▼              ▼
[postgres :5432]   [evidence_data volume]
(postgres_data)    (/var/lib/bti/evidence, chmod 700, non-public)
```

Startup order enforced in [docker-compose.prod.yml](../docker-compose.prod.yml):

1. **`postgres`** starts and passes `pg_isready` health check.
2. **`migrate`** runs one-shot `prisma migrate deploy` (non-destructive) and exits `0`.
3. **`api`** starts only after `postgres` is healthy and `migrate` succeeds, passing `/api/health/ready`.
4. **`web`** starts only after `api` is healthy, passing `/healthz`.

Development servers (`vite`, `tsx watch`) are never used in production images.

## 2. Environment Profiles & Variable Reference

Supported `NODE_ENV` profiles: `development`, `test`, `staging`, `production`.
Startup validation in [env.ts](../apps/api/src/config/env.ts) fails fast if required secrets or origins are missing or insecure in `staging`/`production`.

| Variable                       | Required in Prod/Staging       | Default (Dev)                | Notes                                                                                                     |
| ------------------------------ | ------------------------------ | ---------------------------- | --------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                     | Yes (`production` / `staging`) | `development`                | Enforces strict secret, DB, CORS, cookie, and bootstrap guards                                            |
| `APP_NAME`                     | No                             | `battery-teardown-api`       | Included in structured logs and health responses                                                          |
| `PORT`                         | No                             | `3000`                       | API container listen port                                                                                 |
| `LOG_LEVEL`                    | No                             | `info`                       | `debug \| info \| warn \| error \| silent`                                                                |
| `TRUST_PROXY`                  | Recommended (`1`)              | `false`                      | Required behind Nginx/ALB so `req.ip` reflects client IP for rate limiting                                |
| `CORS_ORIGIN`                  | **Yes**                        | `http://localhost:5173`      | Comma-separated exact HTTP(S) origins; `*` is always rejected; `localhost` rejected in `production`       |
| `WEB_PORT`                     | No                             | `8080`                       | Host port mapped to the `web` Nginx container                                                             |
| `DATABASE_URL`                 | **Yes**                        | --                            | PostgreSQL URI; placeholder passwords (`change_me`) rejected in strict envs                               |
| `AUTH_SECRET`                  | **Yes**                        | Ephemeral random (dev only)  | Persistent `>= 32` char high-entropy secret (`openssl rand -hex 32`); placeholders & low entropy rejected |
| `SESSION_TTL_HOURS`            | No                             | `24`                         | Sliding/fixed session lifetime in hours                                                                   |
| `SESSION_COOKIE_NAME`          | No                             | `bti_session`                | HTTP-only session cookie name                                                                             |
| `COOKIE_SECURE`                | Defaults `true`                | `false`                      | Must remain `true` behind HTTPS in staging/production                                                     |
| `ALLOW_PUBLIC_REGISTRATION`    | Defaults `false`               | `true`                       | Keep `false` in pilot/production so new users require an organization invitation token                    |
| `RATE_LIMIT_AUTH_WINDOW_MS`    | No                             | `900000` (15 min)            | Window for login, registration, and invitation acceptance rate limits                                     |
| `RATE_LIMIT_AUTH_MAX`          | No                             | `100` (`20` in prod/staging) | Max requests per IP per window on auth mutation endpoints                                                 |
| `EVIDENCE_STORAGE_DIR`         | No (`/var/lib/bti/evidence`)   | `./storage/evidence`         | Mounted persistent volume; must never sit inside a web root                                               |
| `EVIDENCE_MAX_FILE_SIZE_BYTES` | No                             | `10485760` (10 MB)           | Enforced streaming upload limit (keep `<=` Nginx `client_max_body_size`)                                  |

Never commit `.env`, `.env.staging`, `.env.production`, TLS private keys, or generated backups.

## 3. Production Deployment Procedure

1. Provision a Linux host with Docker Engine and Docker Compose v2, plus external TLS termination (e.g., Caddy, Nginx, or cloud load balancer forwarding `X-Forwarded-Proto: https`).
2. Create `/etc/bti/.env.production` (mode `0600`) from `.env.example`:
   ```bash
   openssl rand -hex 32   # use for AUTH_SECRET
   openssl rand -base64 24 # use for POSTGRES_PASSWORD
   ```
3. Build and start the stack:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file /etc/bti/.env.production up -d --build
   ```
4. Confirm all containers are healthy:
   ```bash
   docker compose -f docker-compose.prod.yml ps
   curl -fsS http://127.0.0.1:8080/api/health/ready
   ```

## 4. Initial Administrator Bootstrap

Uncontrolled first-registration admin promotion is **hard-disabled** in `staging` and `production` (`403 BOOTSTRAP_REQUIRED` until initialized). Create the first Platform Administrator and primary operational organization using the controlled CLI bootstrap:

```bash
docker compose -f docker-compose.prod.yml --env-file /etc/bti/.env.production run --rm \
  -e BOOTSTRAP_ADMIN_EMAIL="admin@your-org.example" \
  -e BOOTSTRAP_ADMIN_NAME="Platform Administrator" \
  -e BOOTSTRAP_ADMIN_PASSWORD="<strong-12+-char-password>" \
  -e BOOTSTRAP_ORG_NAME="Primary Operations" \
  -e BOOTSTRAP_ORG_SLUG="primary-operations" \
  api node apps/api/dist/scripts/bootstrapAdmin.js
```

Properties of the bootstrap CLI:

- Validates email, strong password (`>= 12` chars), and organization slug via shared Zod schemas.
- Executes atomically in a PostgreSQL transaction and records `platform.admin_bootstrapped` in `audit_logs`.
- Refuses to run if any user account already exists (prevents accidental privilege escalation).
- Do not persist `BOOTSTRAP_ADMIN_PASSWORD` in `.env.production` after bootstrap completes.
- Do **not** run `npm run db:seed` in production unless you explicitly want synthetic `DEMO` battery records present.

## 5. Health Checks, Observability & Troubleshooting

- **Liveness:** `GET /api/health` and `GET /api/health/live` return `200 { status: "ok", service, timestamp, uptimeSeconds }`.
- **Readiness:** `GET /api/health/ready` checks PostgreSQL (`SELECT 1`) and read/write accessibility of `EVIDENCE_STORAGE_DIR`, returning `200` when healthy or `503` when degraded. Neither endpoint exposes credentials, DB URLs, file paths, or stack traces.
- **Structured Logs:** JSON lines to stdout/stderr (`timestamp`, `level`, `service`, `env`, `requestId`, `message`, metadata) with automatic redaction of passwords, secrets, tokens, cookies, and PostgreSQL URLs.
- **Request Correlation IDs:** Incoming `X-Request-Id` headers are validated and echoed (or generated as UUIDv4) in responses and log lines.
- **Operational Metrics:** Platform Administrators can inspect `GET /api/platform/metrics` for request totals, status class counts, auth failures, rate limits, CSRF rejections, and average latency (no tenant data exposed).

### Common Troubleshooting

| Symptom                                                    | Likely Cause                                                                        | Resolution                                                                                          |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| API exits immediately on startup                           | Missing/placeholder `AUTH_SECRET`, missing `DATABASE_URL`, or invalid `CORS_ORIGIN` | Inspect JSON error log; set strong production values                                                |
| `/api/health/ready` returns `503` with `database: "error"` | PostgreSQL unreachable or wrong credentials                                         | Check `postgres` container health and `DATABASE_URL`                                                |
| `/api/health/ready` returns `503` with `storage: "error"`  | Evidence volume permissions wrong for UID `1001` (`bti`)                            | Ensure `evidence_data` volume is writable by UID `1001` (`chmod 700`)                               |
| `403 CSRF_ORIGIN_DENIED` on browser writes                 | Deployed HTTPS origin missing from `CORS_ORIGIN`                                    | Add the exact browser origin (e.g., `https://bti.your-org.example`) to `CORS_ORIGIN`                |
| Login cookie not persisted in browser                      | `COOKIE_SECURE=true` accessed over plain HTTP                                       | Serve behind HTTPS TLS termination (or set `COOKIE_SECURE=false` only on isolated local HTTP tests) |
| `403 BOOTSTRAP_REQUIRED` on register                       | Fresh DB has not been bootstrapped                                                  | Run the controlled CLI bootstrap above                                                              |

## 6. Pilot-Readiness Checklist

- [ ] TLS termination configured in front of `web:8080` (`HTTPS` enforced, `COOKIE_SECURE=true`)
- [ ] Unique, high-entropy `AUTH_SECRET` and `POSTGRES_PASSWORD` stored outside Git
- [ ] Exact production domain(s) configured in `CORS_ORIGIN` and `TRUST_PROXY=1` set
- [ ] `ALLOW_PUBLIC_REGISTRATION=false` confirmed (invite-only onboarding)
- [ ] Controlled initial administrator bootstrap executed and verified via login
- [ ] Scheduled backups configured using [scripts/backup.sh](../scripts/backup.sh) and off-host encrypted storage
- [ ] Restore procedure verified in a non-production environment using [scripts/restore.sh](../scripts/restore.sh)
- [ ] Log aggregation and `/api/health/ready` monitoring connected
- [ ] Confirmed no synthetic `DEMO` data is mixed into operational analytics (`dataScope=OPERATIONAL` default)
