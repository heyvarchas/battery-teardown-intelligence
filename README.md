# Battery Teardown Intelligence Platform

An engineering intelligence platform for organizing, analyzing, and benchmarking battery teardown data—from cell chemistry and mechanical architecture to pack-level design insights.

## Purpose

The Battery Teardown Intelligence Platform centralizes structured teardown records, component specifications, and comparative analytics so engineering and research teams can evaluate battery designs consistently and surface actionable technical insights.

## Technology Stack

- **Language:** TypeScript (shared base config via `tsconfig.base.json`)
- **Frontend (`apps/web`):** React + Vite
- **Backend (`apps/api`):** Node.js + Express
- **Shared Contracts (`packages/shared`):** TypeScript types and Zod validation schemas
- **Monorepo & Tooling:** npm workspaces, ESLint (flat config), Prettier, EditorConfig
- **UI Design Direction:** Swiss Modernism 2.0 (strict grid geometry, typographic clarity, high-contrast functional hierarchy, and precision data presentation — reserved for upcoming UI phases)

## Monorepo Structure

```text
.
├── apps/
│   ├── api/              # Express + TypeScript backend (@battery-teardown/api)
│   └── web/              # React + TypeScript + Vite frontend (@battery-teardown/web)
├── packages/
│   └── shared/           # Shared types and Zod schemas (@battery-teardown/shared)
├── docs/                 # Project and architecture documentation
├── .editorconfig
├── .env.example
├── .gitattributes
├── .gitignore
├── .prettierignore
├── .prettierrc.json
├── eslint.config.js
├── package.json
├── tsconfig.base.json
└── tsconfig.json
```

## Setup Instructions

### Prerequisites

- **Node.js** `>= 20.0.0` (LTS recommended)
- **npm** `>= 10.0.0`
- **Git**

### Local Setup

1. Clone the repository and enter the project directory:
   ```bash
   git clone <repository-url>
   cd battery-teardown-intelligence
   ```
2. Install all workspace dependencies from the repository root:
   ```bash
   npm install
   ```
3. Create a local environment file from the template and set your local PostgreSQL password:
   ```bash
   cp .env.example .env
   ```
   Defaults match local development (`PORT=3000`, `CORS_ORIGIN=http://localhost:5173`). Never commit `.env` or real credentials.
4. Start PostgreSQL locally via Docker Compose, generate Prisma Client, apply migrations, and optionally seed synthetic `DEMO` battery records:
   ```bash
   docker compose up -d
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   ```

### Running in Development

Start the shared package watcher, API server, and Vite frontend together:

```bash
npm run dev
```

- **Frontend (Vite):** `http://localhost:5173` (proxies `/api/*` to the backend)
- **Backend (Express):** `http://localhost:3000`
- **Health Check:** `GET http://localhost:3000/api/health` (also reachable via `http://localhost:5173/api/health`)

### Available Scripts

Run all commands from the repository root:

| Script                 | Description                                                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| `npm run dev`          | Builds `@battery-teardown/shared`, then runs `shared`, `api`, and `web` in watch mode together |
| `npm run dev:api`      | Builds `@battery-teardown/shared` and starts the API dev server                                |
| `npm run dev:web`      | Builds `@battery-teardown/shared` and starts the Vite dev server                               |
| `npm run build`        | Builds `packages/shared`, `apps/api`, and `apps/web` in dependency order                       |
| `npm run typecheck`    | Type-checks all workspaces                                                                     |
| `npm run lint`         | Runs ESLint across the monorepo                                                                |
| `npm run lint:fix`     | Runs ESLint with automatic fixes                                                               |
| `npm run format`       | Formats files with Prettier                                                                    |
| `npm run format:check` | Verifies Prettier formatting across the monorepo                                               |
| `npm run clean`        | Removes build outputs across workspaces                                                        |

## Development Status

**Stage:** Initial Monorepo Foundation

- [x] Establish repository configuration foundation
- [x] Set up npm workspaces monorepo (`apps/web`, `apps/api`, `packages/shared`, `docs`)
- [x] Configure shared TypeScript, ESLint, Prettier, and concurrent dev scripts
- [x] Add Express `/api/health` endpoint and centralized error handling
- [ ] Define Swiss Modernism 2.0 UI design tokens and application screens
- [ ] Add persistence layer, authentication, and core teardown domain workflows

## License

This repository is currently **unlicensed** (no `LICENSE` file has been added). All rights are reserved by default until a license is explicitly chosen.
