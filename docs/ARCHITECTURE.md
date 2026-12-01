# CLIPX — Architecture

> **Implementation status (2026-11-27, end of Phase 2 work):** foundation (Phase 1) plus the non-financial marketplace (Phase 2). The table lists what exists with its evidence; everything else in this document is still the *target* architecture from `MASTER_SPECIFICATION.md`. Documents are not proof that anything works; code + tests are.

## 1. Implemented components

| Component | Path | Status | Evidence |
|---|---|---|---|
| Monorepo (pnpm 10 + Turborepo, TS strict) | root | VERIFIED | `pnpm turbo run lint typecheck test build` green (see DEVELOPMENT_PROGRESS) |
| Shared contracts (Zod, envelopes, error codes, RBAC, campaign state machine, reward-rule schemas, notification types) | `packages/contracts` | VERIFIED | 10 unit tests + exercised by every API test |
| Config (fail-fast env, real-money guard, D-029 switches, client-IP production gate) | `packages/config` | VERIFIED | 12 unit tests |
| Money/ids utilities (integer paise, INR format) | `packages/utilities` | VERIFIED | 22 unit tests |
| Auth primitives (Argon2id, JWT, `can()`, maker-checker) | `packages/auth` | VERIFIED | 8 unit tests |
| Database (Prisma 7, 3 migrations, CHECKs, append-only triggers, partial unique indexes, seed with flags + 16 categories; UTF-8 clusters) | `packages/database` | VERIFIED | 15 integration tests on real PostgreSQL 17 |
| Integrations behind interfaces: FundingGate (unfunded / sandbox), PlatformConnectionCheck (unavailable / sandbox), StorageAdapter (local private) + MalwareScanner (none / dev autoclean) | `packages/integrations` | VERIFIED (local/test only) | 7 unit tests; production uses the fail-closed implementations |
| REST API Phase 1 (envelopes, CSRF, auth + throttling + refresh grace + re-auth, sessions, me, workspaces, orgs, invitations, idempotency, audit, outbox, rate limits, health) | `apps/api` | VERIFIED (scope listed) | api.integration.test.ts |
| REST API Phase 2: campaigns (builder, lifecycle, rule versions, assets with post-approval re-review, sandbox funding, admin review), marketplace (discovery, joining, applications, invitations, bookmarks, featured, categories), creators (onboarding, profiles, dashboards, org brands with optimistic concurrency, agencies, saved lists), engagement (notifications with gated types, preferences, support, referrals, leaderboard), files | `apps/api/src/modules/*` | VERIFIED (scope listed) | 320 API tests incl. role-matrix (1,016 cells), builder read-back, audit trail, security review |
| Worker: outbox email relay, outbox retention, campaign scheduling, campaign expiration, campaign-invitation expiry, notification email (PollingScheduler, D-024); `run-once <job>` CLI for local/test | `apps/worker` | VERIFIED | 33 integration tests; run-once used by the brand-journey e2e |
| Boot checks (production refuses simulated data, non-UTF-8 databases, unverified client-IP topology, simulation/upload/approval switches) | `apps/api/src/lib/boot-checks.ts`, `packages/config` | VERIFIED | boot-checks.integration.test.ts, config env tests |
| API contract: OpenAPI 3.1 for every implemented route + drift test (code routes vs spec, both directions) | `docs/OPENAPI.yaml`, `apps/api/src/openapi-drift.test.ts` | VERIFIED | 269 operations, all $refs resolve; drift test 4/4 |
| Design tokens + UI components (Select, Textarea, Checkbox, Switch, Dialog with focus trap/return, Toast, Breadcrumbs, CursorPagination, DataTable, StatTile, Progress, SimulatedBadge, ...; 44 px targets) + Storybook 10 | `packages/ui` | IMPLEMENTED (Storybook static build OK; not every component has a story) | exercised by e2e: axe, keyboard, 44 px target, reduced-motion checks |
| Web: public site, auth, creator / brand / agency / admin areas incl. discover, detail, builder, applications, onboarding, notifications, support, referrals | `apps/web` | VERIFIED (scope listed; manual screen-reader pass not done) | 61 Playwright tests: continuous creator and brand journeys, 9 widths, axe WCAG 2.2 AA light + dark, keyboard-only flows, 44 px targets, loading/empty/error states, no dead buttons, gated features |
| Docker Compose (Postgres, Redis, MinIO, Mailpit) | `docker-compose.yml` | UNVERIFIED | not runnable on dev machine (D-015); never executed |
| CI (GitHub Actions) | `.github/workflows/ci.yml` | VERIFIED on `feat/clipx-marketplace` | First green run on `c6235cd` (2026-11-28): https://github.com/BySanjayy/CLIPX/actions/runs/46142451024 (install, audit, generate, format, lint, typecheck, migrate + seed, 576 unit/integration tests, build, 70 browser tests in two shards). `main` is red until Phase 2 is merged |
| Redis, BullMQ, S3, SES, Sentry, payments, real social APIs, ledger, rewards, payouts, fraud, admin 2FA | - | NOT_STARTED | Phases 3-4 (admin 2FA is a production gate, D-026) |

Runtime as built (Phases 1-2): browser -> Next.js (:3000, rewrites `/api/v1/*`) -> Express API (:4000) -> PostgreSQL. Worker runs a PollingScheduler (D-024) for scheduling/expiration/retention jobs and polls `outbox_events` (FOR UPDATE SKIP LOCKED) to send email (file transport locally, SMTP otherwise). Auth: 15-minute HS256 access JWT in HttpOnly `clipx_at` cookie; opaque rotating refresh token (SHA-256 stored) in HttpOnly SameSite=Strict `clipx_rt` cookie scoped to `/api/v1/auth`; session row checked per request; CSRF double-submit (`clipx_csrf` cookie + `X-CSRF-Token`).

## 2. Architectural style

- **Modular monolith** (MS §5). One API process, one worker process, one web app. No microservices.
- Domain modules inside `apps/api` with clear boundaries; shared logic in `packages/*`.
- **Single authoritative financial implementation** in `packages/financial-engine` and `packages/reward-engine`, used only by API and worker. Frontend never computes payable amounts (MS §6, §56).
- Shared Zod contracts in `packages/contracts` used by web, api and worker (MS §6).

## 3. Target repository layout (MS §6, D-010)

```text
Clipx/                      # repo root (D-010)
├── apps/
│   ├── web/                # Next.js App Router, TS strict, Tailwind, shadcn/ui+Radix, TanStack Query, RHF+Zod
│   ├── api/                # Express + TS, REST /api/v1, Zod schemas, OpenAPI 3.1
│   └── worker/             # BullMQ workers (separate process)
├── packages/
│   ├── ui/                 # design system + Storybook
│   ├── database/           # Prisma schema, reviewed SQL migrations, seed
│   ├── contracts/          # Zod request/response schemas, error codes, enums
│   ├── auth/               # session, token, password hashing, permission checks
│   ├── config/             # env loading/validation, shared tsconfig/eslint
│   ├── integrations/       # provider adapters: social, payments, payouts, email, KYC (+ sandbox adapters)
│   ├── financial-engine/   # ledger, journals, balances, idempotency helpers
│   ├── reward-engine/      # CPM, fixed-post, retainer, pool calculators (pure, versioned)
│   ├── fraud-engine/       # explainable risk signals + scoring
│   └── utilities/
├── infrastructure/{docker,aws,terraform}/
├── tests/{unit,integration,e2e,security,financial,load}/
├── docs/
├── scripts/
├── docker-compose.yml
├── .env.example
├── package.json
└── README.md
```

Tooling (D-011, proposed): pnpm workspaces + Turborepo, Node 22 LTS, pinned versions, committed lockfile.

## 4. Runtime topology

```text
            Browser (SSR public pages, app shells)
                         │ HTTPS
                ┌────────▼────────┐
                │  apps/web       │ Next.js (SSR/RSC); calls API; no financial logic
                └────────┬────────┘
                         │ REST /api/v1 (cookies, CSRF-protected)
                ┌────────▼────────┐         ┌──────────────────┐
                │  apps/api       │──────── │ Provider webhooks │ (Razorpay payments/payouts; signed)
                │  Express        │         └──────────────────┘
                └──┬───────┬──────┘
          SQL tx   │       │ enqueue / outbox
        ┌──────────▼──┐  ┌─▼────────┐
        │ PostgreSQL  │  │  Redis   │ cache (non-authoritative), sessions, rate limits, BullMQ
        │ (truth)     │  └─┬────────┘
        └──────────▲──┘    │
                   │  ┌────▼────────┐
                   └──│ apps/worker │ tracking, settlement, payouts, outbox dispatch, email…
                      └────┬────────┘
                           │ adapters (packages/integrations)
          YouTube / Meta / Razorpay / RazorpayX / SES / S3 / KYC provider (sandbox locally)
```

## 5. Key cross-cutting designs (planned)

### 5.1 Authentication and authorization (MS §11, §31)
- Argon2id password hashing; short-lived access token + rotating refresh session families; HttpOnly/Secure/SameSite cookies; CSRF protection on cookie-auth mutations.
- Google OAuth, optional phone OTP (provider-gated), TOTP 2FA, mandatory stronger auth for privileged admins.
- RBAC + organization membership scoping; **every object lookup checks ownership/membership in the API** (not the UI). Maker-checker for high-risk financial actions.
- One user account → multiple roles/memberships; workspace switching.

### 5.2 Mutation pipeline for sensitive operations (MS §39)
`auth → schema → permission → idempotency key + request fingerprint → BEGIN → lock rows → validate state → domain op → ledger post → audit + outbox → store idempotency result → COMMIT → respond`. No external API calls inside DB transactions; external side effects go through a transactional outbox with idempotent consumers.

### 5.3 Financial ledger (MS §23, §24)
- Immutable double-entry: `ledger_transactions` + `ledger_entries` (positive amounts, direction DEBIT/CREDIT), balance validated before posting, never updated/deleted; corrections are linked compensating transactions.
- Balances (`balance_projections`) are derived only. Cached values never authorize writes (MS §49).
- Amounts: integer paise as BIGINT; JSON as strings (D-012).
- Mutually exclusive budget buckets: unallocated + reserved + allocated = confirmed net funding.

### 5.4 State machines (MS §16, §17, §20, §25)
Separate machines for campaign, application, submission review, earnings, withdrawal, payment. Transitions enforced server-side, audited, with optimistic concurrency (`version` column) or row locks.

### 5.5 Social integrations (MS §18)
`SocialPlatformAdapter` interface; YouTube (Google OAuth + Data API + Analytics API) and Instagram (Meta official APIs) first; TikTok/Facebook/X adapters stubbed and disabled. Encrypted OAuth credentials, validated state + PKCE. URL domain allowlist; server never fetches arbitrary URLs (SSRF). Unavailable data ≠ zero.

### 5.6 Background jobs (MS §40)
BullMQ queues listed in MS §40; each job has a business operation ID, validated input, retry with exponential backoff + jitter, timeout, dead-letter, idempotent processing; financial ops never blindly retried after ambiguous provider results (reconcile first).

### 5.7 Environments and sandbox adapters (MS §51)
Dev / staging / production isolated (DB, Redis, buckets, keys, OAuth apps, webhooks). Deterministic sandbox adapters for payments, payouts, social metrics, email, KYC — clearly labeled; no silent fallback to mocks in production; real payouts impossible outside production.

### 5.8 Observability (MS §50)
Structured JSON logs with request correlation IDs and redaction; Sentry + CloudWatch; `/health/live`, `/health/ready`; alerts on stuck payments/payouts, reconciliation or ledger-invariant failure, quota exhaustion, queue backlog. Material financial inconsistency blocks money-moving workflows.

### 5.9 Deployment (MS §5)
Initial: Docker Compose on AWS Lightsail/EC2, managed-backup PostgreSQL, Redis, S3 + CloudFront, SES, HTTPS, separate worker, GitHub Actions. Upgrade path: RDS, ElastiCache, ECS Fargate, ALB, autoscaling.

## 6. Diagrams still to produce (Phase 1)
- ER diagram (`DATABASE_SCHEMA.md`), sequence diagrams for funding, submission, settlement, withdrawal (`PAYMENT_FLOWS.md`, `USER_FLOWS.md`), state diagrams (`STATE_MACHINES.md`), threat model (`SECURITY.md`).
