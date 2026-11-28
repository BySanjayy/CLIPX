# CLIPX — Decision Log

Format: each decision has an ID, date, status, context, decision, rationale, and whether user/production approval is needed.

Statuses: `PROPOSED` (awaiting user review) · `ACCEPTED` (user approved or purely procedural) · `SUPERSEDED`.

**Approval record:** 2026-11-27 — user approved Git initialization and D-003 through D-011 "with the conditions and clarifications listed in the audit"; acknowledged D-008; D-013 remains subject to business and legal approval.

Spec references use `MS §N` = `docs/MASTER_SPECIFICATION.md` section N, `DS §N` = the embedded design specification appended at the end of the master spec (its numbering is preserved in the PDF), `EP §N` = `docs/MASTER_EXECUTION_PROMPT.md` section N.

---

## D-001 — Location of authoritative specification files
- **Date:** 2026-11-27 · **Status:** ACCEPTED (procedural, reversible)
- **Context:** User supplied files in `docs/source/`. EP §2 and the session-safety rules require `docs/MASTER_SPECIFICATION.md` and `docs/MASTER_EXECUTION_PROMPT.md`.
- **Decision:** Copied (not moved) both files to `docs/`. Originals kept untouched in `docs/source/`. Byte-identical, verified by SHA-256:
  - `MASTER_SPECIFICATION.md` — `da4e43bbd5b12c822232d54c6f27013e7f0302e062ce0353b7c26a9e0d3cb821`
  - `MASTER_EXECUTION_PROMPT.md` — `8eafeaa3729fc4e2ac8e0ab4f847f07dffec0c44db371af8148d2f8ae3ed744e`
  - `CLIPX_ORIGINAL_SPECIFICATION.pdf.pdf` — `c04cd08b4d83f32421b95b6df3fcda413b9dec93b5a2fe2f6e687878e956086a`
- **Rationale:** Satisfies required paths without destroying user-provided originals.
- **Approval needed:** No. User may delete one copy later if preferred.

## D-002 — Markdown spec has PDF-conversion artifacts; PDF used to resolve numbering
- **Date:** 2026-11-27 · **Status:** ACCEPTED (procedural)
- **Context:** `MASTER_SPECIFICATION.md` was converted from the PDF. Conversion inserted stray `##` prefixes and dropped list numbering (e.g. `## 26. Analytics.` among bullets, design-spec section numbers missing). Text comparison (`pdftotext`) shows same content and same ending.
- **Decision:** Do not edit the master spec (EP §2 rule 2). Treat MD as authoritative text; consult the PDF when numbering or list structure is ambiguous. Feature matrix uses MD section numbers `§1–§56` and design-spec section numbers from the PDF (`DS §1–§14`).
- **Approval needed:** No.

## D-003 — Phase mapping: spec's 9-phase roadmap vs execution prompt's 4 phases
- **Date:** 2026-11-27 · **Status:** ACCEPTED — user approved 2026-11-27
- **Context:** MS §53 defines Phases 0–8. EP §4 mandates exactly four phases that group them and controls order + approval gates.
- **Decision:** EP controls. Mapping:
  | EP phase | MS §53 phases included |
  |---|---|
  | Phase 1 — Foundation | Phase 0 (planning docs) + Phase 1 (monorepo, DB, auth, authz, orgs, design system, public site, shells, CI) |
  | Phase 2 — Marketplace | Phase 2 (discover, details, creation, joining, applications, bookmarks, dashboards) + Phase 7 marketplace items (agencies, referrals, leaderboards, premium placements, support) |
  | Phase 3 — Integrations/rewards/ledger | Phase 3 (social, submission, review, snapshots, workers) + Phase 4 (reward engines, budget, ledger, settlement, reconciliation) + fraud foundations from Phase 6 + analytics from Phase 7 |
  | Phase 4 — Payments/production | Phase 5 (funding, checkout, webhooks, wallet, KYC, payouts, refunds, invoices) + Phase 6 (fraud ops, holds, disputes, admin approvals, revenue, monitoring, audit) + Phase 8 (hardening) |
- **Note / conflict:** MS §44 says extended features should come "after the core earning and payment system is reliable", but EP §4 puts agencies/referrals/leaderboards/premium placements in Phase 2. Proposed resolution: build their non-financial parts in Phase 2; any part that moves money (referral rewards, agency fee tiers, paid placements, subscriptions) stays `FEATURE_GATED` until Phase 3/4 ledger + payments exist.
- **Approval needed:** Yes — user to confirm mapping.

## D-004 — Brand palette conflict (emerald vs reference orange)
- **Date:** 2026-11-27 · **Status:** ACCEPTED — user approved 2026-11-27 (emerald)
- **Context:** MS §7 defines an emerald primary palette (`--primary #047857`, gold for rewards). The embedded design spec (DS §3) documents the reference site's orange palette (`#FF6207`), and DS §13 says not to ship their orange-on-white combination and to pick preset B, C or D. Preset D is Emerald (`#10B981`).
- **Decision (proposed):** Use MS §7 emerald tokens as the CLIPX palette (matches DS preset D direction and avoids copying reference identity). Adopt DS §3 *token architecture* (semantic CSS variables, light/dark themes, payout-model colors, color-mix tints). Payout-model colors from DS §3.2 kept but "Retainer = brand color" changes to emerald → conflicts with Per-post green `#22C55E`. Proposed: Retainer = reward gold `#D4A843`, Per post = green, CPM = blue `#2F5BEA`, Pool = purple `#8B5CF6`; verify contrast and distinctness in Phase 1.
- **Approval needed:** Yes (brand decision).

## D-005 — Route naming conflict
- **Date:** 2026-11-27 · **Status:** ACCEPTED — user approved 2026-11-27
- **Context:** MS §9 sitemap uses `/creator/*`, `/brand/*`, `/agency/*`, `/admin/*`, `/blog/[slug]`. DS §11 proposed route map uses `/c/*`, `/b/*`, `/articles/[slug]`, plus `/c/drafts` and `/c/partner`.
- **Decision (proposed):** MS §9 is authoritative. Use MS §9 routes. DS-only concepts mapped: drafts → `/creator/submissions?tab=drafts` (or added `/creator/drafts` if user wants); partners → `/creator/referrals`; articles → `/blog/[slug]` and `/resources`.
- **Approval needed:** Yes, lightweight.

## D-006 — Breakpoints, spacing base, container width
- **Date:** 2026-11-27 · **Status:** ACCEPTED — user approved 2026-11-27
- **Context:** MS §7: 4px spacing, ~1280px marketing container, test widths 320–1920. DS §5/§10: 8px base, ~1200px container, breakpoints 640/1024/1280.
- **Decision (proposed):** 4px spacing scale (8px rhythm is a subset). Container 1280px max (content ≈1200px inside padding). Layout breakpoints: Tailwind `sm 640 / md 768 / lg 1024 / xl 1280 / 2xl 1440`; all nine MS §7 widths are mandatory *test viewports* in Playwright visual/responsive checks.
- **Approval needed:** No unless user objects.

## D-007 — Theme strategy
- **Date:** 2026-11-27 · **Status:** ACCEPTED — user approved 2026-11-27
- **Context:** DS §2/§11: light marketing site, dark creator app by default, theme switch. MS §7 is silent on dark mode.
- **Decision (proposed):** Implement light + dark token sets from day one; marketing defaults light, creator app defaults dark, brand/admin default light; user override persisted per account (not only localStorage). WCAG AA contrast checked in both themes.
- **Approval needed:** Yes, lightweight.

## D-008 — Reference materials unavailable
- **Date:** 2026-11-27 · **Status:** ACCEPTED (limitation record) — acknowledged by user 2026-11-27
- **Context:** MS §2 requires analysis of a screen recording, a technical research document, contentrewards.com, its discover page and help center.
- **Facts:** No screen recording and no separate technical research document exist in the repository. The embedded design spec (DS) is a written analysis of the recording made by a third party; it is secondary evidence, not the recording. Reference websites have not been inspected in this session.
- **Decision:** `REFERENCE_ANALYSIS.md` will be built from DS with every item tagged by evidence class, and items needing the recording marked `BLOCKED`. Public reference pages may be inspected in Phase 1 only for structure (never copying code, copy, assets). Authenticated screens will not be claimed as inspected.
- **Approval needed:** User may supply the recording/research document.

## D-009 — Git initialization
- **Date:** 2026-11-27 · **Status:** ACCEPTED — user approved 2026-11-27; executed (see below)
- **Context:** `C:\Users\SEC\Desktop\Claude\Clipx` is not a Git repository. Session rules require approval before `git init`.
- **Proposal:** `git init -b main` at `Clipx/`, add `.gitignore` (node_modules, .env*, build output, OS files; `!.env.example`), first commit = docs setup only on `main`, then branch `feat/clipx-foundation` for Phase 1. No remote, no push.
- **Open question:** whether to commit the 400 KB PDF (recommended: yes, it is source of truth) and both copies of the spec files.

## D-010 — Repository root
- **Date:** 2026-11-27 · **Status:** ACCEPTED — user approved 2026-11-27
- **Context:** MS §6 shows a `clipx/` root. Current folder is `Clipx/`.
- **Decision (proposed):** Treat existing `Clipx/` as the monorepo root (no nested `clipx/` folder). Package scope `@clipx/*`.
- **Approval needed:** No unless user objects.

## D-011 — Package manager and monorepo tooling (to confirm in Phase 1)
- **Date:** 2026-11-27 · **Status:** ACCEPTED — user approved 2026-11-27 (pnpm install deferred to Phase 1)
- **Context:** MS §5/§6 mandate monorepo, pinned deps, committed lockfile, but name no package manager. Node v22.18.0 available locally.
- **Decision (proposed):** pnpm workspaces + Turborepo; Node 22 LTS pinned via `.nvmrc` / `engines`. Exact versions chosen and pinned at Phase 1 start.
- **Approval needed:** No unless user objects. Requires pnpm install (via corepack).

## D-012 — Money representation
- **Date:** 2026-11-27 · **Status:** ACCEPTED (direct from MS §22, §35)
- **Decision:** INR stored as integer paise (`BIGINT` in Postgres, `bigint` in TS), serialized as decimal strings in JSON (`"5000000"`). No floating point anywhere in financial paths. Intermediate CPM math uses integer arithmetic with cumulative-entitlement-minus-prior-allocation (MS §22.1).

## D-013 — Commercial defaults are test-only
- **Date:** 2026-11-27 · **Status:** ACCEPTED as test-only rule (MS §23, §46) — production values remain subject to business + legal approval
- **Decision:** Fee %, minimums, windows, holds from MS §23 seeded as *versioned, configurable, test* settings. GST/TDS never hardcoded; tax engine configurable with an explicitly labeled simulated test profile. Production real-money flows disabled by feature flag until provider, legal, and accounting approvals are recorded.
- **Approval needed:** Production values need business/legal approval (Phase 4).

## D-014 — Line-ending policy (`.gitattributes`)
- **Date:** 2026-11-27 · **Status:** ACCEPTED (procedural, part of approved git setup)
- **Context:** Global git config on this machine has `core.autocrlf=true`, which could convert LF→CRLF on checkout and change the bytes (and SHA-256) of the authoritative spec files. All current docs are LF.
- **Decision:** `.gitattributes` sets `* text=auto eol=lf`; `docs/source/**`, `docs/MASTER_SPECIFICATION.md`, `docs/MASTER_EXECUTION_PROMPT.md` are `-text` (stored and checked out byte-for-byte); images/fonts/PDF `binary`.
- **Verification:** `git check-attr` confirmed `text: unset` for spec files, `binary: set` for the PDF.

## D-009 execution record
- 2026-11-27: `git init -b main` in `C:\Users\SEC\Desktop\Claude\Clipx`. Commit author = existing global git identity on this machine (not changed by Claude). No remote configured, nothing pushed. `.gitignore` verified with `git check-ignore` (env files, keys, node_modules, build/test output ignored; `.env.example` tracked).

## D-015 — Local database without Docker (Phase 1 dev machine)
- **Date:** 2026-11-27 · **Status:** ACCEPTED — user chose "Portable Postgres, no admin" 2026-11-27
- **Context:** Environment check at Phase 1 start: no Docker, no PostgreSQL, no Redis, WSL not installed, CPU virtualization disabled in firmware, shell not elevated. Docker Desktop is impossible on this machine as it stands.
- **Decision:** Local dev and integration tests use real PostgreSQL binaries via the `embedded-postgres` npm package (runs as the user, data under `.local/pg`, git-ignored). `docker-compose.yml` (Postgres, Redis, MinIO, Mailpit) is still written for other machines and CI; GitHub Actions runs Postgres and Redis as service containers. Redis is not used in Phase 1: rate limiting uses an in-memory store (single API process only); a Redis store is required before running more than one API instance (Phase 4 hardening). This is a local-environment substitution, not a stack change (MS §5 still governs production).
- **Risk:** docker-compose.yml cannot be executed on this machine; it is verified in CI only.

## D-016 — Pinned dependency versions (Phase 1)
- **Date:** 2026-11-27 · **Status:** ACCEPTED (procedural, MS §5 "current compatible stable versions, pinned")
- **Decision:** Exact versions pinned, no `^`/`~`; lockfile committed. Chosen stable lines (pre-release and brand-new majors avoided): pnpm 10.34.9, Turborepo 2.11.13, TypeScript 5.9.3 (TS 7 native compiler not yet assumed compatible with Next/Prisma tooling), Next.js 16.4.6, React 19.3.1, Tailwind CSS 4.3.5, Express 5.3.0, Zod 4.6.7, Prisma 7.10.1 (`prisma` CLI `latest` tag is an 8.0 RC, so 7.10.1 stable is used), Vitest 4.1.12, ESLint 9.39.5 (maintenance line, plugin compatibility), Playwright 1.65.1. Exact list lives in the package.json files.

## D-017 — Product name and logo (placeholder)
- **Date:** 2026-11-27 · **Status:** ACCEPTED — user chose "CLIPX wordmark placeholder" 2026-11-27
- **Decision:** Name stays CLIPX. An original SVG wordmark + emerald mark is created, clearly labeled PLACEHOLDER, rendered through a single `Logo` component in `@clipx/ui` so it can be swapped in one place. Brand name string lives in `@clipx/config`.

## D-018 — Disk cleanup performed
- **Date:** 2026-11-27 · **Status:** RECORD — user approved "Clear npm cache + Temp"
- **Action:** `npm cache clean --force` and deletion of files older than 1 day in the user Temp folder (excluding Claude's session folder). Free space on C: went from 7.5 GB to 12 GB. No other deletions.

## D-019 - Phase 1 auth and API parameters (implementation defaults)
- **Date:** 2026-11-27 - **Status:** SUPERSEDED by "D-019 ACCEPTED WITH CONDITIONS" in the Phase 2 decisions section below
- **Context:** MS 11/31/39 require the mechanisms but give no values. The API design doc marked these as decisions needed.
- **Implemented defaults:**
  - Access token: HS256 JWT, 15 min (`ACCESS_TOKEN_TTL_SECONDS`), HttpOnly SameSite=Lax cookie `clipx_at`; Bearer header accepted for non-browser clients.
  - Refresh: opaque 32-byte token, SHA-256 stored, 30-day session (`REFRESH_TOKEN_TTL_SECONDS`), rotated on every use, reuse revokes the session family; HttpOnly SameSite=Strict cookie `clipx_rt`, path `/api/v1/auth`.
  - CSRF: double-submit (`clipx_csrf` readable cookie + `X-CSRF-Token` header) on every unsafe cookie request; `GET /api/v1/auth/csrf` issues it.
  - Password: 10-128 characters, not trivially repetitive; Argon2id m=19 MiB, t=2, p=1 (OWASP baseline).
  - Lockout: 10 consecutive failures lock login for 15 min, with the same generic error. Rate limits (per IP, in-memory): login 20/15 min per IP+email, register 20/h, password reset 5/h per IP+email, email verification 10/h.
  - Registration always returns 202 (no enumeration); login allowed before email verification, but creating orgs, inviting and accepting invitations require a verified email.
  - Token lifetimes: email verification 24 h, password reset 1 h (single use, revokes all sessions), invitation 7 days. Idempotency records kept 24 h, scoped per user + route; `Idempotency-Key` required on org create and invitations.
  - Non-members get 404 for another tenant's organization (not 403).
  - Generic error codes added to the MS 39 list: VALIDATION_FAILED, NOT_FOUND, CONFLICT, RATE_LIMITED, CSRF_INVALID, INTERNAL_ERROR, SERVICE_UNAVAILABLE, FEATURE_DISABLED, EMAIL_NOT_VERIFIED, INVALID_TOKEN. (docs/API_DESIGN.md proposed `CSRF_TOKEN_INVALID`; code uses `CSRF_INVALID` and is authoritative.)
  - Outbox payloads for verification/reset/invite emails contain the raw one-time token (needed to send the link); rows are DB-only, never logged. Retention/cleanup of done rows: decision needed.
- **Approval needed:** Yes. All values are env- or code-configurable.

## D-020 - Storybook deferred
- **Date:** 2026-11-27 - **Status:** SUPERSEDED (accepted: install in Phase 2, see below)
- **Context:** MS 5 lists Storybook (REQ-08.22). Disk had ~4.7 GB free after Phase 1 installs; Storybook adds several hundred MB.
- **Decision:** Not installed in Phase 1. Components are verified through Playwright + axe on real pages. Install at the start of Phase 2 once disk space allows, or drop if the user prefers a design-system page.

## D-021 - Testcontainers substitute
- **Date:** 2026-11-27 - **Status:** SUPERSEDED (accepted with conditions, see below)
- **Context:** MS 47 names Testcontainers; it needs Docker, which this machine cannot run.
- **Decision:** Integration tests start a throwaway real PostgreSQL 17 via `embedded-postgres` (`@clipx/database/testing`), or use `TEST_DATABASE_URL` (CI Postgres service). Same real-database guarantee, no Docker.

## Closure review note (2026-11-27)
- D-019, D-020, D-021 and the dark-theme values remain **PROPOSED**. Analysis, risks and recommendations: `docs/PHASE2_READINESS.md` section 6. D-019 recommendation changes the rate-limit keys/values and the lockout model before Phase 2 (G-01, G-07); those values need user approval.
- Branch strategy for Phase 2 is a proposal in `docs/PHASE2_READINESS.md` section 8; no merge has been made.

---

# Phase 2 decisions (user approval 2026-11-27, "CLIPX — PHASE 1 CLOSURE DECISIONS AND EXPLICIT PHASE 2 APPROVAL")

**Approval record:** 2026-11-27 — user approved Phase 2 with the safeguards below; D-019 approved with conditions; D-020 approved; D-021 approved with conditions; dark theme provisionally approved. Values marked *chosen* were left open by the user and set by the implementer; they are recorded here and can be changed by the user.

## D-019 — Auth and API parameters — **ACCEPTED WITH CONDITIONS** (supersedes the PROPOSED entry above)
- **Approved as implemented:** 15-min access token; rotating refresh tokens, 30-day maximum session; cookie flags (`clipx_at` HttpOnly Lax, `clipx_rt` HttpOnly Strict path `/api/v1/auth`, `clipx_csrf` readable) and CSRF double-submit; Argon2id; password 10–128 chars; enumeration-safe registration (always 202); link lifetimes (verify 24 h, reset 1 h single-use, invitation 7 d); 404 for non-members; the 10 additional error codes.
- **Approved rate limits (implemented in Phase 2 unit 1):** registration 100/h per IP and 5/h per IP+email; verification 60/h per IP; password reset 5/h per email and 20/h per IP.
- **Lockout replaced by throttling (chosen values):** no account-wide lock. Failures are counted per (email, client IP) pair in PostgreSQL (`login_throttles`, works across instances). After 5 consecutive failures within 15 min the pair is delayed: 2^(n−5) s, capped at 15 min. A correct password from another IP is never blocked by failures from a different IP. Applies identically to unknown emails (no enumeration). Throttled responses: 429 RATE_LIMITED. Existing per-IP limiter for login kept (20/15 min per IP+email) plus 100/15 min per IP across emails.
- **Concurrent refresh grace window (chosen):** 10 s. If a used refresh token is presented within 10 s of its rotation and its successor has not been used yet, a fresh successor is issued for the same session and nothing is revoked. Any other reuse (after 10 s, or after the successor was used) still revokes the whole session family.
- **Administrator sessions (chosen):** users holding a privileged platform role (support_agent, finance_admin, risk_reviewer, platform_admin, super_admin) get a 12-hour maximum session instead of 30 days. Sensitive admin actions (campaign approve/reject/suspend/reinstate, featured placement changes, feature flags/settings) require **recent authentication**: password re-entered via `POST /auth/reauthenticate` within the last 10 minutes on that session, else 403 `REAUTHENTICATION_REQUIRED`.
- **Client IP trust (critical, production gate):** `trust proxy` is no longer a hop count. `TRUST_PROXY` env lists the only proxies whose forwarding headers are trusted (IPs/CIDRs or proxy-addr keywords `loopback`, `linklocal`, `uniquelocal`); unset = trust none (socket address is the client IP). The API binds to `API_HOST` (default `127.0.0.1`). **Production and staging refuse to boot** unless `TRUST_PROXY` is set and `CLIENT_IP_TOPOLOGY_VERIFIED=true` is set by operations after verifying that the edge overwrites/appends `X-Forwarded-For` with the real socket address (checklist in docs/DEPLOYMENT.md). Current limitation: locally the Next.js rewrite forwards client `X-Forwarded-For` unchanged and adds none, so local IP values are not trustworthy; production deployment stays blocked until the topology is configured and verified.

## D-020 — Storybook — **ACCEPTED**
Storybook is installed in `packages/ui` during Phase 2; MS §5 requirement preserved.

## D-021 — Local test database — **ACCEPTED WITH CONDITIONS**
Portable PostgreSQL (`embedded-postgres`) for local development and concurrency tests; container-based tests where Docker exists (CI Postgres 17 service). PostgreSQL 17 is the target. **Limitation:** `embedded-postgres` only publishes `-beta`-tagged versions (pinned `17.12.0-beta.19`); its binaries are third-party repackaged PostgreSQL builds. No Docker-based verification has been run on this machine; CI has never run (no remote).

## D-007a — Dark theme — **PROVISIONAL**
The dark palette in `packages/ui/src/tokens.css` is an interim implementation. All relevant components and interactive states must pass automated WCAG 2.2 AA checks in dark mode; a **visual contrast review** is still required before it is final. Status stays PROVISIONAL until that review is recorded.

## D-022 — Simulated (sandbox) campaign funding — **ACCEPTED (simulation only)**
- Funding status is read only through a `FundingGate` interface returning `{ status: 'not_funded' | 'simulated_funded', simulated }`. Production implementation always returns `not_funded` until the real Phase 4 funding is approved and verified.
- Non-production implementation reads the insert-only `sandbox_funding_records` table (`is_simulated` CHECK true). No ledger, payment, quote or order record is created.
- Switches: env `SANDBOX_FUNDING_ENABLED` (config refuses it when `APP_ENV=production`) **and** feature flag `sandbox.funding`. Endpoint: `POST /api/v1/campaigns/:id/sandbox-funding` (404 unless both are on; Idempotency-Key required; brand owner/admin).
- Every simulated amount shows **"Simulated — test only, no money moved"**. Banned wording for simulated funding: "escrow", "held funds", "segregated funds" (copy-lint test).

## D-023 — Simulated platform connection — **ACCEPTED (test stub)**
`PlatformConnectionCheck` interface. Production returns `not_connected` → join fails closed with `SOCIAL_ACCOUNT_NOT_CONNECTED` until Phase 3. Local/test only: `sandbox_platform_connections` rows (platform + `simulated_connected`), no account name, follower or view counts. Switches: env `SANDBOX_PLATFORM_CONNECTIONS_ENABLED` (refused in production) **and** flag `sandbox.platform_connections`. Missing data never counts as verified (account/follower eligibility checks fail closed).

## D-024 — Background jobs — **ACCEPTED**
Database polling in the existing worker (`FOR UPDATE SKIP LOCKED`), no Redis/BullMQ in Phase 2. Jobs implement a `JobHandler` interface (name, `runOnce(db, now)`, idempotent) so a queue implementation can replace the scheduler without changing domain services.

## D-025 — File storage and malware scanning — **ACCEPTED WITH PRODUCTION GATE**
`StorageAdapter` interface; local implementation stores files under `.local/uploads` (git-ignored), never publicly served; downloads only through authorized API routes. `files.scan_status` ∈ `pending | clean | rejected`; only `clean` files are ever served. Local scanner adapter marks files `pending` (no real scanning) unless `UPLOADS_DEV_SCAN_AUTOCLEAN=true` in local/test, which marks them clean explicitly labelled as a dev stub. **Uploads are disabled in production** (`UPLOADS_ENABLED` refused when `APP_ENV=production` until durable storage, access control and scanning are configured and tested).

## D-026 — Admin campaign approval — **ACCEPTED WITH PRODUCTION GATE**
Permission checks, audit logging, recent-authentication requirement and the approval workflow are built. Administrator 2FA is mandatory before approval workflows run in production: env `ADMIN_APPROVALS_ENABLED` is refused when `APP_ENV=production` until 2FA ships. Reviewer must not be a member of the campaign's organization.

## D-027 — Campaign builder — **ACCEPTED**
The eight logical MS §15 steps (basic info, content type, reward model, requirements, budget, scheduling, visibility, review & funding) are each validated server-side; UI may group them on fewer screens. State transitions, immutable rule versions and approval requirements remain.

## D-028 — Fees, taxes, commissions, payouts — **ACCEPTED**
No fee, tax, commission or payout values are invented or seeded. Pricing breakdowns show explicit `unconfigured` states. Any future test-only value must be labelled TEST ONLY and never presented as business terms.

## D-029 — Feature switch naming — **ACCEPTED (chosen convention)**
- **Environment hard gates** (process level, fail closed): `UPPER_SNAKE`, ending in `_ENABLED` — `REAL_MONEY_ENABLED`, `SANDBOX_FUNDING_ENABLED`, `SANDBOX_PLATFORM_CONNECTIONS_ENABLED`, `UPLOADS_ENABLED`, `ADMIN_APPROVALS_ENABLED`. Simulation gates are refused in production by config validation.
- **Runtime feature flags** (DB `feature_flags`, all seeded OFF): lowercase `<domain>.<capability>` with snake_case words — `payments.real_money`, `payouts.real_money`, `auth.google`, `auth.phone_otp`, `auth.two_factor`, `sandbox.funding`, `sandbox.platform_connections`, `referrals.rewards`, `placements.paid`, `agency.fee_tiers`, `uploads.enabled`.
- A capability guarded by both is on only if env gate **and** flag are on. Single source of truth: `packages/config/src/flags.ts`. Supersedes the names in seed.ts (`payments.live`, `payouts.live`, `marketplace.referrals`), DATABASE_SCHEMA §12.5 and PAYMENT_FLOWS §0.

## D-030 — Other Phase 2 values (chosen)
- Invitation abuse caps: 20 invitations/hour per inviter, 100/day per organization. Organization/brand names placed in emails are stripped of control characters and URL-like text.
- Outbox retention: unsent email events whose one-time token has expired are failed and redacted; delivered or failed email events are purged after 30 days (retention value subject to legal review, COMPLIANCE_CHECKLIST).
- Terms acceptance: append-only `legal_acceptances` (document key + version + context). Document versions come from `platform_settings` key `legal.document_versions`; until legal text exists the recorded version is `unpublished-draft`, and production must not launch while any required document is unpublished.
- Dependency audit: pnpm override `effect` → 3.22.5 (patched) for the Prisma CLI's config loader.

## D-031 — Phase 2 implementation choices (chosen, where the spec or planning docs left it open)
- **Date:** 2026-11-27 · **Status:** ACCEPTED (implementer choice under the Phase 2 approval; user may change)
- **Campaign visibility (X17):** public discovery lists only `ACTIVE` campaigns with visibility `PUBLIC` or `APPLICATION_ONLY`. Detail by id/slug resolves publicly for `ACTIVE`, `PAUSED`, `SUBMISSIONS_CLOSED`. `PRIVATE` campaigns are visible only to active creator members and creators holding a pending assigned invitation. Owning-org members (and delegated agencies) see all states; platform reviewers see everything except drafts. Everyone else gets 404.
- **Agency delegation (UF-6, PERMISSIONS §2):** an agency member acts on a client organization only through an `ACTIVE` `agency_clients` relationship. Agency owner: campaign create/update/publish/budget, applications, invitations, submissions review, analytics. Agency manager: the same without budget changes. Never member management, organization settings, billing or funding. Ending the relationship revokes access on the next request.
- **Role grants (X18):** campaign lifecycle actions (publish, schedule, pause, resume, close, cancel, archive) need `campaign:publish` (brand owner/admin, agency owner/manager). Budget fields need `campaign:budget:update` (analysts and moderators cannot). Application review needs `campaign:applications:review` (owner, admin, moderator, agency owner/manager). Private invitations need `campaign:invitations:manage`.
- **Settlement states:** `end` (SUBMISSIONS_CLOSED → SETTLING) and SETTLING → COMPLETED need Phase 3 obligations; `POST /campaigns/:id/end` returns FEATURE_DISABLED in Phase 2.
- **Funding endpoints:** `funding/quote|order` and `topups/quote|order` return FEATURE_DISABLED (Phase 4). `GET /campaigns/:id/pricing-estimate` returns the requested budget plus fee/tax/processing/total as `{status:'unconfigured'}` (D-028).
- **New error codes:** `INVALID_CAMPAIGN_TRANSITION` (409), `CAMPAIGN_INCOMPLETE` (422), `INCOMPATIBLE_REWARD_SETTINGS` (422), `UPLOAD_REJECTED` (422), `REAUTHENTICATION_REQUIRED` (403).
- **New permissions:** org `campaign:applications:review`, `campaign:invitations:manage`, `creators:lists:manage`; platform `admin:campaigns:review`, `admin:featured:manage`, `admin:categories:manage`.
- **Notification types added beyond MS §41:** `campaign_review_decision`, `campaign_invitation`, `agency_client_invitation`. Email copies of notifications never include financial detail.
- **Platforms enabled for joining/campaigns:** YouTube and Instagram only (TikTok, Facebook, X disabled for the India launch, REQ-18.04).
- **Uploads:** PNG, JPEG, WebP, PDF, MP4 by file signature; 10 MB limit; served only when `scan_status = clean`, as attachments with `Cache-Control: private, no-store`.

## D-032 — Phase 2 workstream and security-review choices (chosen)
- **Date:** 2026-11-27 · **Status:** ACCEPTED (implementer choice under the Phase 2 approval; user may change)
- **Campaign owners:** only `brand` organizations own campaigns; agencies act on a client's campaigns through D-031 delegation, never as owners.
- **Applications on paused campaigns:** PENDING applications expire when the campaign stops accepting (PAUSED, SUBMISSIONS_CLOSED, SETTLING and later) or passes `expiresAt` (worker `campaign-expiration`).
- **Support ticket transitions:** OPEN → PENDING_USER | ESCALATED | RESOLVED | CLOSED; PENDING_USER → OPEN | ESCALATED | RESOLVED | CLOSED; ESCALATED → PENDING_USER | RESOLVED | CLOSED; RESOLVED → OPEN | PENDING_USER | ESCALATED | CLOSED; CLOSED is final (the requester opens a new ticket). Internal notes are filtered in the query, never in the client.
- **Referral attribution:** one claim per account, only within 7 days of registration (`REFERRAL_CLAIM_WINDOW_DAYS`), never your own code, re-claiming the same code is idempotent; codes are 8 CSPRNG characters. Rewards stay FEATURE_GATED (`referrals.rewards`).
- **Onboarding:** `onboarding_step` is the furthest valid step; a step counts only while its data is still valid; step 3 (social connections) is skippable until Phase 3; terms are recorded at step 1 only if none are on record.
- **Brand-facing identities (security review F2/F3):** platform staff appear in brand activity feeds as "Platform team" with no id (like support replies); campaign activity snapshots (before/after/metadata) only for direct members with `org:update`; brand-facing creator names are the public profile name or handle, never the private account name.
- **Files (F4):** a campaign may reference only files of its own organization or the acting user's personal files; uploading into an organization's storage needs `campaign:update` or `org:brands:manage`; a delegated agency reads only organization files already used on that client's campaigns.
- **Private-campaign invitations (F1/F6):** visibility through an assigned invitation requires `status = PENDING` and `expires_at > now()`; a new worker job `campaign-invitation-expiry` (every 5 min) marks expired rows; leaving PRIVATE revokes pending invitations, and an invitation join is refused unless the campaign is PRIVATE.
- **Conflict of interest (F10):** platform reviewers and staff who feature campaigns must have no tie to the organization: direct membership in any role, or membership in any agency with an active or invited relationship.
- **Refresh grace (F14, refines D-019):** at most one grace sibling per rotated refresh token; any further replay within the 10 s window is treated as reuse and revokes the session.
- **Input bounds (F7/F9):** money strings are limited to int64 paise and `expectedVersion` to int4, so overflow is a 400 `VALIDATION_FAILED`, never a 500.
- **F5, F12, F13:** left open in this entry; decided by the user on 2026-11-28 and implemented as D-033.

## D-033 — Review findings F5, F12, F13 (user decision 2026-11-28)
- **Date:** 2026-11-28 · **Status:** ACCEPTED (user-directed, implemented in `25b51f8`)
- **F5 — campaign assets after approval:** approved assets must not change silently, and a material change must invalidate the approval. Every add or remove is treated as material (there is no in-place asset edit). Rules by state:
  - DRAFT, REJECTED: free changes.
  - APPROVED, FUNDING_REQUIRED, SCHEDULED: the change is applied and the campaign returns to PENDING_REVIEW in the same transaction (new transition C22 in STATE_MACHINES.md). Review fields (`reviewed_at`, `reviewed_by_id`, `review_note`) are cleared, `submitted_for_review_at` is reset, audit `campaign.approval_invalidated` (from, to, reason, requestId) and outbox `campaign.pending_review` are written. Publishing needs a fresh approval.
  - PENDING_REVIEW and every live or final state (ACTIVE, PAUSED, SUBMISSIONS_CLOSED, SETTLING, COMPLETED, CANCELLED, ARCHIVED, SUSPENDED): refused with 409 `ASSETS_LOCKED` (`details.status`). Live campaigns cannot change files in Phase 2 because creators joined under the approved material; a reviewed change-request flow is future work.
  - The campaign row is locked (`FOR UPDATE`) before the check, so the state checked is the state changed.
- **F12 — slug existence leak:** every campaign slug is `<title-base>-<8 random characters>` from a 32-symbol alphabet (40 bits, unbiased), whether or not the base is in use, so a new slug says nothing about other organizations' titles. Drafts, private and non-resolvable campaigns answer 404 with an error body identical to a missing campaign, by id and by slug. Owners and public ACTIVE lookups are unchanged. Existing slugs are not rewritten (public links stay valid).
- **F13 — concurrent brand edits:** `PATCH /organizations/:id/brands/:brandId` requires `If-Match: <version>` (weak `W/"n"` accepted); missing → 400 `VALIDATION_FAILED`; stale → 409 `VERSION_CONFLICT` with `details.currentVersion`; the UPDATE is guarded on the version so two simultaneous saves from the same version yield exactly one success. Authorization runs before the header check (404 for outsiders, 403 without `org:brands:manage`). The brand editor sends the version it read and, on conflict, reloads and explains.
- **New error codes:** `VERSION_CONFLICT` (409, generic optimistic concurrency for non-campaign resources) and `ASSETS_LOCKED` (409).

## D-034 — Phase 2 closure-audit choices (2026-11-28)
- **Date:** 2026-11-28 · **Status:** ACCEPTED (implementer choice under the closure-audit instruction; user may change). The three permission questions below were OPEN and are **resolved by D-035**; the local-database item is decided by D-035 (preserve)
- **Campaign recommendation notification (criterion 21):** gated, not built. `campaign_recommendation` is the only declared type with no producer; it is listed in `GATED_NOTIFICATION_TYPES` (packages/contracts/src/notifications.ts). Preferences report it `available: false`, PATCH naming it answers 403 `FEATURE_DISABLED` (`details.type`) and stores nothing, `notify()` writes no row and no email for it, and the preferences screen shows "Not available yet". A recommendation engine needs a ranking specification and Phase 3 tracking data. Every other type has a producer (`campaign_ending` comes from close-submissions).
- **Database encoding:** CLIPX stores Indian-language text, so PostgreSQL must be UTF-8. Embedded test clusters and new local clusters are created with `initdb --encoding=UTF8 --no-locale`. The API refuses to start in dev/staging/production on a non-UTF-8 server encoding and only warns in local/test. The existing local cluster in `.local/pg` was created as WIN1252 before this rule; it keeps working for ASCII data but rejects non-Latin-1 text until it is re-created (a user decision, because re-creating deletes local data).
- **E2E and the D-019 rate limits:** the limits are not relaxed for tests. Specs that are not about signing in reuse an API session (`useSession` in apps/web/e2e/helpers.ts) and share users, so a full run stays under 100 logins per 15 minutes and 60 verifications per hour from one IP.
- **Worker tooling:** `pnpm --filter @clipx/worker run-once <job>` runs one named job once (local/test tooling; same code as the long-running worker; never sends email).
- **Phase 1 checkpoint:** history is not rewritten. The original tag `phase-1` stays on `a5284cd` (requirement rows missing in FEATURE_MATRIX.md). The new annotated tag `phase-1-corrected` (commit `2898245`, branch `checkpoint/phase-1-corrected`, parent `a5284cd`) restores the 444 rows with the closure-review statuses; its counts equal the closure record. `main` was not moved.
- **OPEN — permissions where the code and PERMISSIONS_MATRIX.md disagree** (the role-matrix test encodes the code's behaviour; see PERMISSIONS_MATRIX §8):
  1. Brand moderator and brand member can read campaign budget, activity and export, and the organization dashboard and activity (code: `campaign:read` / `org:read`); PERMISSIONS_MATRIX refuses them. Decide whether to keep or restrict.
  2. Risk reviewer suspending a campaign: PERMISSIONS_MATRIX §4.2 allows it; the code refuses it (only `admin:campaigns:review`). Decide.
  3. Admin approve and reinstate accept no reason; PERMISSIONS_MATRIX §1.6 asks for a reason on every admin mutation (reject and suspend already require one). Decide whether to require it.
  Already decided by D-031 (the matrix document is outdated there): brand moderators cannot pause (lifecycle needs `campaign:publish`); brand admins and agency owners/managers can cancel.

## D-035 — Phase 2 final decisions: permissions, reasons, local database, branches (2026-11-28)
- **Date:** 2026-11-28 · **Status:** ACCEPTED (user decisions, "CLIPX — Phase 2 Final Decisions & Closure Prompt"; the implementation choices marked *implementer* may be changed by the user)
- **1. Brand moderator and member reads follow PERMISSIONS_MATRIX §4.1 (least privilege).** In §4.1 the rows `campaign_analytics:read / campaign_budget:read` and `organization_analytics:read` grant owner, admin, analyst and agency owner/manager ("via client" for campaigns) and refuse moderator and member. That is exactly the existing code permission `analytics:read` (brand roles in packages/contracts/src/rbac.ts, delegated agencies in AGENCY_DELEGATED_PERMISSIONS), so no permission was invented. Now requiring `analytics:read` (moderator and member get 403 `PERMISSION_DENIED`, outsiders still 404): GET /campaigns/:id/budget, /pricing-estimate, /budget-history, /analytics, /activity, /export; GET /organizations/:id/dashboard and /organizations/:id/activity.
  - **No indirect leak:** the campaign detail `budget` block, the organization campaign list (`requestedRewardBudgetMinor`) and rule-version snapshots (`snapshot.budget`) carry no budget or funding figures for an organization viewer without `analytics:read` (`budget.restricted: true`, `budgetRestricted: true`), unless the campaign is publicly visible (not PRIVATE, in ACTIVE, PAUSED or SUBMISSIONS_CLOSED), when any guest already sees the same figures (apps/api/src/modules/campaigns/dto.ts `budgetVisibleTo`). A refused export writes no export audit row.
  - **Unchanged on purpose:** reads covered by §4.1 `campaign:read_private` (every role): campaign definition, builder status, rules, rule versions (budget stripped as above), assets, and the campaign creators list. *Implementer:* the creators list shows the same per-member fields as the CSV; §4.1 restricts the export action, and moderators need the member list to review applications, so the list stays readable. The Phase 4 funding quote/order placeholders still check `campaign:read` and then answer `FEATURE_DISABLED` (nothing can move money); their permission is set when funding is built.
  - **Consistency check:** §4.1 has no internal contradiction for these rows. Pause and cancel still follow D-031 (the document is outdated there, PERMISSIONS_MATRIX §8).
  - **UI:** budget and funding cards, the Activity tab, the overview history, the CSV export, the requested-budget row, the brand campaign list and the brand dashboard show a short explanation instead of calling refused endpoints.
- **2. Risk reviewers may suspend campaigns (PERMISSIONS_MATRIX §4.2 "admin.campaign:review / suspend: Risk reviewer ✓ suspend").** New platform permission `admin:campaigns:suspend` (§3 `admin.campaign:suspend`) for risk_reviewer, platform_admin and super_admin. POST /admin/campaigns/:id/suspend requires it; approve, reject and reinstate keep `admin:campaigns:review`, so a risk reviewer cannot reinstate (the document grants suspend only, as for `admin.user:suspend / reactivate`). Suspension keeps every existing safeguard: ADMIN_APPROVALS_ENABLED gate (off in production until administrator 2FA), recent re-authentication, conflict of interest (staff tied to the organization are refused), the C17 state machine (only SUSPENDABLE_STATUSES), a required reason, and an audit row with actor, target, organization, reason, before/after status and version, request id and timestamp.
  - *Implementer (narrow supporting read, flagged for review):* a holder of `admin:campaigns:suspend` without `admin:campaigns:review` may list (GET /admin/campaigns) and open (GET /campaigns/:id, staff view) only campaigns in SUSPENSION_VISIBLE_STATUSES (SUSPENDABLE_STATUSES plus SUSPENDED), so it can find what it may suspend and see the result. Other filters answer 403 with `details.allowedStatuses`; drafts are never visible. Removing this read would leave suspension usable only by campaign id.
- **3. A reason is required on every administrative action (MS §38 "Administrative actions must have recorded reasons and permission checks"; PERMISSIONS_MATRIX §1.6).** MS §38 states the rule for administrative actions in general, so it is applied to every admin state change built in Phase 2: campaign approve, reject, suspend and reinstate; featured placement create and remove (DELETE takes a JSON body `{reason}`); category create and update; support-ticket status change and assignment by staff. Not applied: staff replies and internal notes, whose text is itself the record.
  - **Rule:** `adminReasonSchema` (packages/contracts/src/envelope.ts): required string, trimmed, 1 to 1,000 characters; missing, empty or whitespace-only answers 400 `VALIDATION_FAILED` with `details.fields.reason`. Validation runs before any write, so a refused attempt changes nothing and writes no audit or outbox row; invalid transitions and stale versions also leave no success record.
  - **Storage:** the trimmed reason goes into the existing audit column `metadata.reason` (no new audit schema, no migration). For approve and reject it is also the campaign's `reviewNote`, which the brand sees. The admin screens require the reason in each confirmation dialog.
- **4. The existing local development database is preserved.** It is local only: APP_ENV=local, loopback port 54329, data in git-ignored `.local/pg`, local-only credentials. Its server encoding is WIN1252: ASCII and Latin-1 text work; any other text (e.g. Hindi) is refused with an error on write. It was not dropped, re-created, converted, migrated or re-seeded. Its `permissions` / `role_permissions` catalog rows predate `admin:campaigns:suspend`; runtime authorization reads packages/contracts, not those tables, so nothing breaks (`pnpm db:seed` re-syncs them without deleting data, when the user chooses). The API's UTF-8 boot check (D-034) only warns in local and test and still refuses dev, staging and production. `pnpm db:start` no longer advises deleting the cluster.
  - **Verification without touching it:** a read-only fingerprint (server encoding, 49 tables with exact row counts, applied migrations, user and campaign row digests) was taken before the work and compared after it. Integration tests use their own embedded UTF-8 clusters. The browser suite, which normally writes to the local database, ran against a throwaway UTF-8 cluster in the session scratchpad (port 54331, `DATABASE_URL` override).
  - **Future:** converting or re-creating `.local/pg` is a separate task needing an explicit backup and approval plan (pg_dump, new UTF-8 cluster, restore, verify, switch).
- **5. Git:** `main` stays at `a5284cd`; tags `phase-1` (`a5284cd`) and `phase-1-corrected` (`2898245`) are not moved; Phase 2 stays on `feat/clipx-marketplace`; no merge, push, rebase, history rewrite or Phase 2 tag.

## D-036 — Phase 2 final review before merge (2026-11-28)
- **Date:** 2026-11-28 · **Status:** RECORDED (audit result). The corrections and policy items were approved and implemented in D-037, except P-7 (open).
- **Scope:** independent read-only review of `main...feat/clipx-marketplace` at `cdccbad` (267 files): three reviewers (security and isolation; state machines, audit and tests; API/UI/OpenAPI consistency) plus the implementer's own checks. Items marked confirmed were re-read in the code by the implementer; the full list is in DEVELOPMENT_PROGRESS.md "Phase 2 final review findings".
- **Phase 1 history (verified from Git, not messages):** `phase-1` → `a5284cd` has 0 requirement rows in FEATURE_MATRIX.md; `phase-1-corrected` → `2898245` (one commit on `a5284cd`, FEATURE_MATRIX.md only) restores 444. Phase 2 descends from `a5284cd`, not from `2898245`, and restored the rows itself in `7b3138f`. At `cdccbad` all 444 IDs, their order and their definition columns equal both the pre-damage commit `fbe38cd` and `2898245`; only status and evidence cells differ. Merging Phase 2 into `main` therefore yields the full matrix and loses no Phase 1 correction; `2898245` stays reachable through its tag and branch and need not be merged.
- **Funding placeholders (Phase 4):** POST /campaigns/:id/funding/quote, /funding/order, /topups/quote, /topups/order check `campaign:read` (outsiders 404) and always answer 403 `FEATURE_DISABLED` with `{phase: "Phase 4"}`; they read no body, the web never calls them, OpenAPI marks them planned. No provider SDK, outbound call or money movement exists; simulated funding is refused in production by config, the funding gate and DB CHECKs. **Rule:** the role permissions for funding and top-ups are defined when Phase 4 funding is designed (PERMISSIONS_MATRIX §4.1 `campaign:fund`: brand owner and admin; moderator and analyst denied by MS §11); the placeholders are not changed before then.
- **Accessibility (criterion 29 stays PARTIAL):** no screen reader was used (Windows Narrator is installed, but this environment cannot operate or hear it). A computed WCAG 2.2 check of the token pairs the components use found two failures that axe did not report: dark theme `--on-primary` on `--primary-hover` (`#059669`) 3.77:1 for primary-button text on hover (needs 4.5:1); `--danger` text on `--surface-muted` 4.21:1 dark and 4.41:1 light (used by the danger Badge tone, which no app screen renders today). Every other used text pair, input boundary and focus ring passes (focus ring 8.23–9.67:1 dark). Not fixed: the dark values need design sign-off and the light `--danger` is MS §7 exact. Proposed: dark `--primary-hover` `#065f46` (7.68:1); danger Badge on `bg-surface` (4.83:1 light, 4.59:1 dark); a contrast unit test over the token pairs.
- **Verdict:** NOT READY for merge approval until the proposed corrective batch (DEVELOPMENT_PROGRESS R-1..R-10) is approved, done and re-tested; the merge plan (non-fast-forward merge of `feat/clipx-marketplace` into `main`, tag `phase-2` on the merge commit, rollback by revert) is prepared but not executed.

## D-037 — Phase 2 corrective batch R-1..R-10 and policy decisions P-1..P-7 (2026-11-28)
- **Date:** 2026-11-28 · **Status:** ACCEPTED (user approval of the batch with policy defaults: follow PERMISSIONS_MATRIX and the master specification), except **P-7, OPEN**. Implementer choices are marked *implementer*.
- **R-1:** `GET /creators/me/invitations` lists the caller's own pending, unexpired ASSIGNED invitations to joinable private campaigns; `/creator/invitations` page and creator navigation; `campaign_invitation` notifications link to `/creator/campaigns/:id`; the email links to `/creator/invitations`. Access rules unchanged (others still get 404).
- **R-2 / P-4:** brand-facing feeds name organization members (and members of agency-linked organizations) by account name, everyone else by public creator name, else handle, else "Creator"; rows recorded in an admin capacity are always "Platform team" (also for former staff); system rows name no person. The raw actor stays in `audit_logs`. *Implementer:* the agency link counts in either direction and any status; a former member who is also a creator appears under their public creator name.
- **R-3:** `?ref=` survives sign-up and verification and is claimed once through `POST /referrals/claim` (existing anti-abuse rules); a manual code field on `/creator/referrals`; truthful copy. *Implementer:* a stored code is auto-claimed only if it was saved within one hour of the account's creation (shared-computer guard); otherwise it can be entered by hand.
- **R-4:** C20 also fires when a file is added to or removed from a REJECTED campaign (audit `campaign.returned_to_draft`, outbox `campaign.draft`); the builder shows a disabled "Submit for review" with the reason until the campaign is DRAFT again.
- **R-5:** stored category slugs stay valid after a category is deactivated; newly added inactive or unknown slugs are refused; the preferences screen labels them "No longer offered" and lets the creator remove them.
- **R-6:** requester and staff replies lock the ticket row and use a guarded update; a CLOSED ticket answers the existing 409 and nothing is written; a requester reply keeps ESCALATED.
- **R-7:** every campaign-invitation transition writes an audit row and an outbox row `campaign_invitation.<state>` (STATE_MACHINES §7a); the expiry job locks rows (`SKIP LOCKED`) and is idempotent under retries and concurrent runs.
- **R-8:** the deadline auto-close sends `campaign_ending` to ACTIVE members in the same transaction (same dedupe key as the manual close); `notify()` now lives in `@clipx/database` and is shared by API and worker.
- **R-9:** money strings are checked for the integer format before `BigInt`; malformed values answer 400 `VALIDATION_FAILED`.
- **R-10:** dark `--primary-hover` `#065f46` (7.68:1); the danger Badge sits on `surface` with a danger border; a new `--danger-fill-hover` (light `#b91c1c`, dark `#991b1b`) fixes a third failure the new test found (light destructive hover was 4.30:1); a contrast unit test checks every used token pair and, by source check, that the failing pairs (light MS §7 `#DC2626` on `surface-muted` 4.41:1, dark primary on `surface-muted`, forest on dark primary-light) are not used. No MS §7 light value changed. **The new and changed colour values need design sign-off.** No screen reader was used; the manual pass stays outstanding.
- **P-1 (PERMISSIONS_MATRIX §4.2):** `admin:support:read` (support agent, risk reviewer, super admin) for every `/admin/support` read; `admin:support:tickets` (support agent, super admin) for replies, notes, status and assignment; platform admin has neither; the requester email is masked for every staff role (`a***@domain`, `emailMasked: true`). *Implementer:* §4.2 has only a read row, so ticket changes stay with support agents and super admins.
- **P-2:** a reviewer cannot accept or decline their own application (403 `reviewer_is_applicant`), checked before any write.
- **P-3 (D-023, D-025):** `SANDBOX_PLATFORM_CONNECTIONS_ENABLED` and `UPLOADS_DEV_SCAN_AUTOCLEAN` are refused by config in dev, staging and production and treated as off outside local/test at runtime.
- **P-5 (PERMISSIONS_MATRIX §4.1):** brand member no longer holds `submission:read`; no endpoint, export or UI used it.
- **P-6:** automatic steps caused by a person (C4 after approval, C22 approval invalidation, invitation revocation when a campaign leaves PRIVATE) are audited with actorType `system`, `actorUserId` null and `metadata.initiatedByUserId` + `causedByAction`; `audit()` now keeps an explicit `actorUserId: null` instead of falling back to the signed-in user.
- **P-7 (OPEN):** STATE_MACHINES §0 proposes a DB trigger that re-checks `(from, to)` pairs; MS §16 and §29 do not require one and the Phase 2 design enforces transitions in the application (guarded updates, row locks). No trigger was added. Decision needed: keep application-level enforcement (and mark the §0 sentence as superseded) or add a trigger in a separate additive migration (test fixtures that set states directly would then need a bypass). The code-only edge PENDING_REVIEW → FUNDING_REQUIRED, which no caller used, was removed so the table matches the document.
- **Browser-test budget:** one `pnpm test:e2e` run now uses 59 of the 60 email verifications and about all of the 100 logins per 15 minutes allowed per IP (D-019); the last spec's sign-in was refused in the full run and passed when re-run alone. Limits are not relaxed; splitting the run (two invocations, fresh API process each) or per-test client IPs is a decision for the user.

## D-038 — P-7 resolved (database transition triggers); first CI runs; e2e in two shards (2026-11-28)
- **Date:** 2026-11-28 · **Status:** ACCEPTED (resolved from the authoritative documents under the user's post-backup audit instruction). Supersedes the P-7 paragraph of D-037.
- **P-7 is a binding requirement, not an open choice.** MS §29 "Database constraints" lists "Valid state transitions" next to foreign keys and uniqueness; MS §16 says "Enforce valid transitions on the server" with optimistic concurrency or locking; docs/DATABASE_SCHEMA.md (conventions) says transitions are validated in the domain service **and** by a `BEFORE UPDATE` trigger, citing MS §29; STATE_MACHINES §0 says a DB trigger re-checks allowed `(from, to)` pairs. The three documents agree. D-037 wrongly said MS §29 does not require a database-level check (the implementer had searched the specification for the word "trigger" only); that statement is withdrawn.
- **Before this decision:** no database-level guarantee existed for transitions (only append-only triggers, CHECKs and unique indexes for other rules); enforcement was the application's guarded updates and row locks.
- **Implemented:** additive migration `20261128104940_state_transition_triggers`: one `BEFORE UPDATE OF status` row trigger per table, firing only when the status changes, for the three Phase 2 machines that have documented transition tables: `campaigns` (STATE_MACHINES §1 C1–C22 = `CAMPAIGN_TRANSITIONS`; C18 reinstate only to the row's `status_before_suspension`), `campaign_applications` (§2: PENDING → ACCEPTED, DECLINED, WITHDRAWN, EXPIRED) and `campaign_invitations` (§7a: PENDING → REVOKED, EXPIRED; ACCEPTED and DECLINED for ASSIGNED only). A refused pair raises SQLSTATE 23514 with `invalid status transition on <table>: <from> -> <to>`; the API maps it to 409 (`INVALID_CAMPAIGN_TRANSITION` for campaigns, `CONFLICT` for the other two) and logs it as an error, because the services refuse invalid transitions before writing and the trigger is the backstop. INSERTs, same-status writes and other columns are not checked; there is no switch to disable it; existing rows are not read or changed; `schema.prisma` is unchanged. Rollback: drop the three triggers and functions in a new migration (SQL in the migration header).
- **Tests:** packages/database state-transitions.integration.test.ts (11): every (from, to) pair of the three machines accepted or refused exactly as documented (campaign pairs compared with `CAMPAIGN_TRANSITIONS`), C18 both ways, the service's own suspend, reinstate and invitation-use statements, and four lock races (second writer waits on the row lock, then is refused when its transition is invalid from the new state; a valid one is accepted). apps/api state-transitions.integration.test.ts (4): a full lifecycle through the API still works; refused writes answer 409; an unrelated CHECK violation stays 500. Test fixtures that used to jump states with UPDATE now insert rows in the target state or walk valid transitions (`walkCampaignTo`).
- **Limits (recorded, not hidden):** (1) the trigger trusts `status_before_suspension`: an UPDATE of only that column is not checked, so it could choose the reinstate target; the application sets it only when suspending. (2) Campaign membership, support tickets, organization invitations, agency relationships and user accounts are enforced in the application only: their tables in STATE_MACHINES are "(proposed)" state lists or are not lifecycle/financial machines; Phase 3/4 machines (submission, earnings, withdrawal, payment) get triggers with their tables. (3) The local development database has not received this migration: `pnpm db:migrate` would add the three triggers without touching rows, and needs the user's approval like any change to that database.
- **First GitHub Actions runs (2026-11-28, after the backup push):** all three failed in setup, not in application tests. `feat/clipx-marketplace` (`339a863`): `pnpm typecheck` reported 237 TypeScript errors in `@clipx/api`, all missing `@clipx/database` types: Turborepo ran `@clipx/database#generate` (Prisma rewrites `generated/prisma`) at the same time as `@clipx/api#typecheck`, because `typecheck`, `test`, `build` and `dev` depended only on the same package's `generate`. Fix: `^generate` added to those tasks in turbo.json. `main` and `feat/clipx-foundation` (`a5284cd`): the worker's integration tests could not start embedded PostgreSQL ("Missing symlink native/lib/libecpg.so. The install script for @embedded-postgres/linux-x64 may not have run"): pnpm allowed build scripts only for the Windows binary package. Fix: `@embedded-postgres/linux-x64` added to `onlyBuiltDependencies`. Both fixes are on `feat/clipx-marketplace` only; `main` and `feat/clipx-foundation` stay as they are, so their CI stays red until Phase 2 is merged. The CI steps after the tests (build, Playwright install, e2e) have never run on GitHub; the fixes are unverified on Linux until they are pushed.
- **E2E runs in two shards.** One Playwright invocation cannot run the whole suite: the last spec's sign-in was refused with HTTP 429 in two independent full runs (88 successful logins plus the deliberate failed-login tests reach the D-019 limit of 100 logins per 15 minutes per IP; 59 of 60 email verifications per hour were used). The limits are not relaxed. `pnpm test:e2e` now runs `playwright test --shard=1/2` and `--shard=2/2`; each invocation starts fresh servers, so each has its own in-memory limiter window (the guidance already recorded in SESSION_HANDOFF). `test:e2e:single` runs chosen specs in one invocation.
