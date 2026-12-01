# CLIPX — Session Recovery Record

**Written:** 2026-12-01 (end of Session 10). **Purpose:** everything a fresh session needs to continue without the previous conversation. No secrets are stored here.

> **Phase 3 is NOT authorized and has NOT started.** Phase 2 is **not merged** into `main` and has **no release tag**. Do not merge, tag, start Phase 3, or start or change the local development database without the user's explicit approval.

## 1. Where the code is

| Item | Value |
|---|---|
| Repository | https://github.com/BySanjayy/CLIPX : **public** as of 2026-12-01 (created private on 2026-11-28; GitHub shows the repository settings were changed on 2026-11-28 14:44 UTC, outside these sessions; the user must confirm this is intended) |
| Local path | `C:\Users\SEC\Desktop\Claude\Clipx` |
| Working branch | `feat/clipx-marketplace` |
| Commits of this session | `34d72c2` fix: remediate pre-merge Phase 2 defects F1-F4; `6d55d75` chore(scripts): verified data copy for the local database move; `00c4377` docs: preserve CLIPX session recovery state (D-039); then one docs commit recording the push and CI result (the branch tip) |
| Branch tip | run `git rev-parse HEAD` (a file cannot contain the hash of its own commit); it must equal `git rev-parse origin/feat/clipx-marketplace` after `git fetch` |
| `main` | `a5284cd` (= tag `phase-1`); unchanged; merge base of the feature branch, so a merge has no conflicts |
| Other refs | `feat/clipx-foundation` `a5284cd`; `checkpoint/phase-1-corrected` = tag `phase-1-corrected` → `2898245`. Tags must never be moved |
| Working tree | clean after the last commit of this session |

## 2. Push and CI log

| When | Commit | Result |
|---|---|---|
| 2026-11-28 | `339a863` | First backup push of 4 branches and 2 tags; remote hashes verified equal to local |
| 2026-11-28 | `c6235cd` | Pushed (fast-forward). GitHub Actions `ci` **passed**: https://github.com/BySanjayy/CLIPX/actions/runs/46142451024 (576 unit/integration tests, build, 70 browser tests) |
| 2026-12-01 | `34d72c2`, `6d55d75`, `00c4377` | Pushed (fast-forward `c6235cd..00c4377`, no force); remote hash verified equal to local. GitHub Actions `ci` **passed** on `00c4377`: https://github.com/BySanjayy/CLIPX/actions/runs/46599308771 |
| 2026-12-01 | final docs commit (branch tip) | Pushed after this table was written; docs only. Verify with `git fetch origin && git status -sb` (must not show "ahead") and read its run with the command in section 2a |

`main` and `feat/clipx-foundation` are **red** in GitHub Actions and stay red until Phase 2 is merged: their commit predates the CI fixes. That is expected, not a new failure.

### 2a. CI result for the Session 10 commits

- **`00c4377`: success** (https://github.com/BySanjayy/CLIPX/actions/runs/46599308771, 2026-12-01, 13 minutes): install, audit step, generate, format, lint, typecheck, migrate + seed, 653 unit and integration tests (0 failed, 0 skipped), build, 70 browser tests in two shards (36 + 34). The audit step printed "2 moderate | 1 critical" and did not fail the workflow (it is `continue-on-error`).
- The branch tip is a docs-only commit made after that run; read its own run with `gh run list -R BySanjayy/CLIPX --branch feat/clipx-marketplace --limit 3`.

## 3. What changed in Session 10 and why

Decision record: `docs/DECISIONS.md` D-039. Findings came from an independent review of the code written after the D-036 audit.

| ID | Defect | Fix | Status |
|---|---|---|---|
| F1 | Brand owners and admins could read the approving staff member's user id in activity-feed metadata (against D-032) | Feeds build rows through `brandFeedRows` (`apps/api/src/lib/actors.ts`): the id is never returned; "Platform team" with no id instead; staff ids in snapshots are nulled. Audit trail unchanged | VERIFIED |
| F2 | Invitations to a campaign that was not live notified the creator, but the link gave 404 and the invitation list was empty | The notice is sent only when the campaign is ACTIVE: at creation, or once when it becomes ACTIVE (scheduled activation, resume, reinstate) | VERIFIED |
| F3 | On a database whose time zone is not UTC, dates written by the app were stored shifted (5 h 30 min on India time): discovery windows, invitation-link expiry, email retry timing | Every database connection now runs with session time zone UTC (`packages/database/src/client.ts`) | VERIFIED |
| F4 | Deadline auto-close notified members one by one inside a 5-second transaction; at about 5,000 members it timed out and blocked the whole job | Set-based notices in batches of 500, explicit transaction limit, each campaign and application isolated and retried next run | VERIFIED |

Also in this session: worker logger wired into the jobs; API pause/resume/close use the fan-out transaction limit; `scripts/copy-db-data.mjs` (verified data copy between databases); OpenAPI, STATE_MACHINES, BACKGROUND_JOBS, DEPLOYMENT, ARCHITECTURE, TESTING_AND_RELEASE and the CI workflow comment brought up to date.

Not changed: `docs/MASTER_SPECIFICATION.md`, `docs/MASTER_EXECUTION_PROMPT.md`, `docs/source/*` (immutable; SHA-256 values in `docs/SESSION_HANDOFF.md` §4 re-checked on 2026-12-01).

## 4. Tests: what ran, with actual results (2026-12-01, on commit `34d72c2` plus docs)

| Check | Command | Result |
|---|---|---|
| Lint, typecheck, tests, build, no cache | `pnpm turbo run lint typecheck test build --force` | 43/43 tasks, exit 0 |
| Unit and integration | via turbo | 653 passed, 0 failed, 0 skipped (api 407, database 66, worker 52, web 36, contracts 30, utilities 22, config 16, auth 10, integrations 9, ui 5) |
| Migrations | `prisma migrate deploy` on fresh UTF-8 clusters | 4 applied; nothing pending on a second run |
| Browser (two shards, throwaway UTF-8 database on port 54331) | `pnpm test:e2e` | 70 passed, 0 failed, 0 skipped |
| OpenAPI | parse and reference check; drift test | 270 operations, all references resolve; drift 4/4 |
| Formatting, whitespace | `pnpm format:check`, `git diff --check` | pass |
| Dependency audit | `pnpm audit` | **FAILED at the high threshold**: 1 critical, 2 moderate (section 6) |

**NOT RUN, and why:** docker-compose (no Docker or WSL on this machine); Redis, S3, real email (not installed or configured); load tests beyond the 5,001-member job test; external integrations (no credentials); Storybook build (no UI-kit change this session); screen-reader testing and a human dark-theme review (cannot be done by automation here).

## 5. Phase 2 readiness

- Execution-prompt Phase 2 criteria: met, with evidence. Project criteria: **32 MET, 1 PARTIAL** (criterion 29, accessibility: no screen-reader pass of journeys 1–3, no human dark-theme review).
- Feature matrix (`docs/FEATURE_MATRIX.md`, 444 rows): 87 VERIFIED, 37 IMPLEMENTED_UNVERIFIED, 97 IN_PROGRESS, 12 FEATURE_GATED, 2 DEFERRED_WITH_REASON, 4 BLOCKED, 205 NOT_STARTED.
- **Phase 2 is not complete in the sense of "every Phase 2 requirement done", and it is not production-ready.** A green CI run proves neither.
- Eight Phase 2 rows are NOT STARTED (tracked gaps, unchanged): rich-text editor (REQ-08.03); support launcher and video lightbox (REQ-08.21); AI search bar (REQ-10.09); adult-eligibility check (REQ-12.07); dashboard date filters (REQ-13.04); content estimate (REQ-33.03); education and community (REQ-44.07); creator drafts (REQ-DS.05).
- Merge readiness: **not claimed.** The four review defects are fixed, but the dependency audit fails (section 6) and the decisions in section 7 are open. The merge plan itself is ready (DECISIONS D-036: non-fast-forward merge of `feat/clipx-marketplace` into `main`, then tag `phase-2` on the merge commit, rollback by `git revert -m 1`).

## 6. Remaining defects and risks

- **The GitHub repository is public.** It was created private on 2026-11-28 on the user's instruction; on 2026-12-01 GitHub reports `visibility: public` (settings changed 2026-11-28 14:44 UTC, not by these sessions). The source code, the specification documents under `docs/` and the commit author name and e-mail are publicly readable. Every pushed commit was scanned for credentials (none found); the only passwords in the tree are the documented localhost-only development and CI database placeholders. This session did not change the visibility in either direction.

- **Critical dependency advisory (not fixed):** `cross-spawn` 7.0.6, GHSA-ghv9-86vm-4v8m, command injection on Windows when spawning batch files. Reached only through development tooling (`eslint`, `foreground-child`); not in the API, worker or web runtime. Patched in 7.1.0 (published 2026-11-28; 7.1.1 and 7.1.2 followed within nine hours). The CI audit step does not fail the workflow, so CI stays green.
- **Limits of the F1 fix:** `ADMIN_CAPACITY_ACTIONS` is a fixed list; staff acting as a creator are masked, but the entity id of the row can still be matched to the campaign creator list.
- **Invitations created long before launch** can expire (1–30 days from creation) without ever being announced.
- **Old local data** was written under a non-UTC session: its app-written timestamps are 5 h 30 min early in absolute terms.
- **Backlog from the reviews** (DECISIONS D-036 and D-039, DEVELOPMENT_PROGRESS "Lower findings"): for example the transition trigger trusts `status_before_suspension`; a stale referral code in a shared browser; outbox rows of non-email topics never purged; support queue and notification lists stop at 50; concurrent organization slug creation can still answer 500 (REQ-30.04).
- **Production blockers (unchanged):** admin two-factor login; durable storage and malware scanning; CSP `unsafe-inline`; shared rate limiting (Redis); legal texts; deployment configuration and client-IP topology.

## 7. Decisions that need the user's approval

0. **Repository visibility:** confirm that public is intended, or set it back to private (GitHub, Settings, General, Danger Zone; or `gh repo edit BySanjayy/CLIPX --visibility private --accept-visibility-change-consequences`).
1. **Dependency advisory:** apply the override (`"cross-spawn@<7.1.0": "7.1.2"` in `pnpm.overrides` of the root `package.json`, then `pnpm install`, lint and the full pipeline) now, wait until the patched release has aged, or accept.
2. **Local database:** approve the UTF-8 move (section 8) and choose "copy the old data" or "start empty".
3. **Job queue for Phase 3:** MS §40 requires BullMQ with Redis; choose among options A–D in `docs/BACKGROUND_JOBS.md` §5.2. A PostgreSQL-only queue would be a deviation from the specification and must be decided explicitly.
4. **Colour sign-off:** dark primary hover `#065f46`, destructive hover (`#b91c1c` light, `#991b1b` dark), danger badge on a plain surface (D-037).
5. **Implementer choices to confirm:** D-035 (risk reviewer may list and open suspendable campaigns; moderators keep the creator list), D-037 (agency link in either direction shows account names; former members appear under their public creator name; ticket changes only for support agents; referral auto-claim window of one hour), D-039 (campaigns processed in id order by the jobs).
6. **Gaps:** accept criterion 29 and the eight NOT STARTED rows as tracked gaps, or require them before the merge.
7. **Merge and tag:** approve the D-036 merge plan and the `phase-2` tag (two separate approvals).
8. **Phase 3:** explicit approval ("APPROVE PHASE 3"), after the above.

## 8. Local development database: restrictions and plan

- **Restrictions:** `.local/pg` (PostgreSQL 17, port 54329) must not be started, migrated, seeded, reset, deleted or modified without explicit approval. `pnpm db:start` starts it: do not run it. Tests and the browser suite do not need it.
- **Known state** (verified on a disposable copy; the real folder's content digest was identical before and after): encoding WIN1252, time zone `Asia/Calcutta`, 74 MB, 49 tables, 13,037 rows, 3 of 4 migrations (no transition triggers), 566 users, all `@example.com` test accounts, no non-ASCII text. Not started since 2026-11-28.
- **Why move:** Hindi, Tamil, the rupee sign and emoji cannot be stored (the write fails, the API answers 500).
- **Plan:** `docs/DEPLOYMENT.md`, section "Moving the local development database to UTF-8": cold backup, keep the old folder under a new name, new UTF-8 cluster, migrate, optional verified copy with `scripts/copy-db-data.mjs`, seed, validation checks, rollback by renaming folders. Rehearsed end to end on disposable copies (13,034 rows, every content hash equal).
- **Approval still needed:** to run it at all, and the choice between copying the data and starting empty.

## 9. BullMQ / Redis status

- **Required** by MS §40 ("Use BullMQ with Redis and separately managed workers") and MS §5. **Not implemented.** Phase 2 runs on PostgreSQL polling (`apps/worker/src/jobs.ts`, outbox relay with leases, attempts and backoff) under decisions D-015 and D-024, which cover Phases 1–2 only.
- Redis cannot run on this machine today (no Docker or WSL; no supported native Windows build). CI could run it as a service container.
- Options and trade-offs: `docs/BACKGROUND_JOBS.md` §5.2. Nothing was installed and the architecture was not changed.

## 10. Exact next steps for a fresh session

```bash
cd /c/Users/SEC/Desktop/Claude/Clipx
git status -sb                      # expect: ## feat/clipx-marketplace...origin/feat/clipx-marketplace, no changes
git fetch origin && git status -sb  # expect: not ahead, not behind
git log --oneline -5
sha256sum docs/source/*             # compare with docs/SESSION_HANDOFF.md §4
gh run list -R BySanjayy/CLIPX --branch feat/clipx-marketplace --limit 3   # CI of the latest push
pnpm turbo run lint typecheck test build   # green baseline; needs no local database
```

Then read, in this order: this file, `docs/DEVELOPMENT_PROGRESS.md`, `docs/DECISIONS.md` (D-035 to D-039), `docs/FEATURE_MATRIX.md`, `docs/SESSION_HANDOFF.md`.

Browser tests, only against a throwaway database (never `.local/pg`): start a fresh UTF-8 PostgreSQL on another port, then `DATABASE_URL=<its url> pnpm db:migrate && pnpm db:seed && pnpm build && pnpm test:e2e`.

Ask the user for the decisions in section 7 before doing anything else. Do not merge, tag, start Phase 3, or touch the local database until they are given.
