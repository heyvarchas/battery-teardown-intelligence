# Architecture Overview

## Monorepo Layout

The repository is managed with **npm workspaces** and organized into four top-level areas:

| Path              | Package                    | Responsibility                                     |
| ----------------- | -------------------------- | -------------------------------------------------- |
| `apps/web`        | `@battery-teardown/web`    | React + TypeScript frontend bundled with Vite      |
| `apps/api`        | `@battery-teardown/api`    | Node.js + TypeScript HTTP API built with Express   |
| `packages/shared` | `@battery-teardown/shared` | Shared TypeScript types and Zod validation schemas |
| `docs`            | --                          | Technical documentation and architectural notes    |

## Shared Contract Layer

`packages/shared` defines schemas and inferred TypeScript types consumed by both `apps/api` and `apps/web`:

- `healthResponseSchema` / `HealthResponse` -- Payload contract for `GET /api/health`
- `apiErrorResponseSchema` / `ApiErrorResponse` -- Standard error response envelope

## API Baseline (`apps/api`)

- **Health check:** `GET /api/health` returns `200 OK` with service status, timestamp, and uptime.
- **Error handling:** Centralized `notFoundHandler` (404) and `errorHandler` return consistent JSON error responses and suppress internal details in production.
- **Process lifecycle:** Handles `SIGINT`, `SIGTERM`, `unhandledRejection`, and `uncaughtException` with graceful HTTP server shutdown.
- **Development proxy:** `apps/web` proxies `/api/*` requests to `http://localhost:3000` (overridable via `API_PROXY_TARGET`).

## Intentionally Deferred

- Database / persistence layer
- Authentication and authorization
- Application UI screens and design system tokens
