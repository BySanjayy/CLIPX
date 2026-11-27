# CLIPX — Session Handoff

**Updated:** 2026-11-27, end of Session 2 (Phase 1 work complete, awaiting approval)

## 1. Where things stand
- **Project:** CLIPX, creator rewards marketplace owned by LIMAT. India first, INR.
- **Phase:** Phase 1 work is done and reported. **Phase 2 is NOT approved.** Wait for explicit approval of the EP §5 question.
- **Git:** repo root `C:\Users\SEC\Desktop\Claude\Clipx`. Work is on branch **`feat/clipx-foundation`** (not merged into `main`). No remote. `git log --oneline main..feat/clipx-foundation` lists the Phase 1 commits.
- **Implemented:** see `docs/ARCHITECTURE.md` §1 (component table with evidence) and `docs/FEATURE_MATRIX.md` (36 VERIFIED, 30 IMPLEMENTED_UNVERIFIED, 39 IN_PROGRESS, 7 FEATURE_GATED, 3 DEFERRED_WITH_REASON, 4 BLOCKED, 325 NOT_STARTED of 444).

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

## 4. Verification (Session 2)
- Source hashes unchanged (re-check every session with `sha256sum docs/source/*`):
  - PDF `c04cd08b4d83f32421b95b6df3fcda413b9dec93b5a2fe2f6e687878e956086a`
  - Spec MD `da4e43bbd5b12c822232d54c6f27013e7f0302e062ce0353b7c26a9e0d3cb821`
  - Execution prompt MD `8eafeaa3729fc4e2ac8e0ab4f847f07dffec0c44db371af8148d2f8ae3ed744e`
- Test results: `docs/DEVELOPMENT_PROGRESS.md` (96 passing tests; 43/43 turbo tasks).
- Secret checks before each commit: no `.env`, `dist/`, `.next/`, `.local/` staged; no key patterns.

## 5. Environment
- Windows 11, Git Bash + PowerShell, not admin. Node 22.18.0, pnpm 10.34.9 (corepack, user dir), Python 3.13, git 2.38.1. Playwright chromium installed.
- No Docker/WSL (virtualization disabled in firmware), no Redis. PostgreSQL 17 via `embedded-postgres` (D-015).
- **Disk ~4.7 GB free.** pnpm metadata cache at `%LOCALAPPDATA%\pnpm-cache` (~0.5 GB) could be cleared with user approval.
- Gotcha: Git Bash here-docs containing non-ASCII characters (₹, §, —) fail to parse; write such files with the Write tool or a script file.

## 6. Risks
- Social API approvals and Razorpay marketplace permissions may block Phases 3–4.
- Tax/legal/fund-custody unresolved (D-013, COMPLIANCE_CHECKLIST). Real money disabled by config.
- Single-instance assumptions (in-memory rate limits) must be removed before scaling.

## 7. Next steps (only after explicit approval)
1. Resolve B-7 decisions (D-019, D-020, D-021, dark theme, error codes) and the open questions listed at the end of each planning doc that block Phase 2 (funding-before-activation, join checks before social integrations, agency permissions on client orgs).
2. Create `feat/clipx-marketplace` per EP §6 (from `feat/clipx-foundation` or `main` after merge — ask the user).
3. Phase 2 scope per D-003.

## 8. Startup checklist for the next session
Read: MASTER_SPECIFICATION → MASTER_EXECUTION_PROMPT → DEVELOPMENT_PROGRESS → SESSION_HANDOFF → FEATURE_MATRIX → DECISIONS → ARCHITECTURE. Then:
- `git status`, `git branch --show-current`, `git log -10 --oneline`
- `sha256sum docs/source/*` compared with §4
- `pnpm db:start` (background) and `pnpm turbo run test` to confirm a green baseline
Check the repo against this handoff before acting.
