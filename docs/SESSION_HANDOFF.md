# CLIPX — Session Handoff

**Updated:** 2026-11-27, end of Session 3 (Phase 1 closure review complete, awaiting decisions)

## 1. Where things stand
- **Project:** CLIPX, creator rewards marketplace owned by LIMAT. India first, INR.
- **Phase:** Phase 1 closure review done (`docs/PHASE2_READINESS.md`). **Phase 2 is NOT approved.** Wait for the user's decisions (§6-§8 there) and explicit approval. Do not merge.
- **Git:** repo root `C:\Users\SEC\Desktop\Claude\Clipx`. Work is on branch **`feat/clipx-foundation`** (not merged into `main`). No remote. `git log --oneline main..feat/clipx-foundation` lists the Phase 1 commits.
- **Implemented:** see `docs/ARCHITECTURE.md` §1 and `docs/FEATURE_MATRIX.md` (36 VERIFIED, 29 IMPLEMENTED_UNVERIFIED, 40 IN_PROGRESS, 7 FEATURE_GATED, 3 DEFERRED_WITH_REASON, 4 BLOCKED, 325 NOT_STARTED of 444). Open gaps: `docs/PHASE2_READINESS.md` §5. Phase 2 proposal: `docs/PHASE2_SCOPE_PROPOSAL.md`.

## 2. Do NOT treat these as complete
- Any marketplace, campaign, submission, tracking, reward, ledger, payment, payout or admin feature (Phases 2–4).
- Google sign-in, phone OTP, 2FA: endpoints return `FEATURE_DISABLED`.
- Storybook (D-020), Redis/BullMQ (D-015), docker-compose and CI (never executed).
- Planning docs are written but not user-reviewed (IMPLEMENTED_UNVERIFIED). D-019, D-020, D-021 and the dark theme values are PROPOSED.
- Legal pages: routes only, no text (needs legal professionals). D-013 fees remain test-only.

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

## 4. Verification (Session 3)
- Source hashes unchanged (re-check every session with `sha256sum docs/source/*`):
  - PDF `c04cd08b4d83f32421b95b6df3fcda413b9dec93b5a2fe2f6e687878e956086a`
  - Spec MD `da4e43bbd5b12c822232d54c6f27013e7f0302e062ce0353b7c26a9e0d3cb821`
  - Execution prompt MD `8eafeaa3729fc4e2ac8e0ab4f847f07dffec0c44db371af8148d2f8ae3ed744e`
- Test results: `docs/DEVELOPMENT_PROGRESS.md` (131 passing tests; 43/43 turbo tasks, uncached; `pnpm audit` 1 high).
- Secret checks before each commit: no `.env`, `dist/`, `.next/`, `.local/` staged; no key patterns.

## 5. Environment
- Windows 11, Git Bash + PowerShell, not admin. Node 22.18.0, pnpm 10.34.9 (corepack, user dir), Python 3.13, git 2.38.1. Playwright chromium installed.
- No Docker/WSL (virtualization disabled in firmware), no Redis. PostgreSQL 17 via `embedded-postgres` (D-015).
- **Disk ~6.0 GB free** (measured 2026-11-27, Session 3). pnpm metadata cache at `%LOCALAPPDATA%\pnpm-cache` (~0.5 GB) could be cleared with user approval.
- Gotcha: Git Bash here-docs containing non-ASCII characters (₹, §, —) fail to parse; write such files with the Write tool or a script file.

## 6. Risks
- Social API approvals and Razorpay marketplace permissions may block Phases 3–4.
- Tax/legal/fund-custody unresolved (D-013, COMPLIANCE_CHECKLIST). Real money disabled by config.
- Single-instance assumptions (in-memory rate limits) must be removed before scaling.

## 7. Next steps (only after explicit approval)
1. Record the user's answers on D-019/D-020/D-021/dark theme and the Phase 2 "before" decisions (PHASE2_READINESS.md §5-§8) in DECISIONS.md as APPROVED or rejected.
2. Branch per the approved strategy (recommended: `main` fast-forward to `feat/clipx-foundation`, tag `phase-1`, then `feat/clipx-marketplace` from `main`). Never rebase or delete `feat/clipx-foundation`.
3. Start Phase 2 per `docs/PHASE2_SCOPE_PROPOSAL.md` as amended by the decisions.

## 8. Startup checklist for the next session
Read: MASTER_SPECIFICATION → MASTER_EXECUTION_PROMPT → DEVELOPMENT_PROGRESS → SESSION_HANDOFF → FEATURE_MATRIX → DECISIONS → ARCHITECTURE. Then:
- `git status`, `git branch --show-current`, `git log -10 --oneline`
- `sha256sum docs/source/*` compared with §4
- `pnpm db:start` (background) and `pnpm turbo run test` to confirm a green baseline
Check the repo against this handoff before acting.
