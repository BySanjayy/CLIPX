# CLIPX — Testing and Release Process

**Status:** Phase 1 planning document. CI foundations built in EP Phase 1; CI/CD completed in EP Phase 4.
**Sources:** MS §5 (GitHub Actions, pinned deps + lockfile), §45 (dependency scanning), §47, §51, §53 (Phase 8 hardening), §55; EP §5 (approval gate), §6 (Git), §8, §9, §11.
**Requirements:** REQ-05.08, REQ-05.13, REQ-45.02, REQ-47.01, REQ-51.02, REQ-51.04, REQ-52.02, REQ-55.01–55.03.

---

## 1. CI gates (GitHub Actions)

Required on every push / pull request to protected branches. A red gate blocks merge.

| # | Gate | Phase introduced | Notes |
|---|---|---|---|
| G1 | Install with frozen lockfile (`pnpm install --frozen-lockfile`) | 1 | Lockfile committed (MS §5); pinned Node from `.nvmrc` (D-011) |
| G2 | Lint (ESLint) + format check | 1 | |
| G3 | Type-check (TS strict) all workspaces | 1 | |
| G4 | Unit tests | 1 | |
| G5 | Migrations: apply to empty Postgres; Prisma schema ↔ migrations drift check | 1 | Postgres service container |
| G6 | Integration tests (Supertest, real Postgres + Redis containers) | 1 | |
| G7 | Build (web, api, worker) | 1 | |
| G8 | Playwright E2E smoke + visual at 9 viewports + axe | 1 | Baselines committed; updates reviewed |
| G9 | Dependency vulnerability scan | 1 | MS §45; severity threshold **Not specified — decision needed** |
| G10 | Secret scan (no secrets, no real `.env`) | 1 | EP §6, §9 |
| G11 | OpenAPI 3.1 spec validates; contract tests | 1 | MS §5 |
| G12 | Financial suite: FT-01…FT-16 + property tests + coverage gate | 3 | TEST_PLAN.md §2.5–2.6, §3 |
| G13 | Full E2E incl. MS §48 scenario (sandbox) | 4 | |
| G14 | Load (k6) and Web Vitals | 4 | Scheduled/manual, not per-PR (PROPOSED) |
| G15 | Docker image build for api, worker, web | 1 (compose), 4 (images) | |

CI never holds live provider credentials (MS §51).

## 2. Branch and commit policy (EP §6)

| Branch | Purpose |
|---|---|
| `main` | Stable, reviewed code |
| `feat/clipx-foundation` | EP Phase 1 |
| `feat/clipx-marketplace` | EP Phase 2 |
| `feat/clipx-tracking-rewards` | EP Phase 3 |
| `feat/clipx-production-readiness` | EP Phase 4 |

Rules:
- Before every session: inspect `git status`, current branch, `git log -5 --oneline`.
- Do not switch branches blindly or overwrite existing branches; inspect and choose a safe continuation.
- Do not merge, rewrite shared history or push to a remote without repository workflow support and user authorization. Remote `origin` is the GitHub repository https://github.com/BySanjayy/CLIPX (configured 2026-11-28 with the user's approval as a private repository; **public** as of 2026-12-01 (created private on 2026-11-28; GitHub shows the repository settings were changed on 2026-11-28 14:44 UTC, outside these sessions; the user must confirm this is intended)); every push, merge and tag still needs the user's authorization.
- Before each commit: review modified/untracked files; confirm they belong to the current phase; run relevant checks; inspect staged diff; exclude secrets/credentials/keys/local env files; preserve user changes; meaningful message (e.g. `feat(phase-1): establish CLIPX foundation`).
- Stage reviewed files explicitly (no blanket `git add -A`). No destructive cleanup (force reset, blanket delete).
- Separate commits for meaningful milestones; never commit only to make a phase look complete.
- Line endings per `.gitattributes` (D-014); spec files byte-for-byte.
- If a safe commit is not possible: explain and stop at a documented checkpoint.

## 3. Phase gate (EP §5, §11)
At the end of Phases 1–3: stop feature work → finish verification and docs → review Git diff → commit if safe → update `DEVELOPMENT_PROGRESS.md` and `FEATURE_MATRIX.md` → present the EP §11 completion report → ask the exact approval question → stop. Silence or general acknowledgement is not approval. Only explicit approval (e.g. `APPROVE PHASE 2`) starts the next phase.

## 4. Release checklist (staging → production)

Pre-release
- [ ] All CI gates green on the release commit; results recorded (actual output, not claimed)
- [ ] `FEATURE_MATRIX.md` statuses evidence-based; `DEVELOPMENT_PROGRESS.md` updated
- [ ] Migrations reviewed (SQL read by a human), tested on a staging copy, backward-compatible with the running version (expand/contract)
- [ ] Backup taken and **restore verified** before migration (MS §53 backup and restore testing)
- [ ] Environment variables validated against `.env.example`; secrets from secret manager only
- [ ] Feature flags reviewed; `payments.real_money` / `payouts.real_money` (D-029) remain `false` unless COMPLIANCE_CHECKLIST.md launch items are all closed with recorded approval
- [ ] Ledger reconciliation passes on staging; no open invariant alerts
- [ ] Security review of changes touching auth, permissions, finance, uploads
- [ ] Release notes: what changed, what was tested, known limitations

Deploy
- [ ] Deploy to staging → smoke + E2E (sandbox) → sign-off
- [ ] Production deploy via automated pipeline (MS §5); worker deployed separately
- [ ] Post-deploy: `/health/live`, `/health/ready`, error rate (Sentry), latency, queue depth, reconciliation job result

Real-money first activation (additional)
- [ ] MS §55 payment DoD items all satisfied with evidence
- [ ] Provider production approval, commercial agreement, legal/tax/accounting sign-off recorded
- [ ] Maker-checker flag change with audit log

## 5. Rollback

| Layer | Strategy |
|---|---|
| Application (web/api/worker) | Redeploy previous immutable image/build tag; keep N previous releases (N **Not specified — decision needed**) |
| Feature | Turn feature flag off (preferred first response) |
| Database schema | Forward-only migrations; expand/contract so the previous app version runs on the new schema; destructive steps only in a later release. Restore from backup only as disaster recovery, with documented data-loss window |
| Financial data | **Never rolled back or deleted.** Errors corrected with approved compensating journals (MS §24). Material inconsistency → block money-moving workflows (MS §50) |
| Queues | Pause affected queues; jobs are idempotent so they may be resumed after fix |
| Provider side effects | Cannot be rolled back; reconcile with provider by reference before any retry (MS §26) |

Incident response and recovery procedures documented in Phase 4 (REQ-50.05). RPO/RTO targets: **Not specified — decision needed**.
