# CLIPX — Session Handoff

**Updated:** 2026-11-27, Session 4 (end of Phase 2, awaiting user review)

## 1. Where things stand
- **Project:** CLIPX, creator rewards marketplace owned by LIMAT. India first, INR.
- **Phase:** **Phase 2 implemented and reported; awaiting the user's review.** Phase 3 NOT approved. No real payments, payouts, withdrawals or platform integrations. Decisions D-019..D-032.
- **Git:** branch **`feat/clipx-marketplace`** (37 commits after `main` = tag `phase-1` = `a5284cd`; not merged, not tagged). `feat/clipx-foundation` unchanged. No remote, nothing pushed. Agent worktrees removed.
- **Implemented:** see `docs/ARCHITECTURE.md` §1 and `docs/FEATURE_MATRIX.md` (78 VERIFIED, 42 IMPLEMENTED_UNVERIFIED, 101 IN_PROGRESS, 12 FEATURE_GATED, 2 DEFERRED_WITH_REASON, 4 BLOCKED, 205 NOT_STARTED of 444). Phase 1 follow-ups: the tracking table at the end of FEATURE_MATRIX.md. Phase 2 scope: `docs/PHASE2_SCOPE_PROPOSAL.md`.
- **Note:** the `phase-1` tag's FEATURE_MATRIX.md is missing its rows (my error in `a5284cd`); the current branch has them restored (`7b3138f`).

## 2. Do NOT treat these as complete
- Submissions, tracking, verified views, earnings, rewards, ledger, payments, payouts, withdrawals (Phases 3-4). Screens that mention them show "unavailable" states.
- Simulated funding and simulated platform connections: local/test only, refused in production, never real money or real accounts.
- Uploads: local private storage, dev auto-clean scanner; disabled in production (D-025). No S3, presigned URLs or real malware scanning.
- Admin campaign approvals: built and tested, env-gated off in production until admin 2FA exists (D-026).
- Google sign-in, phone OTP, 2FA, SMS: `FEATURE_DISABLED`. Referral rewards, paid placements, agency fee tiers: FEATURE_GATED.
- Redis/BullMQ (D-015/D-024), docker-compose and CI (never executed). Dark theme provisional (no manual contrast review).
- Legal pages: routes only, no text. No fee, tax, commission or payout values exist (D-028).

## 3. How to run (no Docker on this machine)
```bash
pnpm db:start        # separate terminal; Postgres on :54329, data in .local/pg
pnpm db:migrate && pnpm db:seed
pnpm dev             # web :3000, api :4000, worker
pnpm turbo run lint typecheck test build
pnpm test:e2e        # after build; reuses running servers locally
```
Local `.env` exists (git-ignored, random JWT secret). Emails land in `.local/mail/`.
E2E reads one-time tokens from the outbox, so run it **without** the worker (the worker erases tokens after sending). Per-IP limits are in-memory: restart the API (or let Playwright start fresh servers) if repeated e2e runs hit 429 (G-01, D-019).

## 4. Verification (Session 4, end of Phase 2)
- Source hashes unchanged (re-check every session with `sha256sum docs/source/*`):
  - PDF `c04cd08b4d83f32421b95b6df3fcda413b9dec93b5a2fe2f6e687878e956086a`
  - Spec MD `da4e43bbd5b12c822232d54c6f27013e7f0302e062ce0353b7c26a9e0d3cb821`
  - Execution prompt MD `8eafeaa3729fc4e2ac8e0ab4f847f07dffec0c44db371af8148d2f8ae3ed744e`
- Test results: `docs/DEVELOPMENT_PROGRESS.md` (393 passing: 348 unit/integration + 45 e2e; 43/43 turbo tasks uncached; `pnpm audit` 2 moderate, dev-only Storybook tooling). Acceptance criteria: 22 MET, 11 PARTIAL (table in DEVELOPMENT_PROGRESS).
- Secret checks before each commit: no `.env`, `dist/`, `.next/`, `.local/` staged; no key patterns.

## 5. Environment
- Windows 11, Git Bash + PowerShell, not admin. Node 22.18.0, pnpm 10.34.9 (corepack, user dir), Python 3.13, git 2.38.1. Playwright chromium installed.
- No Docker/WSL (virtualization disabled in firmware), no Redis. PostgreSQL 17 via `embedded-postgres` (D-015).
- **Disk 1.5 GB free** (measured 2026-11-27, end of Session 4). Builds and e2e fit; new installs may not. pnpm metadata cache at `%LOCALAPPDATA%\pnpm-cache` (~0.5 GB) could be cleared only with user approval.
- Gotcha: Git Bash here-docs containing non-ASCII characters (₹, §, —) fail to parse; write such files with the Write tool or a script file.

## 6. Risks
- Social API approvals and Razorpay marketplace permissions may block Phases 3–4.
- Tax/legal/fund-custody unresolved (D-013, COMPLIANCE_CHECKLIST). Real money disabled by config.
- Single-instance assumptions (in-memory rate limits) must be removed before scaling.
- Production stays blocked until: client-IP topology verified (D-019), admin 2FA (D-026), durable storage + scanning (D-025), CSP without 'unsafe-inline', legal texts published.

## 7. Next steps
**Stop and wait.** The Phase 2 report has been delivered; the user decides next (Phase 2 gap work, or approval of Phase 3). Do not start Phase 3 without explicit approval.

## 8. Startup checklist for the next session
Read: MASTER_SPECIFICATION → MASTER_EXECUTION_PROMPT → DEVELOPMENT_PROGRESS → SESSION_HANDOFF → FEATURE_MATRIX → DECISIONS → ARCHITECTURE. Then:
- `git status`, `git branch --show-current`, `git log -10 --oneline`
- `sha256sum docs/source/*` compared with §4
- `pnpm db:start` (background) and `pnpm turbo run test` to confirm a green baseline
Check the repo against this handoff before acting.
