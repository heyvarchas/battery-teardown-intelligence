# Battery Teardown Intelligence Platform

A multi-tenant engineering governance and operational intelligence platform for managing battery pack catalogues, human-reviewed teardown procedures, disassembly sessions, safety incidents, hash-verified evidence, operational analytics, and in-app activity notifications.

## Product Boundaries

- **Intelligence & Governance Only:** This platform is not a robot-control or hardware-actuation system.
- **Human-Authored & Reviewed Procedures:** AI-generated content is blocked from procedure approval. Only human-reviewed, approved, hash-verified procedure versions are exposed to technicians.
- **Immutable Audit History:** Approved procedure versions, session observations, incident notes/events, and audit trails are preserved append-only.
- **No Automated Safety Decisions:** Severity classifications, incident resolutions, and safety closures require explicit authorized human input.

## Architecture & Technology Stack

- **Frontend (`apps/web`):** React 19 + TypeScript + Vite (served in production via unprivileged Nginx reverse proxy)
- **Backend (`apps/api`):** Node.js 22 + Express 5 + TypeScript + Prisma ORM
- **Database:** PostgreSQL 16 (8 incremental Prisma migrations, composite tenant foreign keys)
- **Shared Contracts (`packages/shared`):** Shared TypeScript types, RBAC permission matrix, and Zod schemas
- **Evidence Storage:** Streaming local persistent storage behind a pluggable `EvidenceStorage` abstraction (`SHA-256` verified on upload and retrieval)

## Monorepo Layout

```text
.
├── .github/workflows/ci.yml      # Automated CI: format, lint, typecheck, tests, migrations, Docker builds
├── apps/
│   ├── api/                      # Express API, Prisma schema/migrations, Dockerfile, security tests
│   └── web/                      # React SPA, production Nginx config, Dockerfile
├── packages/
│   └── shared/                   # Shared Zod schemas, RBAC helpers, and TypeScript types
├── scripts/
│   ├── backup.sh                 # Coordinated PostgreSQL + evidence storage backup with SHA-256 manifest
│   └── restore.sh                # Checksum-verified database + evidence restore
├── docs/
│   ├── deployment.md             # Deployment architecture, env reference, bootstrap, troubleshooting, pilot checklist
│   ├── database-recovery.md      # Migrations, rollback, backup/restore, evidence storage, tenant isolation model
│   └── security.md               # Security architecture, CSRF, rate limiting, RBAC, known limitations
├── docker-compose.yml            # Local development PostgreSQL
├── docker-compose.prod.yml       # Production / controlled pilot stack (postgres, migrate, api, web)
└── .env.example                  # Documented environment template (safe placeholders only)
```

## Local Development Setup

### Prerequisites

- **Node.js** `>= 20.0.0` (Node 22 LTS recommended)
- **npm** `>= 10.0.0`
- **PostgreSQL 16** (via Docker Compose or local PostgreSQL)

### Quick Start

1. Install dependencies using the lockfile:
   ```bash
   npm ci
   ```
2. Create a local `.env` from the template (never commit `.env`):
   ```bash
   cp .env.example .env
   ```
   Update `POSTGRES_PASSWORD`, `DATABASE_URL`, and `AUTH_SECRET` (`openssl rand -hex 32`) in `.env`.
3. Start PostgreSQL, generate Prisma Client, apply migrations, and optionally seed synthetic `DEMO` battery packs:
   ```bash
   docker compose up -d
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   ```
4. Bootstrap the initial Platform Administrator (required when `ALLOW_UNCONTROLLED_FIRST_ADMIN_BOOTSTRAP` is not enabled):
   ```bash
   BOOTSTRAP_ADMIN_EMAIL="admin@example.com" \
   BOOTSTRAP_ADMIN_NAME="Initial Admin" \
   BOOTSTRAP_ADMIN_PASSWORD="ReplaceWithStrongPassword123!" \
   BOOTSTRAP_ORG_NAME="Local Lab" \
   BOOTSTRAP_ORG_SLUG="local-lab" \
   npm run admin:bootstrap
   ```
5. Start the shared package watcher, API server, and Vite frontend together:
   ```bash
   npm run dev
   ```
   - **Frontend (Vite):** `http://localhost:5173`
   - **Backend (Express):** `http://localhost:3000`
   - **Liveness:** `GET http://localhost:3000/api/health`
   - **Readiness (DB + Storage):** `GET http://localhost:3000/api/health/ready`

## Production / Controlled Pilot Deployment

See [docs/deployment.md](docs/deployment.md) for full instructions. At a high level:

1. Prepare an environment file (`.env.production`, kept outside Git) with strong secrets (`AUTH_SECRET`, `POSTGRES_PASSWORD`) and explicit `CORS_ORIGIN`.
2. Deploy with controlled migrations and persistent volumes:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
   ```
3. Run the one-time controlled administrator bootstrap inside the `migrator` or `api` container (see [docs/deployment.md](docs/deployment.md#initial-administrator-bootstrap)).
4. Terminate TLS in front of the `web` container (`8080`) using your reverse proxy or load balancer.

## Available Scripts

| Script                    | Description                                                                   |
| ------------------------- | ----------------------------------------------------------------------------- |
| `npm run dev`             | Watches `@battery-teardown/shared`, API, and Vite frontend together           |
| `npm run build`           | Builds `packages/shared`, `apps/api`, and `apps/web` for production           |
| `npm run typecheck`       | Type-checks all workspaces                                                    |
| `npm test`                | Runs all API unit, RBAC, tenant-isolation, and security test suites           |
| `npm run lint`            | Runs ESLint across the monorepo                                               |
| `npm run format:check`    | Verifies Prettier formatting                                                  |
| `npm run db:generate`     | Generates Prisma Client                                                       |
| `npm run db:migrate`      | Applies pending Prisma migrations non-destructively (`prisma migrate deploy`) |
| `npm run db:seed`         | Seeds synthetic `DEMO` workspace & battery packs (dev/demo only)              |
| `npm run admin:bootstrap` | Runs the controlled initial Platform Administrator bootstrap CLI              |

## Documentation

- [Deployment & Operations Guide](docs/deployment.md)
- [Database, Backup, Recovery & Evidence Storage](docs/database-recovery.md)
- [Security Architecture & Hardening](docs/security.md)
- [Architecture Overview](docs/architecture.md)

## License

This repository is currently **unlicensed** (no `LICENSE` file has been added). All rights are reserved by default until a license is explicitly chosen.
