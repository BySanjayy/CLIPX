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
- **Date:** 2026-11-27 - **Status:** PROPOSED (implemented as defaults; user approval requested in the Phase 1 report)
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
- **Date:** 2026-11-27 - **Status:** PROPOSED (needs user decision)
- **Context:** MS 5 lists Storybook (REQ-08.22). Disk had ~4.7 GB free after Phase 1 installs; Storybook adds several hundred MB.
- **Decision:** Not installed in Phase 1. Components are verified through Playwright + axe on real pages. Install at the start of Phase 2 once disk space allows, or drop if the user prefers a design-system page.

## D-021 - Testcontainers substitute
- **Date:** 2026-11-27 - **Status:** PROPOSED (needs user sign-off)
- **Context:** MS 47 names Testcontainers; it needs Docker, which this machine cannot run.
- **Decision:** Integration tests start a throwaway real PostgreSQL 17 via `embedded-postgres` (`@clipx/database/testing`), or use `TEST_DATABASE_URL` (CI Postgres service). Same real-database guarantee, no Docker.

## Closure review note (2026-11-27)
- D-019, D-020, D-021 and the dark-theme values remain **PROPOSED**. Analysis, risks and recommendations: `docs/PHASE2_READINESS.md` section 6. D-019 recommendation changes the rate-limit keys/values and the lockout model before Phase 2 (G-01, G-07); those values need user approval.
- Branch strategy for Phase 2 is a proposal in `docs/PHASE2_READINESS.md` section 8; no merge has been made.

