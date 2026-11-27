# CLIPX — Session Handoff

**Updated:** 2026-11-28, Session 5 (Phase 2 closure audit complete, awaiting user decision)

## 1. Where things stand
- **Project:** CLIPX, creator rewards marketplace owned by LIMAT. India first, INR.
- **Phase:** **Phase 2 closure-audited (31/33 criteria MET; 5 and 29 PARTIAL); awaiting the user's decision.** Phase 3 NOT approved. No real payments, payouts, withdrawals or platform integrations. Decisions D-019..D-034 (D-034 lists three OPEN permission questions).
- **Git:** branch **`feat/clipx-marketplace`** (44 commits after `main` = tag `phase-1` = `a5284cd`; not merged, not tagged). Corrected Phase 1 snapshot: branch `checkpoint/phase-1-corrected` = annotated tag `phase-1-corrected` (`2898245`); `phase-1` itself was not moved. `feat/clipx-foundation` unchanged. No remote, nothing pushed.
- **Implemented:** see `docs/ARCHITECTURE.md` §1 and `docs/FEATURE_MATRIX.md` (78 VERIFIED, 42 IMPLEMENTED_UNVERIFIED, 101 IN_PROGRESS, 12 FEATURE_GATED, 2 DEFERRED_WITH_REASON, 4 BLOCKED, 205 NOT_STARTED of 444). Phase 1 follow-ups: the tracking table at the end of FEATURE_MATRIX.md. Phase 2 scope: `docs/PHASE2_SCOPE_PROPOSAL.md`.
- **Note:** the `phase-1` tag's FEATURE_MATRIX.md has no requirement rows (closure-script regex bug); use `phase-1-corrected` for the Phase 1 snapshot.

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
E2E reads one-time tokens from the outbox, so run it **without** the worker (the worker erases tokens after sending). Specs that are not about signing in must reuse sessions (`useSession`): a full run already uses about 45 of the 60 verifications allowed per IP per hour. One job can be run on demand with `pnpm --filter @clipx/worker run-once <job>`. Per-IP limits are in-memory: restart the API (or let Playwright start fresh servers) if repeated e2e runs hit 429 (G-01, D-019).

## 4. Verification (Session 4, end of Phase 2)
- Source hashes unchanged (re-check every session with `sha256sum docs/source/*`):
  - PDF `c04cd08b4d83f32421b95b6df3fcda413b9dec93b5a2fe2f6e687878e956086a`
  - Spec MD `da4e43bbd5b12c822232d54c6f27013e7f0302e062ce0353b7c26a9e0d3cb821`
  - Execution prompt MD `8eafeaa3729fc4e2ac8e0ab4f847f07dffec0c44db371af8148d2f8ae3ed744e`
- Test results: `docs/DEVELOPMENT_PROGRESS.md` (515 passing: 454 unit/integration + 61 e2e; 43/43 turbo tasks uncached; OpenAPI parses with drift test passing; `pnpm audit` 2 moderate, dev-only Storybook tooling).
- Secret checks before each commit: no `.env`, `dist/`, `.next/`, `.local/` staged; no key patterns.

## 5. Environment
- Windows 11, Git Bash + PowerShell, not admin. Node 22.18.0, pnpm 10.34.9 (corepack, user dir), Python 3.13, git 2.38.1. Playwright chromium installed.
- No Docker/WSL (virtualization disabled in firmware), no Redis. PostgreSQL 17 via `embedded-postgres` (D-015).
- **Disk 5.8 GB free** (measured 2026-11-28). pnpm metadata cache at `%LOCALAPPDATA%\pnpm-cache` could be cleared only with user approval.
- Local dev PostgreSQL `.local/pg` is **WIN1252** (created before D-034): non-Latin-1 text fails there until it is re-created (user decision; deletes local data). Test databases are UTF-8.
- Gotcha: Git Bash here-docs containing non-ASCII characters (₹, §, —) fail to parse; write such files with the Write tool or a script file.

## 6. Risks
- Social API approvals and Razorpay marketplace permissions may block Phases 3–4.
- Tax/legal/fund-custody unresolved (D-013, COMPLIANCE_CHECKLIST). Real money disabled by config.
- Single-instance assumptions (in-memory rate limits) must be removed before scaling.
- Production stays blocked until: client-IP topology verified (D-019), admin 2FA (D-026), durable storage + scanning (D-025), CSP without 'unsafe-inline', legal texts published.

## 7. Next steps
**Stop and wait.** The Phase 2 closure-audit report has been delivered. The user decides: the three D-034 permission questions, the local DB re-creation, whether `main` moves to `phase-1-corrected`, and Phase 3 approval. Do not start Phase 3 without explicit approval.

## 8. Startup checklist for the next session
Read: MASTER_SPECIFICATION → MASTER_EXECUTION_PROMPT → DEVELOPMENT_PROGRESS → SESSION_HANDOFF → FEATURE_MATRIX → DECISIONS → ARCHITECTURE. Then:
- `git status`, `git branch --show-current`, `git log -10 --oneline`
- `sha256sum docs/source/*` compared with §4
- `pnpm db:start` (background) and `pnpm turbo run test` to confirm a green baseline
Check the repo against this handoff before acting.
