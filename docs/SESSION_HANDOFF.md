# CLIPX — Session Handoff

**Updated:** 2026-12-01, Session 10 (pre-merge remediation D-039). **Read `docs/SESSION_RECOVERY.md` first**: it is the detailed recovery record; this file keeps the stable how-to-run and environment notes.

## 1. Where things stand
- **Project:** CLIPX, creator rewards marketplace owned by LIMAT. India first, INR.
- **Phase:** **Phase 2 remediation done (D-039): review findings F1–F4 fixed and verified** (32/33 criteria MET; 29 PARTIAL). R-1..R-10 fixed, P-1..P-7 resolved; open decisions: dependency advisory, database move, job queue, colour sign-off, implementer choices. The merge plan (D-036) is prepared, not executed. **Phase 2 is not merged. Phase 3 has NOT started and is NOT approved.** No real payments, payouts, withdrawals or platform integrations. Decisions D-019..D-039.
- **Git:** branch **`feat/clipx-marketplace`** (60 commits after `main` = tag `phase-1` = `a5284cd` at the end of Session 10; `main` is the merge base, so a merge is conflict-free; not merged, not tagged). Remote `origin` = https://github.com/BySanjayy/CLIPX (**public** as of 2026-12-01 (created private on 2026-11-28; GitHub shows the repository settings were changed on 2026-11-28 14:44 UTC, outside these sessions; the user must confirm this is intended)): 4 branches and 2 tags pushed; every commit of the feature branch is on GitHub. CI is green on `00c4377` (https://github.com/BySanjayy/CLIPX/actions/runs/46599308771), which contains the D-039 fixes. `main` is red in CI until Phase 2 is merged. Corrected Phase 1 snapshot: branch `checkpoint/phase-1-corrected` = annotated tag `phase-1-corrected` (`2898245`); `phase-1` itself was not moved. `feat/clipx-foundation` unchanged.
- **Implemented:** see `docs/ARCHITECTURE.md` §1 and `docs/FEATURE_MATRIX.md` (87 VERIFIED, 37 IMPLEMENTED_UNVERIFIED, 97 IN_PROGRESS, 12 FEATURE_GATED, 2 DEFERRED_WITH_REASON, 4 BLOCKED, 205 NOT_STARTED of 444). Phase 1 follow-ups: the tracking table at the end of FEATURE_MATRIX.md. Phase 2 scope: `docs/PHASE2_SCOPE_PROPOSAL.md`.
- **Note:** the `phase-1` tag's FEATURE_MATRIX.md has no requirement rows (closure-script regex bug); use `phase-1-corrected` for the Phase 1 snapshot.
- **Permissions (D-035):** brand moderators and members have no campaign budget/analytics/activity/export or organization dashboard/activity (`analytics:read`); risk reviewers hold `admin:campaigns:suspend` only; every admin state change needs a reason (`adminReasonSchema`).

## 2. Do NOT treat these as complete
- Submissions, tracking, verified views, earnings, rewards, ledger, payments, payouts, withdrawals (Phases 3-4). Screens that mention them show "unavailable" states.
- Simulated funding and simulated platform connections: local/test only, refused in production, never real money or real accounts.
- Uploads: local private storage, dev auto-clean scanner; disabled in production (D-025). No S3, presigned URLs or real malware scanning.
- Admin campaign approvals: built and tested, env-gated off in production until admin 2FA exists (D-026).
- Google sign-in, phone OTP, 2FA, SMS: `FEATURE_DISABLED`. Referral rewards, paid placements, agency fee tiers: FEATURE_GATED.
- Redis/BullMQ: required by MS §40, not implemented; the Phase 3 queue decision is open (D-039). docker-compose never executed (no Docker here). CI runs on GitHub and is green on the feature branch. Dark theme provisional (no human contrast review).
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

## 4. Verification (re-checked Session 10, 2026-12-01)
- Source hashes unchanged (re-check every session with `sha256sum docs/source/*`):
  - PDF `c04cd08b4d83f32421b95b6df3fcda413b9dec93b5a2fe2f6e687878e956086a`
  - Spec MD `da4e43bbd5b12c822232d54c6f27013e7f0302e062ce0353b7c26a9e0d3cb821`
  - Execution prompt MD `8eafeaa3729fc4e2ac8e0ab4f847f07dffec0c44db371af8148d2f8ae3ed744e`
- Test results: `docs/DEVELOPMENT_PROGRESS.md` (723 passing: 653 unit/integration + 70 e2e in two shards; 43/43 turbo tasks uncached; OpenAPI parses with drift test passing; `pnpm audit` 2026-12-01: 1 critical in development tooling (`cross-spawn`) and 2 moderate, not fixed, D-039).
- Secret checks before each commit: no `.env`, `dist/`, `.next/`, `.local/` staged; no key patterns.

## 5. Environment
- Windows 11, Git Bash + PowerShell, not admin. Node 22.18.0, pnpm 10.34.9 (corepack, user dir), Python 3.13, git 2.38.1. Playwright chromium installed.
- No Docker/WSL (virtualization disabled in firmware), no Redis. PostgreSQL 17 via `embedded-postgres` (D-015).
- **Disk 20 GB free** (measured 2026-12-01). pnpm metadata cache at `%LOCALAPPDATA%\pnpm-cache` could be cleared only with user approval.
- Local dev PostgreSQL `.local/pg` is **WIN1252** (created before D-034) and is **preserved by decision D-035**: non-Latin-1 text is refused there. **It must not be started, migrated, seeded or modified without the user's explicit approval** (it has not been started since 2026-11-28; `pnpm db:start` starts it). The rehearsed UTF-8 move is in DEPLOYMENT.md (D-039). Do not delete, re-create, convert or migrate it without a backup and explicit approval. Its `permissions`/`role_permissions` rows predate `admin:campaigns:suspend` (runtime authorization reads packages/contracts; `pnpm db:seed` would re-sync without deleting data). Test databases are UTF-8.
- Gotcha: Git Bash here-docs containing non-ASCII characters (₹, §, —) fail to parse; write such files with the Write tool or a script file.

## 6. Risks
- Social API approvals and Razorpay marketplace permissions may block Phases 3–4.
- Tax/legal/fund-custody unresolved (D-013, COMPLIANCE_CHECKLIST). Real money disabled by config.
- Single-instance assumptions (in-memory rate limits) must be removed before scaling.
- Production stays blocked until: client-IP topology verified (D-019), admin 2FA (D-026), durable storage + scanning (D-025), CSP without 'unsafe-inline', legal texts published.

## 7. Next steps
**Stop and wait.** The D-039 report has been delivered and the work is pushed. The user decides: the `cross-spawn` advisory, the local database move, the job queue, the colour values and implementer choices, then a separate merge review (D-036 plan: non-fast-forward merge into `main`, tag `phase-2` on the merge commit) and Phase 3. Do not merge, tag, start or change the local database, or start Phase 3 without explicit approval. Exact next commands: `docs/SESSION_RECOVERY.md`.

## 8. Startup checklist for the next session
Read: SESSION_RECOVERY → MASTER_SPECIFICATION → MASTER_EXECUTION_PROMPT → DEVELOPMENT_PROGRESS → SESSION_HANDOFF → FEATURE_MATRIX → DECISIONS → ARCHITECTURE. Then:
- `git status`, `git branch --show-current`, `git log -10 --oneline`
- `sha256sum docs/source/*` compared with §4
- `pnpm turbo run test` to confirm a green baseline (the tests start their own throwaway PostgreSQL; do **not** run `pnpm db:start`, which starts the real development database)
Check the repo against this handoff before acting.
