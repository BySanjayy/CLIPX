# CLIPX — Deployment and Infrastructure Plan

**Status:** Phase 1 planning document. Local + CI foundations in EP Phase 1; staging/production deployment in EP Phase 4.
**Sources:** MS §5 (stack, initial deployment, upgrade path), §45, §49, §50, §51, §54; EP §9; ARCHITECTURE.md §4, §5.7–5.9.
**Requirements:** REQ-05.04–05.13, REQ-45.02–45.03, REQ-49.01–49.04, REQ-50.01–50.05, REQ-51.01–51.04.

---

## 1. Components
| Component | Tech (MS §5) | Notes |
|---|---|---|
| `apps/web` | Next.js App Router (SSR public pages) | No financial logic |
| `apps/api` | Node LTS + Express, REST `/api/v1` | Webhooks endpoint here |
| `apps/worker` | BullMQ workers — separate process | MS §40 queues |
| Database | PostgreSQL — source of truth, automated backups | Prisma + reviewed SQL migrations |
| Cache/queue | Redis — cache (non-authoritative), sessions, rate limits, coordination, BullMQ | |
| Object storage | AWS S3 (private buckets, presigned URLs) | MS §45 |
| CDN | AWS CloudFront | Asset delivery |
| Email | AWS SES | Transactional |
| Monitoring | Sentry + CloudWatch | MS §50 |
| Payments | Razorpay Payments / Route / RazorpayX Payouts or approved alternatives | Live mode disabled (PAYMENT_FLOWS.md §0) |

## 2. Environments (MS §51)

| | Local (developer) | Development (shared) | Staging | Production |
|---|---|---|---|---|
| Purpose | Feature work | Integration (if used) | Pre-release validation | Live |
| Database | embedded-postgres (this machine) / Compose Postgres | Own DB | Own DB | Own DB, automated backups |
| Redis | Optional locally (see §5) / Compose Redis | Own | Own | Own |
| Providers | Sandbox adapters | Sandbox / provider test mode | Provider test mode | Live only after approvals (flags) |
| S3 buckets | Local adapter / none | Own | Own | Own |
| Encryption keys | Dev keys | Own | Own | Own (KMS / secret manager) |
| OAuth apps | Dev app where applicable | Own | Own | Own |
| Webhook endpoints | Tunnel/sandbox only | Own | Own | Own |
| Real payouts | Impossible | Impossible | Impossible | Feature-flagged |

All isolation items are mandated by MS §51. Whether a separate shared "development" environment exists in addition to local: **Not specified — decision needed** (MS §51 lists Development, Staging, Production).

Guards: non-production refuses to start with live provider credentials; simulated data and sandbox operations clearly labelled; no silent fallback to mocks when a production integration fails (MS §51).

## 3. Initial production deployment (MS §5)
Cost-efficient, suitable for a three-founder startup:
- AWS Lightsail or EC2 for app services (web, api) — choice **Not specified — decision needed**.
- PostgreSQL with automated backups (self-managed on the instance vs managed) — **decision needed**.
- Redis.
- S3 (+ CloudFront, SES per stack).
- Separate background worker process.
- HTTPS (TLS termination, HSTS).
- Automated deployments (GitHub Actions).
- AWS region: **Not specified — decision needed** (data-protection review may constrain it; see COMPLIANCE_CHECKLIST.md).

Upgrade path (MS §5, REQ-05.12): RDS (Postgres), ElastiCache (Redis), ECS Fargate (containers), load balancing, autoscaling. Containers built from the same Dockerfiles used in Compose so the move is configuration, not rewrite.

Infrastructure-as-code: `infrastructure/{docker,aws,terraform}/` (ARCHITECTURE.md). Use of Terraform specifically: **PROPOSED**, not mandated by MS.

## 4. Observability and operations (MS §50)
- Structured JSON logs with request correlation IDs; redaction of secrets/PII (MS §45).
- Sentry error reporting (web, api, worker); CloudWatch logs/metrics/alarms.
- Metrics: API latency, DB connections, queue depth, job failures, payment events, provider rate limits, reconciliation alerts.
- `GET /health/live`, `GET /health/ready` — detailed internals protected.
- Alerts: unresolved payment confirmation, stuck payout, reconciliation failure, ledger invariant failure, social API quota near exhaustion, repeated OAuth sync failure, queue backlog over limit, constrained DB resources. Thresholds **Not specified — decision needed**.
- Material financial inconsistency → block money-moving workflows (MS §50).
- Backups: automated Postgres backups + periodic restore tests (MS §53, §54); retention period and RPO/RTO **Not specified — decision needed**. Financial records retained per protected retention policy (MS §45) — period is a legal question.

## 5. Local environment note (this development machine)

**This machine has no Docker** (hardware virtualization disabled, no administrator rights). Therefore:
- **Local Phase 1 development uses a portable PostgreSQL via the `embedded-postgres` npm package** (downloads/runs a real PostgreSQL binary as a normal user process). Tests still run against real PostgreSQL, satisfying MS §47 "real isolated PostgreSQL instance".
- **Redis is optional locally.** Without Redis: rate limiting uses an in-memory store, cache is disabled, BullMQ workers are not started (or jobs needed for a test are invoked directly). This fallback is **local-only**; staging/production must fail fast if Redis is unavailable (MS §51 "no silent fallback").
- Testcontainers (MS §47) cannot run locally; it (or GitHub Actions service containers) is used in CI.
- **`docker-compose.yml` and CI use real Postgres and Redis containers**, so environments differ only in how Postgres/Redis are provisioned, not in application code. Postgres major version must match between embedded-postgres, Compose and production (version **to be pinned in Phase 1**).
- Local S3: filesystem or sandbox storage adapter (MinIO in Compose where Docker exists) — **PROPOSED**. Local email: sandbox adapter writing to log/file.
- Developer setup commands are documented in the README in Phase 1 and must be reproducible (EP §4 Phase 1 acceptance).

## 6. Configuration
`.env.example` documents every variable without real secrets (MS §51, REQ-51.04). Config validated at startup by a Zod schema (`packages/config`). Real `.env` files never committed (EP §9). Production secrets from a secret manager (choice **decision needed**, e.g. AWS Secrets Manager / SSM — PROPOSED).

## 7. Implementation dependencies (external)

| Dependency | Needed for | Phase | Status |
|---|---|---|---|
| Node 22 LTS, pnpm (corepack), Turborepo | Monorepo | 1 | Node 22.18.0 present; pnpm via corepack pending (D-011) |
| `embedded-postgres` package | Local DB on this machine | 1 | To install in Phase 1 |
| GitHub repository + Actions | CI | 1 | Repository https://github.com/BySanjayy/CLIPX (since 2026-11-28; **public** as of 2026-12-01 (created private on 2026-11-28; GitHub shows the repository settings were changed on 2026-11-28 14:44 UTC, outside these sessions; the user must confirm this is intended)); the `ci` workflow passes on `feat/clipx-marketplace` (first green run: https://github.com/BySanjayy/CLIPX/actions/runs/46142451024). `main` stays red until Phase 2 is merged (its commit predates the CI fixes) |
| Google OAuth client (sign-in) | Auth | 1/3 | **User action** |
| YouTube Data / Analytics API project | Social tracking | 3 | **User action** |
| Meta app (Instagram) + app review | Social tracking | 3 | **User action**, approval-gated |
| Razorpay account (test mode), RazorpayX | Funding, payouts | 4 | **User action**; production requires approvals |
| KYC / PAN verification provider | KYC | 4 | Provider **not specified** |
| AWS account (EC2/Lightsail, S3, CloudFront, SES, CloudWatch, IAM) | Staging/prod | 4 | **User action**; SES production access request |
| Sentry project | Error reporting | 4 | **User action** |
| Domain + DNS + TLS certificates | HTTPS, email sending (SPF/DKIM) | 4 | **User action** |
| SMS/OTP provider (optional phone OTP) | Auth | 1–4 | Provider not specified |
| Malware scanning for uploads | MS §45 | 2/4 | Provider not specified |
| Accountant, tax and legal advisers | Ledger, tax, compliance | 3/4 | **business/legal** |

## 8. Scalability plan (MS §49, REQ-49.04)
Plan for 1k / 10k / 100k / 1M creators is a Phase 4 deliverable; capacity is estimated from actual active users, campaign counts, submission volume and provider quotas, and no million-user readiness is claimed without load testing.

## Database encoding: UTF-8 required (D-034)

**Status: enforced at boot.** The API refuses to start in dev, staging or production when the PostgreSQL server encoding is not UTF-8 (`apps/api/src/lib/boot-checks.ts`); CLIPX stores Indian-language text. Create the production database with `ENCODING 'UTF8'` (managed PostgreSQL uses UTF-8 by default; verify with `SHOW server_encoding;`). The local development cluster in `.local/pg` predates this rule and is WIN1252 until re-created.

## Production boot refusals (summary)

The API exits before listening when, in production: simulated funding or simulated platform-connection rows exist (criterion 22); the server encoding is not UTF-8; `TRUST_PROXY` / `CLIENT_IP_TOPOLOGY_VERIFIED` are not set (below); or a simulation switch, uploads or admin approvals are enabled (config refuses them). `SANDBOX_PLATFORM_CONNECTIONS_ENABLED` and `UPLOADS_DEV_SCAN_AUTOCLEAN` are local/test only: config refuses them in dev and staging too (D-023, D-025, D-037 P-3); simulated funding stays allowed in staging (D-022).

## Migrations

Migrations are forward-only and applied with `pnpm db:migrate` (`prisma migrate deploy`). `20261128104940_state_transition_triggers` (D-038) adds three status-transition triggers; it changes no table, column or row. The existing local development database (`.local/pg`) has the first three migrations only; applying the fourth there needs the user's approval (D-035).

## Moving the local development database to UTF-8 (procedure; NOT executed; needs explicit approval)

**Known state (verified 2026-11-28 without starting the real database; D-039):** `.local/pg` is a PostgreSQL 17 cluster created by `embedded-postgres` with the Windows locale `English_India.1252`, so its server encoding is WIN1252 and its default time zone is `Asia/Calcutta`. 74 MB, 49 tables, 13,037 rows, the first three migrations only. All 566 users are `@example.com` test accounts (563 created by the browser suite); no row contains non-ASCII text. Verified on a disposable copy of the stopped folder started on another port; the real folder's content digest was identical before and after.

**Why it matters:** text outside WIN1252 is refused on write with SQLSTATE 22P05 ("character … has no equivalent in encoding WIN1252"), which the API answers as a 500. Hindi, Tamil, the rupee sign and emoji are all outside WIN1252. An encoding cannot be changed in place; the data must be loaded into a new UTF-8 database.

**Tools:** the bundled `embedded-postgres` binaries are `initdb`, `pg_ctl` and `postgres` only (no `pg_dump`, `pg_restore`, `psql`). The supported path without new downloads is `scripts/copy-db-data.mjs` (uses the installed `pg` driver). `pg_dump | pg_restore` is the standard alternative and needs the PostgreSQL 17 client tools (a separate download, to be approved).

**Risks to existing data:** the encoding change itself is lossless (every WIN1252 character exists in Unicode). The risks are operational: deleting or overwriting the old folder, running the copy into a seeded target, or starting two clusters on the same port. The procedure never deletes or writes to the old cluster.

**Procedure (each step needs the user's go-ahead; rehearsed end to end on disposable copies):**
1. Make sure nothing listens on 54329 and `.local/pg/postmaster.pid` does not exist.
2. Cold backup (exact, restorable by copying back): `cp -r .local/pg .local/pg-backup-win1252-<date>`; record file count and total bytes.
3. Keep the old cluster under a new name: `mv .local/pg .local/pg-win1252`. Nothing is deleted.
4. `pnpm db:start` creates a fresh `.local/pg` with `--encoding=UTF8 --no-locale` (scripts/dev-db.mjs), on 54329.
5. `pnpm db:migrate` applies all four migrations, including the transition triggers. **Do not seed yet.**
6. Only if the old data is wanted: start the old cluster from a *copy* of `.local/pg-win1252` on a spare port, then `node scripts/copy-db-data.mjs --from <old url> --to <new url>` (dry run), then the same with `--apply`. The tool reads the source in one read-only transaction and commits on the target only when every table's row count and content hash match and no foreign key lacks its parent.
7. `pnpm db:seed` re-syncs the permission catalogue (it adds the permissions introduced since the old seed; it deletes no user data).
8. Validate: `SHOW server_encoding` = UTF8; `_prisma_migrations` has 4 finished rows and `pnpm db:migrate` reports nothing pending; the three `%status_transition` triggers exist; inside a transaction that is rolled back, an invalid campaign status change is refused with SQLSTATE 23514 and a valid one is accepted, and Hindi / rupee sign / emoji text round-trips; `pnpm db:start` prints no encoding warning.
9. Rollback at any point: stop the new cluster, `mv .local/pg .local/pg-utf8-failed`, `mv .local/pg-win1252 .local/pg`.

**Rehearsal result (disposable clusters, 2026-11-28):** 48 tables, 13,034 rows copied (everything except `_prisma_migrations`), every content hash equal, 58 foreign keys checked with 0 orphans; a second run and a run into a non-UTF-8 target were refused; all step-8 checks passed; the same Hindi text was refused by the WIN1252 copy with SQLSTATE 22P05.

**Notes:** (1) timestamps the application wrote to the old cluster before the D-039 time-zone fix are 5 h 30 min early in absolute terms (see D-039 F3); they are copied unchanged, which is acceptable for test data. (2) The new cluster uses the C collation (`--no-locale`), so name sorting is by code point. (3) Because the old data is test accounts only, skipping step 6 and keeping `.local/pg-win1252` as an archive is a valid choice.

**Approval still needed:** the user's explicit approval to run steps 1–9 on the real `.local/pg`, and the choice between copying the data (step 6) and starting empty.

## Client IP derivation: production gate (D-019)

**Status: BLOCKING for staging and production.** The API trusts `X-Forwarded-For` only from proxies listed in `TRUST_PROXY` and refuses to boot in staging/production unless `TRUST_PROXY` is set and `CLIENT_IP_TOPOLOGY_VERIFIED=true`.

Known limitation: the Next.js rewrite (`/api/v1/*` -> API) forwards the client's `X-Forwarded-For` unchanged and adds none. So:
- locally, client IPs are not trustworthy (all users appear as the proxy address unless `TRUST_PROXY=loopback`, which then trusts client-supplied headers);
- in production the edge must **overwrite or append** `X-Forwarded-For` with the real socket address, and the API must not be reachable except through trusted hops.

Checklist before setting `CLIENT_IP_TOPOLOGY_VERIFIED=true`:
1. The API listens on a private interface (`API_HOST`) and its port is not reachable from the internet (security group / firewall test from outside).
2. Route `/api/v1` from the load balancer directly to the API, or confirm the hop in front of the API appends the real client address.
3. `TRUST_PROXY` lists exactly those hops (CIDR of the load balancer subnet, `loopback` only if Next.js runs on the same host behind that load balancer).
4. Test: request with a forged `X-Forwarded-For: 203.0.113.1` from outside; the session/audit IP recorded must be your real egress IP, not 203.0.113.1.
5. Record the test result and date in DEVELOPMENT_PROGRESS.md.

