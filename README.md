# CLIPX

Creator rewards marketplace by LIMAT. India first, INR. Brands fund campaigns; creators post content and earn from verified results.

> **Status:** Phase 1 (foundation). No real money moves. Payments, payouts, social integrations and reward calculation are not implemented yet. See `docs/DEVELOPMENT_PROGRESS.md` and `docs/FEATURE_MATRIX.md`.

## Repository layout

| Path                                                                | What                                                                           |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `apps/web`                                                          | Next.js 16 (App Router): public site, auth screens, creator/brand/admin shells |
| `apps/api`                                                          | Express 5 REST API under `/api/v1`                                             |
| `apps/worker`                                                       | Background worker (Phase 1: transactional outbox email relay)                  |
| `packages/contracts`                                                | Zod schemas, error codes, role/permission catalog shared by all apps           |
| `packages/auth`                                                     | Password hashing, access tokens, permission checks                             |
| `packages/database`                                                 | Prisma schema, reviewed SQL migrations, seed, test DB helper                   |
| `packages/config`                                                   | Validated environment config, brand constants                                  |
| `packages/ui`                                                       | Design tokens and React components                                             |
| `packages/utilities`                                                | Integer-paise money helpers, ids, time                                         |
| `packages/{financial,reward,fraud}-engine`, `packages/integrations` | Scaffolds for Phases 3–4                                                       |
| `infrastructure/`, `tests/`, `scripts/`                             | Infra plans, cross-cutting test notes, dev scripts                             |
| `docs/`                                                             | Specification, decisions, architecture, planning documents, progress records   |

## Requirements

- Node.js 22 LTS (`.nvmrc`), pnpm 10 via Corepack: `corepack enable` (or `corepack enable --install-directory <user-bin>` without admin rights)
- PostgreSQL 17. Either Docker (`docker compose up -d postgres`) or, with no Docker, the bundled portable Postgres (`pnpm db:start`, see D-015)

## First-time setup

```bash
pnpm install
cp .env.example .env            # then set JWT_ACCESS_SECRET (command in the file)
pnpm db:start                   # terminal 1: local Postgres on :54329 (no Docker)
pnpm db:generate
pnpm db:migrate                 # apply reviewed migrations
pnpm db:seed                    # roles/permissions + feature flags (all OFF); no users
```

## Everyday commands

| Command                                              | Does                                                                                                                                                |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                           | Web on :3000, API on :4000, worker (all watch mode)                                                                                                 |
| `pnpm lint` / `pnpm typecheck` / `pnpm format:check` | Static checks                                                                                                                                       |
| `pnpm test`                                          | Unit + integration tests (integration tests start a throwaway real Postgres, or use `TEST_DATABASE_URL`)                                            |
| `pnpm build`                                         | Production builds                                                                                                                                   |
| `pnpm test:e2e`                                      | Playwright against production builds (run `pnpm build` and `pnpm db:start` first; `pnpm --filter @clipx/web exec playwright install chromium` once) |
| `pnpm db:migrate:dev --name <change>`                | Create a new migration (review the SQL before committing)                                                                                           |

Local emails (verification, password reset, invitations) are written to `.local/mail/` by the worker when `EMAIL_TRANSPORT=console`. With Docker, use Mailpit (`EMAIL_TRANSPORT=smtp`, `SMTP_URL=smtp://localhost:1025`, UI on :8025).

## Safety rules

- Never commit `.env` or secrets. `.env.example` is the template.
- `REAL_MONEY_ENABLED` must stay `false`; the config refuses it outside production (D-013).
- Do not edit `docs/MASTER_SPECIFICATION.md`, `docs/MASTER_EXECUTION_PROMPT.md` or `docs/source/`.
