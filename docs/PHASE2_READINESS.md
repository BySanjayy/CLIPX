# CLIPX — Phase 1 Closure Review and Phase 2 Readiness Gate

**Date:** 2026-11-27 · **Branch:** `feat/clipx-foundation` · **Status:** review complete, **awaiting user decisions**. Phase 2 is NOT approved and NOT started. Nothing was merged.

Evidence classes used below: **[RUN]** = command executed in this review with the result shown; **[CODE]** = traced in source, not executed; **[REPORT]** = taken from the earlier Phase 1 report and not re-checked.

---

## 1. Recovered state [RUN]

| Check | Result |
|---|---|
| Working tree at start | clean |
| Branch | `feat/clipx-foundation`, 10 commits ahead of `main`; `main` unchanged at `d5ef529` (merge base). Fast-forward possible. |
| Remote | none |
| Source spec hashes (PDF, spec MD, prompt MD and their `docs/` copies) | unchanged (`c04cd08b…`, `da4e43bb…`, `8eafeaa3…`) |
| Free disk | 6.0 GB |

## 2. Verification of the Phase 1 report

### 2.1 Re-run before any change [RUN]
| Claim in Phase 1 report | Re-run result |
|---|---|
| 43/43 turbo tasks | `pnpm turbo run lint typecheck test build --force`: **43/43, 0 cached** — confirmed |
| 77 unit/integration tests | 22 utilities + 8 auth + 19 api + 5 config + 9 contracts + 6 worker + 8 database = **77** — confirmed |
| 19 e2e tests | `pnpm test:e2e` against fresh builds: **19 passed** — confirmed |
| Formatting | `pnpm format:check`: pass — confirmed |
| `pnpm audit` | **was never run**. Run now: **1 high** — `effect <=3.22.0` ReDoS (GHSA-7589-6fvf-x4pw) via `prisma > @prisma/config > effect` (Prisma CLI/config tooling only, not in the API runtime bundle). |

### 2.2 After the closure fixes in §4 [RUN]
| Suite | Result |
|---|---|
| `pnpm turbo run lint typecheck test build --force` | **43/43, 0 cached** |
| Unit + integration | **109 passed**: utilities 22, contracts 10, config 8, auth 8, ui 1, web 11, database 8, worker 8, api 33 |
| E2E (Playwright-managed fresh servers, axe now WCAG 2.2 AA rule set) | **22 passed**, twice in a row |
| Total | **131 passing, 0 failing** (final runs) |
| Flakes seen during the review | (1) one full parallel run: worker suite 8/8 passed but exited 1 — cause not captured; most likely Windows `EBUSY` deleting the temp Postgres dir in teardown → cleanup made best-effort with retries; next full run green. (2) one e2e selector matched the org name twice once the workspace switcher loaded → test scoped to `#main`. |

Not run (cannot be run here): `docker compose` (no Docker), GitHub Actions (no remote), real SMTP delivery, Redis, any external provider, load tests, manual screen-reader pass.

### 2.3 Mismatches found between report, matrix, code and spec
| # | Mismatch | Evidence | Resolution |
|---|---|---|---|
| M-1 | REQ-30.04 "correct HTTP codes" marked VERIFIED, but `DELETE /auth/sessions/not-a-uuid` and `GET /organizations?cursor=garbage` returned **500** | [RUN] probe | Fixed + tested (404 / 400) |
| M-2 | REQ-31.09 VERIFIED, but rate limiting had no test | test file | Test added (429 envelope, per-email budget) |
| M-3 | REQ-07.02 "components never use raw hex" VERIFIED, but `button.tsx` (`hover:bg-[#0b211b]`) and `logo.tsx` (`#fff`) used hex | grep | Fixed; guard test added |
| M-4 | REQ-05.04 VERIFIED includes "row locks for finance" — not built | matrix text | Downgraded to IN_PROGRESS |
| M-5 | REQ-09.A02 VERIFIED, but `/register/brand` was never rendered by a test | e2e list | Added to the 9-viewport test |
| M-6 | REQ-31.01 VERIFIED, but `logout-all` was untested; REQ-34.02 VERIFIED, but successful role change/removal untested; REQ-11.10 suspension untested; password change untested | test file | Tests added |
| M-7 | MS §7 targets **WCAG 2.2 AA**; Phase 1 e2e used 2.1 rules | MS §7 L492 | 2.2 AA rules added; they found a real defect (M-8) |
| M-8 | App-shell logo link: accessible name "Workspace home" ≠ visible text "CLIPX" (WCAG 2.5.3) | [RUN] axe | Fixed |
| M-9 | `docs/OPENAPI.yaml` disagreed with the code on ≥8 Phase 1 operations (reset body/status, workspace switch field, If-Match vs `expectedVersion`, Idempotency-Key required, invitation decline auth/status, `SESSION_REVOKED`) | review [CODE] | Aligned to code in this review; YAML parses and all 467 `$ref`s resolve [RUN]. 12 designed-but-unbuilt Phase 1 operations (3 org-brand, 9 admin) marked `x-clipx-implemented: false` |
| M-10 | `SITEMAP.md` marks `/brand/organizations` BUILT incl. REQ-34.03, but org-brand endpoints do not exist | matrix | REQ-34.03 stays NOT_STARTED; carried into Phase 2 |
| M-11 | Phase 1 report said the creator-settings route covers "password"; there was **no password-change UI** | code | Built (`/creator/settings/security`) + e2e |

## 3. Independent review

A separate reviewer (not given my conclusions) read the Phase 1 code and returned 18 findings. Each was re-checked; the in-scope defects were fixed with tests (§4), the rest are classified in §5.

## 4. Defects fixed during this review (Phase 1 scope, each with a test) [RUN]

| # | Defect | Severity | Fix | Test |
|---|---|---|---|---|
| F-1 | **Logout after the 15-min access cookie expired did nothing**: session + 30-day refresh cookie stayed valid; next person on a shared computer was silently signed back in | High | logout / logout-all identify the session from the refresh cookie when the access token is gone; cookies always cleared | api: 2 tests |
| F-2 | **Open redirect after login**: `/login?next=/%09/evil.example` passed the prefix check and resolved to `https://evil.example/` | Medium | `safeNext()` resolves with the URL parser, rejects control chars/backslashes, requires same origin | web: 11 unit tests |
| F-3 | Long `X-Forwarded-For` → **500 on login** (IP stored in VarChar(64)) | Medium | IP capped to 64 chars in sessions, audit log, reset tokens | api test |
| F-4 | Concurrent demotion of two owners could leave an org with **zero owners** | Medium | owner count taken under `SELECT … FOR UPDATE` on the org row | api concurrent test |
| F-5 | One-time tokens written to logs via Referer header and invitation URL path | Medium | pino redacts `referer`, `?token=`, `/invitations/<token>`; `Referrer-Policy: no-referrer` on token pages | api log-capture test |
| F-6 | Rate-limit key not trimmed: `" a@x.in"` got a fresh reset-email budget | Medium | key uses trim+lowercase like the Zod schema | api test |
| F-7 | Config fail-open: `NODE_ENV=production` with default `APP_ENV=local` skipped all hardening; staging unhardened; `CORS_ORIGINS=` became an empty allowlist | Medium | production build must name its env; staging hardened like production; empty values = unset | config: 3 tests |
| F-8 | Using one reset link left the user's **other reset links valid** for up to 1 h | Low | reset and password change consume all outstanding reset tokens | api test |
| F-9 | Failed-login counter was read-modify-write (parallel guesses under-counted) | Low | atomic increment | covered by lockout test |
| F-10 | Concurrent duplicate registration → 500 (breaks always-202) | Low | email P2002 treated as "exists" → 202 | [CODE] (race not forced in test) |
| F-11 | Out-of-range `If-Match` → 500 | Low | bounded to int4 | api test |
| F-12 | Outbox kept plaintext one-time tokens after the email was sent | Medium | token erased on send and on terminal failure; retries keep it | worker tests |
| F-13 | Worker could overwrite a row another worker had reclaimed; a crash-looping row retried forever | Low | completion requires holding the lease; attempts counted at claim; exhausted reclaimed rows fail + redact | worker: 2 tests |
| F-14 | Client could send a CSRF header that lost a cookie-minting race | Low | client re-reads the cookie after `/auth/csrf` | [CODE] |
| F-15 | 500s for malformed ids (M-1), raw hex (M-3), WCAG 2.5.3 (M-8), invite page lost the token on login | — | see §2.3; invite page now links to `/login?next=/invite/…` | api + e2e |
| F-16 | Organization `websiteUrl` accepted `javascript:`/`data:` URLs (stored XSS once rendered as a link) | Medium | http(s) only in the shared contract | contracts test |
| F-17 | Invitation replays did not set `Idempotent-Replayed` | Low | header set | [CODE] |

New browser coverage: password reset (request → single-use link → new password), password change (wrong/right current password → re-login), invitation (signed-out invitee → login → back to link → joined).

## 5. Gap list (prioritised)

Classes: **A** must fix before Phase 2 · **B** may be completed during Phase 2 · **C** must be resolved before production · **D** blocked by a user decision or external dependency.

| ID | Gap | Req IDs | Class | Proposed action |
|---|---|---|---|---|
| G-01 | **Client IP derivation is wrong behind the Next proxy** [RUN]: with no XFF all users share the proxy IP (`::1`), so per-IP limits become platform-wide (e.g. 10 email verifications/hour for everyone); any client can spoof `X-Forwarded-For` (via Next or directly on :4000) to get fresh rate-limit buckets and forge audit/session IPs | REQ-31.09, REQ-45.* | **A + C + D** | Before Phase 2: decide D-019 limit keys/values so multi-user Phase 2 testing is not throttled. Before production: route `/api/v1` from the load balancer straight to the API (or have the edge overwrite XFF), bind the API to a private interface, `trust proxy` = explicit proxy addresses (env `TRUST_PROXY`) instead of a hop count. Needs the deployment topology decision. |
| G-02 | In-memory rate limiting: per-process counters, so N instances = N× the limit and counters reset on deploy | REQ-05.05, 31.09 | **C** | `rate-limit-redis` store when `REDIS_URL` is set; config refuses staging/production without Redis. Verifiable only where Redis runs (CI). |
| G-03 | CSP allows `'unsafe-inline'` scripts | REQ-45.* (MS §45 "Content Security Policy") | **C** | Options: (1) nonce CSP via Next 16 `proxy.ts` for app and auth routes only (they are dynamic already), keeping static marketing pages; (2) nonce everywhere (loses static generation/CDN caching); (3) hashes — impractical for Next's per-page inline bootstrap. **Recommend (1)**, rolled out first as `Content-Security-Policy-Report-Only`. |
| G-04 | Outbox retention | MS §45 "Retention schedules" | **B/C** | Done now: tokens erased after send. Still open: pending email rows hold a token until sent (bounded by token TTL); done rows keep recipient email indefinitely. Propose: expire unsent email rows after the token TTL (fail + redact), purge done email rows after N days (N = retention decision). |
| G-05 | Terms acceptance validated but not stored; no terms version | MS §12 step 1, MS §15 step 8 | **B** (build with onboarding + campaign acceptances) and **C** (hard gate) | Proposed schema: append-only `legal_acceptances(id, user_id, document_key, document_version, context, organization_id?, campaign_id?, accepted_at, ip, user_agent)`; current versions in `platform_settings` (`legal.<doc>.version`). Until legal text exists the version is recorded as `unpublished-draft`, and production launch must be blocked while any required document is unpublished. Needs schema approval. |
| G-06 | Refresh-token reuse has no grace window: two tabs refreshing at once (or a lost response) revoke the whole session | REQ-11.08 | **B** (early) | Propose: if the rotated token's successor is unused and the reuse is within N seconds, return the successor instead of revoking; serialise refresh across tabs (Web Locks). N = decision. |
| G-07 | Lockout (10 failures / 15 min) lets anyone keep a known account locked indefinitely | REQ-31.09 | **B** | Part of D-019: throttle per (account, IP) with backoff; hard lock only at a higher threshold with an owner notification. |
| G-08 | Invitation abuse: no invite rate limit; inviter-controlled org name appears in email (phishing relay risk) | REQ-34.02, MS §45 | **B** | Per-user and per-org invite caps (values = decision); strip URLs/newlines from names placed in emails. |
| G-09 | Forgot-password / verification requests have no per-IP-only ceiling (many emails from one IP) | REQ-31.09 | **B** | Add IP-only caps (values in D-019). |
| G-10 | Suspended user's live access cookie makes every route return 403, incl. login and logout, on a shared browser (≤15 min) | REQ-11.10 | **B** | Treat as anonymous on public auth routes and clear cookies. |
| G-11 | Possible timing oracle in forgot-password (known vs unknown email) | MS §31 | **B** | Respond first, enqueue the work. [CODE, not measured] |
| G-12 | Unique-constraint races (slug, pending-invite index) still become 500 | REQ-30.04 | **B** | Map P2002 to 409 / retry slug. |
| G-13 | `pnpm audit` high: `effect` via Prisma CLI | MS §45 dependency scanning | **B** | pnpm `overrides` for `effect >=3.22.1` if Prisma 7.10 accepts it, or upgrade Prisma when a fixed release exists. Dependency change — needs approval. |
| G-14 | OpenAPI is hand-written and drifts | REQ-05.03, 30.* | **B** | Contract test or generation from the Zod schemas in Phase 2. |
| G-15 | Storybook not installed | REQ-08.22 | **B/D** | See D-020. |
| G-16 | Component gaps: toasts, data table, breadcrumbs, pagination, select/multi-select, modal/dialog, collapsed 72 px sidebar, mobile bottom tab bar | REQ-08.02–08.20, 07.07, 07.11 | **B** | Build as Phase 2 screens need them. |
| G-17 | Org-brand endpoints; admin user/settings/flag endpoints | REQ-34.03, 38.01, 38.09 | **B** | 34.03 in Phase 2 workstream (e); admin endpoints needed for Phase 2 campaign approval. |
| G-18 | Seed has no per-role test accounts | REQ-54.02 | **B** | Dev-only seed with generated passwords printed once, never in production. |
| G-19 | 2FA, and stronger auth for privileged admins | REQ-11.09 | **C + D** | Required before admins approve campaigns in a real environment (Phase 2 X10). TOTP method = decision. |
| G-20 | Google sign-in, phone OTP | REQ-11.05/06, 31.03/05 | **D** | OAuth credentials; approved SMS provider. |
| G-21 | Legal page text | REQ-09.P20 | **C + D** | Qualified legal professionals. |
| G-22 | docker-compose and CI never executed | REQ-05.07, 05.08 | **C + D** | Needs a git remote (CI) and/or Docker (BIOS virtualization + admin). |
| G-23 | Redis/BullMQ absent | REQ-05.05, 40.01 | **D** | Phase 2 jobs (scheduling, expiry, notifications) need a runtime decision: DB-polled worker (like the outbox relay) vs Redis. |
| G-24 | Planning docs unreviewed; DS-only reference analysis | REQ-03.03–17, 02.* | **D** | Your review; recording not available (D-008). |
| G-25 | Placeholder logo, dark theme values, Discover/marketing real content | D-017, REQ-10.02 | **D** | Brand assets, approved copy, real customer content. |

**Class A summary (must settle before Phase 2 starts):** D-019 decisions incl. rate-limit keys/values (G-01 local impact), D-020, D-021, dark theme, and the Phase 2 "before" decisions listed in `PHASE2_SCOPE_PROPOSAL.md` §5 (funding sandbox, connection stub, job runtime, storage, admin auth, builder steps, fee seed, flag naming, branch base). No code item is class A after the fixes in §4.

## 6. Decisions (all **PROPOSED** — none is approved)

### D-019 — Auth and API parameters
**Spec:** MS §11 requires Argon2id (or appropriate), "short-lived access tokens and securely rotated refresh sessions", HttpOnly/Secure/SameSite cookies, CSRF protection for cookie mutations, session revocation; MS §31 requires "generic authentication errors to reduce account enumeration", rate limits on login/reset/OTP, refresh rotation with family revocation; MS §39 idempotency; MS §30 error envelope. **No values are specified.**

| Item | Current default | Assessment | Recommendation |
|---|---|---|---|
| Access JWT HS256, 15 min, cookie `clipx_at` (Lax) + Bearer for non-browser clients | implemented | Meets "short-lived". HS256 single secret: rotation needs a key id later. Bearer acceptance widens surface without a current client. | **Keep 15 min.** Approve Bearer only if a non-browser client is planned; else disable. Add `kid` for secret rotation before production. |
| Refresh 30 days, rotate every use, reuse ⇒ revoke family, cookie `clipx_rt` Strict path `/api/v1/auth` | implemented | Correct security model; UX risk (G-06). 30 days is long for admins. | **Keep**, add the G-06 grace window; shorter session (e.g. 12 h) for privileged roles — value to decide. |
| CSRF double-submit (`clipx_csrf` + `X-CSRF-Token`) | implemented, tested | Sound with SameSite cookies. | **Approve.** |
| Password 10–128 chars; Argon2id m=19 MiB t=2 p=1 | implemented | OWASP baseline; no breached-password check. | **Approve**; breached-password check = optional later decision. |
| Lockout 10 / 15 min | implemented | Account-lockout DoS (G-07). | **Change** to throttling (decision). |
| Rate limits (per IP): login 20/15 min/IP+email; register 20/h/IP; reset 5/h/IP+email; verification 10/h/IP | implemented | Too tight for shared IPs (Indian mobile CGNAT, offices) and collapsed to global by G-01; no IP-only caps on reset. | **Change before Phase 2.** Proposal: keys on parsed email where present plus an IP-only ceiling; register 100/h/IP and 5/h/IP+email; verification confirm 60/h/IP (token is 256-bit); reset request 5/h/email + 20/h/IP. Values need your approval. |
| Register always 202; login allowed before email verification; org create, invitations and accepting invitations need a verified email | implemented | Enumeration-safe; unverified users can browse. | **Approve.** |
| Token lifetimes: verify 24 h, reset 1 h single-use, invite 7 days; idempotency records 24 h per user+route | implemented | Common values. | **Approve** (invite lifetime may change with Phase 2 campaign invitations). |
| Non-member gets 404 for another tenant's resources | implemented, tested | Prevents existence leaks. | **Approve.** |
| 10 generic error codes added to the 29 MS §39 codes (`VALIDATION_FAILED, NOT_FOUND, CONFLICT, RATE_LIMITED, CSRF_INVALID, INTERNAL_ERROR, SERVICE_UNAVAILABLE, FEATURE_DISABLED, EMAIL_NOT_VERIFIED, INVALID_TOKEN`) | implemented | Needed for MS §30 status codes. (Matrix REQ-39.04 said "31 codes"; the spec lists 29.) | **Approve.** |
| Outbox email payloads carry the raw one-time token until sent | implemented; now erased after send | Residual exposure while pending (G-04). | **Approve** with G-04 retention. |

### D-020 — Storybook
**Spec:** MS §5 lists "Storybook for reusable design components" (REQ-08.22). **Proposal:** it was deferred in Phase 1 (disk). **Implications:** Phase 2 adds many components (campaign card, filters, builder steps); without Storybook, states are only checked inside pages. **Risks:** disk (~0.3–0.5 GB; 6.0 GB free now); dropping it would be a spec deviation. **Recommendation:** install Storybook in `packages/ui` at the start of Phase 2 (class B), with Playwright screenshots of stories as the MS §47 visual-regression base. **Needs approval** (package install).

### D-021 — Testcontainers substitute
**Spec:** MS §47: "Use: … Testcontainers …" and "Use a real isolated PostgreSQL instance for transaction and concurrency tests." **Proposal:** locally, `embedded-postgres` starts a throwaway real PostgreSQL 17 per test file; CI uses a Postgres 17 service container (`TEST_DATABASE_URL`). **Implications:** meets the "real isolated PostgreSQL" requirement (the new concurrency test F-4 runs on it). **Risks:** `embedded-postgres` publishes only `-beta`-tagged versions (maturity); no Redis/MinIO equivalent; local PG minor version may differ from production. **Recommendation:** **approve** as the local substitute; use Testcontainers or service containers wherever Docker exists; pin the production PostgreSQL major to 17.

### Dark theme
**Spec:** MS §7 gives light values only and targets WCAG 2.2 AA; the DS describes a dark creator app with a theme switch; D-007 (accepted) = dark creator app, light brand/admin, preference saved per account. **Proposal:** the dark set in `packages/ui/src/tokens.css`, including additions not in any source: dark success `#4ade80` (distinct from per-post `#22C55E`), info `#60a5fa`, danger fill `#b91c1c`, primary ink/focus `#34d399`. **Verified:** axe WCAG 2.2 AA automated rules pass on the dark creator settings page [RUN]. **Not verified:** most components in dark, payout swatches on dark, chart colours, a manual contrast review. **Risks:** automated checks cover only part of WCAG; a later brand identity may change hues. **Recommendation:** approve as an **interim** palette for Phase 2 creator screens, with a design review before release; it stays PROPOSED until the brand identity is final.

## 7. Phase 2 boundaries

Full proposal with requirement IDs, endpoints, tables and **33 numbered acceptance criteria**: `docs/PHASE2_SCOPE_PROPOSAL.md`. Summary:

- **In scope:** (a) Discover + campaign detail (public and creator); (b) campaign builder, editing, state machine, immutable rule versions, admin approval; (c) join, applications, private-campaign invitations, bookmarks; (d) creator onboarding, profile, non-financial dashboard; (e) brand dashboard, organization brands (REQ-34.03 carry-over), agency clients/team (non-monetary); (f) referral links/attribution, leaderboard opt-in, admin-curated featured placement, support tickets; (g) in-app + email notifications for these flows via the existing outbox.
- **Sandbox funding:** a funding-gate port; production always "not funded" until Phase 4; non-production `SandboxFundingGate` with an insert-only, always-`is_simulated` record; env + flag gated, refused by config in production; every simulated amount badged "Simulated — test only, no money moved"; banned wording (escrow, held funds, segregated, deposited, secured funds) enforced by a copy-lint test; **no ledger, payment, quote or order rows**.
- **Mock platform connection:** a dev/test-only `SIMULATED_CONNECTED` status storing no handle, follower or view data; production returns UNAVAILABLE and join fails closed with `SOCIAL_ACCOUNT_NOT_CONNECTED`; missing account data never passes an eligibility check.
- **Out of scope:** real payments, withdrawals, custody, payouts, refunds, ledger, reward calculation, content submission, social APIs, tracking, paid placements, referral rewards, agency fee tiers, subscriptions.
- **Consequence:** with real funding off, production can hold no ACTIVE campaign during Phase 2; Phase 2 is demonstrable in local/test/staging only.
- **Size estimate:** ~27 new tables, ~105–110 endpoints (71 named in MS), ~40 screens, 4 jobs, 4 state machines.

## 8. Branch strategy (proposed; requires your authorization per EP §6)

1. Keep `feat/clipx-foundation` exactly as is (never rebased or deleted).
2. **Recommended:** after you approve Phase 1 closure, fast-forward `main` to `feat/clipx-foundation` (`git merge --ff-only`; no merge commit, no history rewrite; `main` = reviewed code per EP §6) and tag it `phase-1`. Then create `feat/clipx-marketplace` from `main`.
3. Alternative (if you prefer `main` untouched until a remote/PR review exists): create `feat/clipx-marketplace` from the tip of `feat/clipx-foundation`; merge both later in order.
4. No push (no remote). When a remote is added, CI must run green on the foundation branch before the merge is considered final (G-22).

## 9. Remaining risks and blockers
- No Docker/Redis/MinIO locally (G-22, G-23, X9): Phase 2 jobs and uploads need runtime decisions.
- Disk 6.0 GB free: Storybook and Phase 2 dependencies fit, but there is little headroom.
- Legal/tax/custody questions open (COMPLIANCE_CHECKLIST); "escrow" wording conflict in the DS.
- Production deployment topology undecided (G-01, G-02, G-03).
- Social API approvals and Razorpay marketplace permissions (Phases 3–4).
