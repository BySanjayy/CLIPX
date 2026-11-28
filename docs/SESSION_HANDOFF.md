# CLIPX — Session Handoff

**Updated:** 2026-11-28, Session 9 (post-backup audit D-038: P-7 resolved; three local commits await push approval)

## 1. Where things stand
- **Project:** CLIPX, creator rewards marketplace owned by LIMAT. India first, INR.
- **Phase:** **Phase 2 corrective batch done (D-037): ready for a separate merge review** (32/33 criteria MET; 29 PARTIAL). R-1..R-10 fixed, P-1..P-7 resolved (P-7: database transition triggers, D-038); new colour values need design sign-off. The merge plan (D-036) is prepared, not executed. Phase 3 NOT approved. No real payments, payouts, withdrawals or platform integrations. Decisions D-019..D-038.
- **Git:** branch **`feat/clipx-marketplace`** (56 commits after `main` = tag `phase-1` = `a5284cd`; `main` is the merge base, so a merge is conflict-free; not merged, not tagged). Remote `origin` = private https://github.com/BySanjayy/CLIPX: 4 branches and 2 tags pushed and verified at `339a863`; the three D-038 commits are local until the user approves a push. GitHub CI has not passed yet (D-038). Corrected Phase 1 snapshot: branch `checkpoint/phase-1-corrected` = annotated tag `phase-1-corrected` (`2898245`); `phase-1` itself was not moved. `feat/clipx-foundation` unchanged. No remote, nothing pushed.
- **Implemented:** see `docs/ARCHITECTURE.md` §1 and `docs/FEATURE_MATRIX.md` (86 VERIFIED, 38 IMPLEMENTED_UNVERIFIED, 97 IN_PROGRESS, 12 FEATURE_GATED, 2 DEFERRED_WITH_REASON, 4 BLOCKED, 205 NOT_STARTED of 444). Phase 1 follow-ups: the tracking table at the end of FEATURE_MATRIX.md. Phase 2 scope: `docs/PHASE2_SCOPE_PROPOSAL.md`.
- **Note:** the `phase-1` tag's FEATURE_MATRIX.md has no requirement rows (closure-script regex bug); use `phase-1-corrected` for the Phase 1 snapshot.
- **Permissions (D-035):** brand moderators and members have no campaign budget/analytics/activity/export or organization dashboard/activity (`analytics:read`); risk reviewers hold `admin:campaigns:suspend` only; every admin state change needs a reason (`adminReasonSchema`).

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
pnpm test:e2e        # after build; two shards, fresh servers each (D-038)
```
**E2E writes to the database in `DATABASE_URL`** (by default the local dev database). To leave local data untouched, start a throwaway UTF-8 cluster on another port, run `pnpm db:migrate && pnpm db:seed` and `pnpm test:e2e` with `DATABASE_URL` pointing at it (Session 6 did this on port 54331; shell variables override `.env`).
Local `.env` exists (git-ignored, random JWT secret). Emails land in `.local/mail/`.
E2E reads one-time tokens from the outbox, so run it **without** the worker (the worker erases tokens after sending). Specs that are not about signing in must reuse sessions (`useSession`): one process cannot run the whole suite (HTTP 429 at about 100 logins per 15 minutes per IP), so `pnpm test:e2e` runs two shards; keep each shard under 100 logins and 60 verifications. One job can be run on demand with `pnpm --filter @clipx/worker run-once <job>`. Per-IP limits are in-memory: restart the API (or let Playwright start fresh servers) if repeated e2e runs hit 429 (G-01, D-019).

## 4. Verification (re-checked Session 6)
- Source hashes unchanged (re-check every session with `sha256sum docs/source/*`):
  - PDF `c04cd08b4d83f32421b95b6df3fcda413b9dec93b5a2fe2f6e687878e956086a`
  - Spec MD `da4e43bbd5b12c822232d54c6f27013e7f0302e062ce0353b7c26a9e0d3cb821`
  - Execution prompt MD `8eafeaa3729fc4e2ac8e0ab4f847f07dffec0c44db371af8148d2f8ae3ed744e`
- Test results: `docs/DEVELOPMENT_PROGRESS.md` (546 passing: 482 unit/integration + 64 e2e; 43/43 turbo tasks uncached; OpenAPI parses with drift test passing; `pnpm audit` 2 moderate, dev-only Storybook tooling, last run Session 5).
- Secret checks before each commit: no `.env`, `dist/`, `.next/`, `.local/` staged; no key patterns.

## 5. Environment
- Windows 11, Git Bash + PowerShell, not admin. Node 22.18.0, pnpm 10.34.9 (corepack, user dir), Python 3.13, git 2.38.1. Playwright chromium installed.
- No Docker/WSL (virtualization disabled in firmware), no Redis. PostgreSQL 17 via `embedded-postgres` (D-015).
- **Disk 17 GB free** (measured 2026-11-28, end of Session 6; it was 6.2 GB at the start of the session). pnpm metadata cache at `%LOCALAPPDATA%\pnpm-cache` could be cleared only with user approval.
- Local dev PostgreSQL `.local/pg` is **WIN1252** (created before D-034) and is **preserved by decision D-035**: non-Latin-1 text is refused there. Do not delete, re-create, convert or migrate it without a backup and explicit approval. Its `permissions`/`role_permissions` rows predate `admin:campaigns:suspend` (runtime authorization reads packages/contracts; `pnpm db:seed` would re-sync without deleting data). Test databases are UTF-8.
- Gotcha: Git Bash here-docs containing non-ASCII characters (₹, §, —) fail to parse; write such files with the Write tool or a script file.

## 6. Risks
- Social API approvals and Razorpay marketplace permissions may block Phases 3–4.
- Tax/legal/fund-custody unresolved (D-013, COMPLIANCE_CHECKLIST). Real money disabled by config.
- Single-instance assumptions (in-memory rate limits) must be removed before scaling.
- Production stays blocked until: client-IP topology verified (D-019), admin 2FA (D-026), durable storage + scanning (D-025), CSP without 'unsafe-inline', legal texts published.

## 7. Next steps
**Stop and wait.** The D-038 report has been delivered. The user decides: pushing the three local commits (then CI on GitHub), the colour values, the implementer choices, applying the trigger migration to the local dev database, then a separate merge review (D-036 plan: non-fast-forward merge into `main`, tag `phase-2` on the merge commit) and Phase 3. Do not merge, push, tag, migrate or seed the local database or start Phase 3 without explicit approval.

## 8. Startup checklist for the next session
Read: MASTER_SPECIFICATION → MASTER_EXECUTION_PROMPT → DEVELOPMENT_PROGRESS → SESSION_HANDOFF → FEATURE_MATRIX → DECISIONS → ARCHITECTURE. Then:
- `git status`, `git branch --show-current`, `git log -10 --oneline`
- `sha256sum docs/source/*` compared with §4
- `pnpm db:start` (background) and `pnpm turbo run test` to confirm a green baseline
Check the repo against this handoff before acting.
