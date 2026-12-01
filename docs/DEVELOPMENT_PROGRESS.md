# CLIPX — Development Progress

> Update after every meaningful unit of work. Code and Git history are the evidence; this file is the index.

## Status snapshot

| Field | Value |
|---|---|
| Last updated | 2026-12-01 (Session 10, pre-merge remediation D-039). Recovery record: `docs/SESSION_RECOVERY.md` |
| Last approved phase | **Phase 2 approved 2026-11-27** with safeguards (DECISIONS D-019..D-039) |
| Current phase | **Phase 2 remediation done (D-039): review findings F1–F4 fixed and verified; open decisions remain (dependency advisory, database move, job queue, colours)** on `feat/clipx-marketplace`. Phase 2 is NOT merged; Phase 3 has NOT started |
| Phase status | The five closing decisions are resolved (D-035): moderator/member reads follow PERMISSIONS_MATRIX §4.1, risk reviewers suspend, reasons on every admin action, local dev database preserved, branches untouched. R-1..R-10 fixed, P-1..P-7 resolved (D-037, D-038). Acceptance criteria 32 MET, 1 PARTIAL (29: manual screen-reader pass and human dark-theme review). GitHub CI passed on `00c4377`, which contains the D-039 fixes (https://github.com/BySanjayy/CLIPX/actions/runs/46599308771). A green CI run is not production readiness. |
| Next phase approved? | **No.** Phase 3 must not start without explicit approval. |
| Git | `main` = tag `phase-1` = `a5284cd` (unchanged); `feat/clipx-foundation` unchanged; corrected Phase 1 checkpoint on branch `checkpoint/phase-1-corrected` = tag `phase-1-corrected` (`2898245`); Phase 2 on `feat/clipx-marketplace` (60 commits after `phase-1` at the end of Session 10, not merged, not tagged). Remote `origin` = https://github.com/BySanjayy/CLIPX, **public** as of 2026-12-01 (created private on 2026-11-28; GitHub shows the repository settings were changed on 2026-11-28 14:44 UTC, outside these sessions; the user must confirm this is intended); every commit of the branch is pushed (see `docs/SESSION_RECOVERY.md` for the last verified push). |
| Uncommitted changes | None after the D-039 commits |

## Phase plan (EP §4, mapping in D-003)

| Phase | Scope | Status | Approved? |
|---|---|---|---|
| Setup | Recovery and tracking docs, requirement inventory, git | COMPLETE | Yes (2026-11-27) |
| 1 | Foundation, architecture, design system, core infrastructure | COMPLETE (closure-reviewed, tag `phase-1`) | Yes (2026-11-27) |
| 2 | Core marketplace and user workflows | IMPLEMENTED, final review corrections applied (32/33 criteria MET, 1 PARTIAL; D-037) | Yes (2026-11-27) |
| 3 | Social integrations, verification, tracking, rewards, ledger | NOT_STARTED | No |
| 4 | Payments, withdrawals, risk ops, production readiness | NOT_STARTED | No |

## Latest test results (2026-12-01, Session 10 after D-039, recorded from actual runs)

| Suite | Command | Result |
|---|---|---|
| Lint + typecheck + tests + builds, no cache | `pnpm turbo run lint typecheck test build --force` | **43/43 tasks** (13 m 39 s), exit 0 |
| Unit + integration | per package via turbo | **653 passed, 0 failed, 0 skipped** (api 407, database 66, worker 52, web 36, contracts 30, utilities 22, config 16, auth 10, integrations 9, ui 5) |
| Database migration check | 4 migrations applied by `prisma migrate deploy` to fresh UTF-8 clusters (every test file, the browser run and the rehearsal); second deploy: nothing pending | pass |
| E2E, two shards, fresh throwaway UTF-8 cluster (port 54331) | `pnpm test:e2e` | **70 passed, 0 failed, 0 skipped** (36 in 4.2 min + 34 in 8.2 min), exit 0 |
| OpenAPI | parse + $ref check; drift test (in the api suite) | 270 operations, 1,801 $refs resolve; drift 4/4 |
| Formatting, whitespace | `pnpm format:check`, `git diff --check` | pass |
| Dependency audit | `pnpm audit` | **FAILED at the high threshold: 1 critical** (`cross-spawn` 7.0.6 via `eslint`, development tooling only, GHSA-ghv9-86vm-4v8m) **and 2 moderate** (Storybook tooling). Not fixed; decision open (D-039) |
| GitHub Actions | `ci` on `feat/clipx-marketplace` | **green on `00c4377`** (https://github.com/BySanjayy/CLIPX/actions/runs/46599308771): 653 unit/integration and 70 browser tests, the same counts as local; earlier green run on `c6235cd` (https://github.com/BySanjayy/CLIPX/actions/runs/46142451024) |
| Local database move | rehearsal on disposable copies | 13,034 rows in 48 tables copied WIN1252 → UTF-8, every content hash equal, 58 foreign keys checked; the real `.local/pg` was not started or changed (digest identical) |
| NOT RUN | docker-compose (no Docker on this machine), Redis, S3, real email, load tests beyond the 5,001-member job test, external integrations, Storybook build, any screen reader, human dark-theme review | — |

Total: **723 automated tests passed** (653 + 70), 0 failed.

### Earlier results (2026-11-28, Session 9 after D-038)

| Suite | Command | Result |
|---|---|---|
| Lint + typecheck + tests + builds, no cache | `pnpm turbo run lint typecheck test build --force` | **43/43 tasks** (9 m 20 s), exit 0 |
| Unit + integration | per package via turbo | **576 passed, 0 failed, 0 skipped** (api 378, worker 39, web 36, database 31, contracts 30, utilities 22, config 16, auth 10, integrations 9, ui 5) |
| E2E, one invocation (to prove the cause) | `playwright test` on a throwaway UTF-8 cluster | 69 passed, **1 failed: `login failed: 429`** (per-IP login limit, D-019), exit 1 |
| E2E, two shards (the new `pnpm test:e2e`), fresh throwaway UTF-8 cluster | `playwright test --shard=1/2 && playwright test --shard=2/2` | **70 passed, 0 failed, 0 skipped** (shard 1: 36 in 3.1 min; shard 2: 34 in 7.2 min), exit 0 |
| OpenAPI | parse + $ref check; drift test (in the api suite) | 270 operations, 1,801 $refs resolve; drift 4/4 |
| Formatting | `pnpm format:check` | pass |
| GitHub Actions (first runs, on the backup push) | `ci` on `main`, `feat/clipx-foundation`, `feat/clipx-marketplace` | **all 3 failed in setup** (D-038). Later the same day the fixes were pushed and the workflow passed on `c6235cd` (https://github.com/BySanjayy/CLIPX/actions/runs/46142451024) |
| Local dev database | `.local/pg` file times; not started | unchanged since 06:17; never opened by this session |
| Not run | docker-compose, Redis, S3, real email, load tests, external integrations, `pnpm audit`, Storybook build, any screen reader | — |

### Earlier results (2026-11-28, Session 8 after D-037)

| Suite | Command | Result |
|---|---|---|
| Lint + typecheck + tests + builds, no cache | `pnpm turbo run lint typecheck test build --force` | **43/43 tasks** (9 m 46 s) |
| Unit + integration | per package via turbo | **561 passed, 0 failed** (api 374, worker 39, web 36, contracts 30, utilities 22, database 20, config 16, auth 10, integrations 9, ui 5) |
| E2E, full run | `pnpm test:e2e` with `DATABASE_URL` on a throwaway UTF-8 cluster (scratchpad, port 54331) | **69 passed, 1 failed** (11.0 min): the last spec's sign-in was refused after the run used 59 of 60 verifications and the per-IP login budget (D-019) |
| E2E, re-run of that spec alone (fresh servers, same database) | `playwright test e2e/states.spec.ts` | **5 passed** (incl. the failed test) |
| OpenAPI | parse + $ref/parameter/operationId check; drift test | 270 operations, 1,801 $refs resolve, no problems; drift 4/4 |
| Formatting | `pnpm format:check` | pass |
| Local dev database | `.local/pg` file times; not started | unchanged since 06:17; never opened by this session |
| Not run | docker-compose, CI, Redis, S3, real email, load tests, external integrations, `pnpm audit`, Storybook build, any screen reader | — |

Total: **630 automated tests passed** (561 + 69 in the full e2e run; the 70th passed on its own re-run).

### Earlier results (2026-11-28, Session 6 after D-035)

| Suite | Command | Result |
|---|---|---|
| Lint + typecheck + tests + builds, no cache | `pnpm turbo run lint typecheck test build --force` | **43/43 tasks** (8 m 32 s) |
| Unit + integration | per package via turbo | **482 passed, 0 failed** (api 348, worker 33, web 26, utilities 22, database 15, config 12, contracts 10, auth 8, integrations 7, ui 1) |
| D-035 regressions | `apps/api/src/phase2-decisions.integration.test.ts` | **27 passed** (decision 1 reads and budget redaction, decision 2 risk-reviewer suspension, decision 3 reasons; refused attempts write nothing) |
| Role matrix and tenant isolation | `apps/api/src/role-matrix.integration.test.ts` | pass (rows updated to D-035; one admin row added: 1,031 cells) |
| E2E | `pnpm test:e2e` with `DATABASE_URL` pointing at a throwaway UTF-8 cluster (scratchpad, port 54331) | **64 passed, 0 failed** (9.8 min; includes permissions-decisions.spec.ts, 3 tests) |
| OpenAPI | js-yaml parse + $ref/parameter/operationId check; `openapi-drift.test.ts` | parses; 269 operations, 1,790 $refs resolve, 0 duplicate operationIds, 0 undeclared path parameters; drift 4/4 |
| Formatting | `pnpm format:check` | pass |
| Local dev database | read-only fingerprint (encoding, 49 tables, row counts, migrations, row digests) before and after | **identical** (WIN1252, 13,037 rows, 3 migrations); never written by this session |
| Not run | docker-compose, GitHub Actions, real SMTP, Redis, S3, load tests, manual screen-reader pass, manual dark-theme contrast review, any external integration; `pnpm audit` and the Storybook build were not re-run (no dependency or UI-kit change) | — |

Total automated tests: **546 passing, 0 failing** (482 + 64 e2e).

### Earlier results (2026-11-28, Phase 2 closure audit)

| Suite | Command | Result |
|---|---|---|
| Lint + typecheck + tests + builds, no cache | `pnpm turbo run lint typecheck test build --force` | **43/43 tasks** (5 m 51 s) |
| Unit + integration | per package via turbo | **454 passed, 0 failed** (api 320, worker 33, web 26, utilities 22, database 15, config 12, contracts 10, auth 8, integrations 7, ui 1) |
| E2E (fresh servers; continuous creator and brand journeys; 9 widths; axe WCAG 2.2 AA light + dark; keyboard-only flows; 44 px targets; loading/empty/error states; dead buttons; gated features; reduced motion) | `pnpm test:e2e` | **61 passed, 0 failed** |
| OpenAPI | js-yaml parse + $ref/parameter/operationId check; `openapi-drift.test.ts` | parses; 269 operations, 1,778 $refs resolve, 0 duplicate operationIds, 0 undeclared path parameters; drift 4/4 |
| F5 / F12 / F13 regressions | security-review.integration.test.ts, creators-orgs.integration.test.ts | pass (incl. simultaneous brand saves: exactly one 200, one 409) |
| Storybook static build | `pnpm --filter @clipx/ui build-storybook` | OK |
| Formatting | `pnpm format:check` | pass (note: `docs/` is in .prettierignore) |
| Dependency audit | `pnpm audit` | 2 moderate, dev-only via Storybook (`glob`, `minimatch`); not in any runtime |
| Not run | docker-compose, GitHub Actions, real SMTP, Redis, S3, load tests, manual screen-reader pass, manual dark-theme contrast review, any external integration | — |

Total automated tests: **515 passing, 0 failing** (454 + 61 e2e).

## Phase 2 acceptance criteria (after the closure audit, 2026-11-28)

MET = every clause covered by a passing automated test, or changed by an approved decision and tested as decided. **32 MET, 1 PARTIAL, 0 NOT MET** after the corrective batch (D-037). History: criterion 5 MET after D-035; 8, 20 and 21 were PARTIAL after the final review (D-036) and are MET again with the D-037 evidence below.

| # | Criterion | Verdict | Evidence / remaining gap |
|---|---|---|---|
| 1 | Creator journey e2e | MET | journeys.spec.ts: one continuous run register → verify → onboarding (3 skipped) → simulated connection → discover filters → detail → join → my campaigns → save/unsave → apply → withdraw |
| 2 | Brand journey e2e | MET | brand-journey.spec.ts: org + brand → 8-step builder (If-Match autosave) → reload restores every field → submit → admin approval with re-auth → labelled simulated funding → publish → scheduling job (run-once CLI) → /discover → pause/resume/close in the UI |
| 3 | Applicant review e2e | MET | journeys.spec.ts: accept and decline-with-reason in the UI; creator sees both states and notifications |
| 4 | Persistence read-back | MET | builder-persistence.integration.test.ts: every builder field of all 8 steps from the DB and via GET; applications, memberships, bookmarks, tickets, preferences |
| 5 | Role matrix | MET | role-matrix.integration.test.ts: 1,031 cells (63 org endpoints × 10 actors, 6 admin rows × 15 actors, 149-route isolation sweep) with the user's D-035 decisions as expectations; phase2-decisions.integration.test.ts (27) covers payload redaction, risk-reviewer suspension and reasons; permissions-decisions.spec.ts in the browser |
| 6 | Tenant isolation / IDOR | MET | role-matrix isolation sweep: 149 org-B :id routes × owner A and A's agency → 404, B rows unchanged |
| 7 | Agency scope | MET | creators-agency, role-matrix |
| 8 | Private campaigns | MET | API: marketplace, security-review (F1, F12); R-1 fixed: review-fixes-b invitation list tests and e2e assigned-invitation journey (notification link, /creator/invitations, accept, others 404); F2 fixed (D-039): invitations are announced only when the campaign is ACTIVE (review-fixes-d, worker activation tests) |
| 9 | Pre-activation visibility | MET | marketplace (by id, slug, rules, assets) |
| 10 | Transition tables | MET | campaigns (exhaustive), marketplace-applications (terminal states); `end` FEATURE_DISABLED (D-031); C22 added (D-033) |
| 11 | Activation guard | MET | campaigns, worker campaign-jobs |
| 12 | Scheduling idempotency | MET | worker campaign-jobs |
| 13 | Optimistic concurrency | MET | campaigns, applications, brands (F13) |
| 14 | Immutable rule versions | MET | database phase2, campaigns (member keeps v1) |
| 15 | Reward model exclusivity | MET | campaigns |
| 16 | Money format / minimum budget | MET | campaigns (min budget from platform_settings); fee labels changed by D-028 |
| 17 | Join checks | MET | marketplace-joining |
| 18 | Application transitions | MET | marketplace-applications |
| 19 | Idempotency on mutations | MET | campaigns (create, cancel), applications, creators-agency |
| 20 | Audit rows | MET | audit-transitions.integration.test.ts (lifecycle and admin actions); R-7 fixed: every campaign-invitation transition audited with an outbox row (review-fixes-b, worker expiry tests); P-6: system steps name their initiator |
| 21 | Notifications | MET | engagement; campaign_recommendation gated; R-8 fixed: deadline auto-close notifies ACTIVE members once (worker tests); R-1: invitation notifications link to the campaign (e2e) |
| 22 | Sandbox guards | MET | config, boot-checks (production refuses simulated rows), DB CHECKs |
| 23 | Simulated labelling | MET | e2e label assertions on every interface showing simulated funding or connections; copy lint |
| 24 | No ledger/payment tables | MET | database phase2 |
| 25 | No fabricated data | MET | marketplace, creators |
| 26 | Discover behaviour | MET | creator-marketplace, states |
| 27 | Uploads | MET | files (10 MB, signature, scan); presigned URLs changed by D-025 |
| 28 | Responsive | MET | phase2-a11y (every screen at 9 widths; sticky summary; mobile bottom action) |
| 29 | Accessibility | **PARTIAL** | Automated: axe light+dark on every screen, keyboard-only builder/drawer/join/apply/ticket, dialog focus trap and return, 44 px targets on 33 screens, reduced motion (keyboard-targets, phase2-a11y, buttons-motion). R-10 (D-037): the computed failures are fixed and an automated contrast test covers every used token pair (new colour values need design sign-off). Missing: a real screen-reader pass of journeys 1-3 (NVDA, Narrator or VoiceOver; headings, landmarks, labels, errors, dialogs, toasts, status changes) and a human visual dark-theme review incl. hover, focus and disabled states |
| 30 | Loading/empty/error states, no dead buttons | MET | states.spec (16 screens incl. retry and recovery), empty-states.spec (9 lists), buttons-motion.spec (24 screens) |
| 31 | Gated features | MET | gated-features.spec (UI) + API tests |
| 32 | Support internal notes / attachments | MET | engagement |
| 33 | Regression + traceability | MET | results above; FEATURE_MATRIX updated |


## Phase 2 final review findings (2026-11-28, D-036; nothing fixed yet)

Confirmed = re-read in the code by the implementer; reported = reviewer finding not independently re-checked.

| ID | Severity | Finding | Evidence | Proposed correction |
|---|---|---|---|---|
| R-1 | High (functional) | An ASSIGNED private-campaign invitation gives the creator no way in from the web: the notification has no link, the email links to /login, there is no invitations list, private campaigns are not in discovery | confirmed: invitations.ts notify data (campaignId, slug); engagement-screens.tsx notification list renders title/body only | Link `campaign_invitation` notifications to /creator/campaigns/:id; e2e for the assigned flow |
| R-2 | Medium (privacy) | GET /organizations/:id/activity names creators by their private account name (`user.displayName`), against D-032 F2/F3; creator rows (join, leave, invitation used/declined, application) carry the brand's organizationId | confirmed: creators/organizations.ts listActivity; marketplace/joining.ts, applications.ts audit calls | Use the public profile name/handle for creator actors; regression test |
| R-3 | Medium (honesty) | The referrals screen says sign-ups are attributed, but no web flow calls POST /referrals/claim or reads `?ref=` | confirmed: no caller in apps/web; engagement-screens.tsx copy | Claim after registration when `ref` is present, or change the copy |
| R-4 | Medium | REJECTED campaigns show "Submit for review", which the API refuses (submitForReview requires DRAFT; only a builder save moves REJECTED to DRAFT) | confirmed: builder.tsx isDraft; service.ts submitForReview | Save (C20) before submit, or hide until edited |
| R-5 | Medium | A deactivated category the creator picked blocks every preferences save (web resends it, API rejects inactive slugs) | confirmed: creator/preferences.tsx, creators/profile.ts | Drop inactive slugs on save, or show them for removal |
| R-6 | Medium (race) | A requester reply can reopen a CLOSED ticket or overwrite ESCALATED: unlocked read, then an update guarded by id only | confirmed: engagement/support.ts requester reply | Guard the update on version/status or lock the row; test |
| R-7 | Medium-low | Invitation transitions without audit (worker expiry, revoke on leaving PRIVATE, expiry sweep on create) and without outbox (use, decline, revoke), against STATE_MACHINES §0 | confirmed: worker campaign-jobs.ts invitation expiry; reported: the other paths | Add audit and outbox rows; tests |
| R-8 | Low-medium | Deadline auto-close (C10/C11) writes only an outbox topic nothing consumes; members get no `campaign_ending` | confirmed: worker relay handles `email.*` only | Notify members in the job like the manual close |
| R-9 | Low | Non-numeric money strings ("abc", "1.5") make Zod throw inside the refine: PATCH /campaigns/:id answers 500, not 400 (D-032 F7) | confirmed by running the schemas | Guard `positiveMoney` like `moneyStringSchema`; test |
| R-10 | Low (a11y) | Dark primary-button hover text 3.77:1; danger text on muted surfaces 4.21:1 dark, 4.41:1 light | computed from tokens.css | See D-036 (needs design sign-off) |

**Policy decisions needed (no code change proposed without a decision):**
- P-1: the staff support queue (`admin:support:tickets`) goes to support agent, platform admin and super admin, and shows unmasked requester emails. PERMISSIONS_MATRIX §4.2 grants support tickets to support agent, risk reviewer and super admin (not platform admin) and masked PII for support. Confirmed.
- P-2: a brand reviewer who is also a creator can accept their own application (no `creatorId !== caller` check); latent while joins need a platform connection. Reported.
- P-3: `SANDBOX_PLATFORM_CONNECTIONS_ENABLED` and `UPLOADS_DEV_SCAN_AUTOCLEAN` are refused only in production, but D-023 and D-025 say local/test only (staging could mark uploads clean unscanned). Confirmed.
- P-4: former staff (role revoked, or now an org member) appear by name for their past admin actions in brand feeds. Confirmed.
- P-5: `brand_member` holds `submission:read` (PERMISSIONS_MATRIX §4.1 denies it); unused until Phase 3 submissions. Reported.
- P-6: the automatic C4 step (approve → FUNDING_REQUIRED) is audited with actorType `system` and the reviewer's user id. Reported.
- P-7: STATE_MACHINES §0 promises a DB trigger re-checking (from, to) pairs and lists PENDING_REVIEW → FUNDING_REQUIRED nowhere, while the code table allows it; no such trigger exists. Reported.

**Lower findings (reported; for the backlog):** admin support queue shows only the 50 oldest tickets; notifications and the requester's tickets stop at 50; staff can type replies on CLOSED tickets; "Review applications" shown to roles the API refuses; the simulated-funding button appears where the route is off; invitation status filter disagrees with the Expired badge; saved-campaign count disagrees with its list; OpenAPI JoinBlocked says `details.reason` is always present (APPLICATION_REQUIRED has none); `?ticket=` goes into API paths unencoded (no exploitable target found); stale marketing copy (withdrawals, "phase 2"); analysts and agencies see an empty status history (snapshots hidden); LINK-invitation decline writes an audit row on every call; apply/withdraw loops notify reviewers without a rate limit; GET /organizations/:id/campaigns does not check its cursor belongs to the org; featured-placement reasons visible to owners in feed snapshots; losing creator status does not stop admission; invitation and ticket caps are check-then-insert; application expiry is never set; G-12 concurrent organization slug still 500 (REQ-30.04, lowered in 7b3138f with this reason); test name "C1..C11, C14" over-claims and one D-035 assertion only checks `after.status` is truthy.

**Reviewed with no issue:** authentication and CSRF, agency delegation, D-035 grants and budget redaction, campaign lifecycle guards (C1–C22), admin decision order (gate, permission, re-auth, reason before any write), files, idempotency, log redaction, migrations (additive), production refusals and money safety, web↔API paths/bodies/fields, OpenAPI request/response samples (except the JoinBlocked note), simulated labels, web security (no dangerouslySetInnerHTML, safe redirects, CSP connect-src 'self').

### Resolution of the final review (D-037, 2026-11-28)

| ID | Status | Evidence (all passing) |
|---|---|---|
| R-1 | Fixed | review-fixes-b.integration.test.ts (own pending ASSIGNED only; excludes revoked/expired/declined/accepted/deleted/non-joinable; accept removes it, others 404); worker notification-email test (email links /creator/invitations); e2e review-fixes.spec.ts 'R-1: assigned invitation: notification link, invitations list, accept, membership; others get 404' |
| R-2 | Fixed | review-fixes-a.integration.test.ts feed tests (profile name, else handle, else "Creator"; members by account name; outsiders 404) |
| R-3 | Fixed | e2e 'R-3: ?ref= survives sign-up and email verification, is claimed once, and is counted'; web unit lib/review-fixes.test.ts |
| R-4 | Fixed | review-fixes-b (asset add/remove moves REJECTED to DRAFT, submit then works; unedited REJECTED 409); e2e 'R-4: a REJECTED campaign shows the note and a disabled submit until a saved change' |
| R-5 | Fixed | review-fixes-a 'accepts stored inactive slugs, refuses new inactive or unknown ones, never drops silently'; e2e 'R-5: a deactivated stored category is kept, labelled, removable and not re-addable' |
| R-6 | Fixed | review-fixes-a: three deterministic races (row lock held, pg_stat_activity shows the waiting request, commit): requester reply vs close → 409, nothing written; staff reply vs close → 409; requester reply vs escalation keeps ESCALATED |
| R-7 | Fixed | review-fixes-b (create, LINK use, ASSIGNED accept, decline, revoke, revoke on leaving PRIVATE, create-time sweep: audit + outbox); worker: expiry writes one audit + one outbox per invitation, re-run writes nothing, concurrent runs expire each once |
| R-8 | Fixed | worker: notifies ACTIVE members once (not LEFT/REMOVED or non-members), honours preferences, nothing on a failed or rolled-back transition; database notify.integration.test.ts |
| R-9 | Fixed | contracts tests ('abc', '1.5', '-1', '0', '', int64 max and max+1, valid); review-fixes-a 'PATCH /campaigns/:id refuses non-integer budgets and CPM rates' (400, not 500) |
| R-10 | Fixed (design sign-off needed) | packages/ui tokens.test.ts contrast suite (every used pair, both themes; unused failing pairs enforced by source check); e2e 'R-10: dark primary button hover keeps at least 4.5:1 (computed style)' |
| P-1 | Resolved (§4.2) | review-fixes-a: reads by role, masking in queue and detail, mutations by role; e2e 'P-1: a risk reviewer reads the support queue read-only, with the masked email' |
| P-2 | Resolved (MS §11) | review-fixes-a: refused for the applicant, another reviewer decides |
| P-3 | Resolved (D-023, D-025) | config env tests for every APP_ENV; integrations local-only-gates.test.ts; review-fixes-a scanner and route guard |
| P-4 | Resolved (D-032) | review-fixes-a 'former platform staff stay "Platform team" on their admin rows (role revoked, or now a member)' |
| P-5 | Resolved (§4.1) | contracts and auth tests (role sets); no endpoint uses submission:read |
| P-6 | Resolved | review-fixes-b 'P-6/C22: approval invalidated by an asset change is a system row naming its initiator'; audit-transitions C4 assertion |
| P-7 | Resolved (MS §29, D-038) | migration 20261128104940_state_transition_triggers; database state-transitions.integration.test.ts (11: exhaustive pairs for campaigns, applications, invitations; C18; four lock races) and api state-transitions.integration.test.ts (4: lifecycle through the API, 409 mapping). Limits: `status_before_suspension` trusted; other machines application-enforced |

### Post-audit review findings F1–F4 (D-039, 2026-12-01; fixed in `34d72c2`)

| ID | Status | Root cause | Evidence (tests failed before the fix, pass now) |
|---|---|---|---|
| F1 | VERIFIED | Staff id returned in feed metadata (`initiatedByUserId`) | apps/api review-fixes-c.integration.test.ts (8): C4 after an approval shows "Platform team" and the reviewer id appears nowhere in either feed; audit row unchanged; brand-initiated system rows name the brand member; reviewer who later joins or loses the role stays unidentifiable; staff ids in snapshots are null. Before: 7 of 8 failed |
| F2 | VERIFIED | Invitation announced before the campaign was joinable | apps/api review-fixes-d.integration.test.ts (9), worker campaign-jobs tests, database notify tests: no notice in DRAFT, PENDING_REVIEW, APPROVED, FUNDING_REQUIRED, SCHEDULED or PAUSED; exactly one at activation, resume or reinstate; never for revoked, expired or declined; others still 404. Before: 9 of 9 failed |
| F3 | VERIFIED | Non-UTC database session shifted every instant written through Prisma | timezone.integration.test.ts in database (24), api (12) and worker (6) on UTC, Asia/Kolkata and America/New_York: session is UTC on every pooled connection; instants round-trip across DST changes; expiry at ±1 ms; discovery windows, link-invitation expiry and email retry timing correct. Before: 16, 8 and 4 failed |
| F4 | VERIFIED | Per-member notices inside a 5 s transaction; no per-campaign isolation | database notify tests (batch sizes 499, 500, 501, 1,001; preferences; rollback), worker tests (5,001 members closed in under 5 s; re-run and concurrent runs add nothing; a failing campaign or application does not stop the others and succeeds on the next run). Before: 9 and 6 failed |

Open from the same review (decisions or backlog): see DECISIONS D-039 (lower findings, dependency advisory, database move, job queue).

## Session log

### Session 1 — 2026-11-27 (setup)
Inspected repo (only `docs/source/`). Read full spec and prompt; verified PDF vs MD (D-002). Copied spec files to `docs/` (D-001). Created DECISIONS, ARCHITECTURE, FEATURE_MATRIX, DEVELOPMENT_PROGRESS, SESSION_HANDOFF.

### Session 1b — 2026-11-27 (setup audit)
Word-level spec/PDF comparison: complete. Found 2 count mistakes in my own docs.

### Session 1c — 2026-11-27 (approved setup tasks)
`git init -b main`, `.gitignore`, `.gitattributes` (D-014), counts fixed, D-003..D-011 accepted, secret review, hashes verified. Commit `d5ef529`.

### Session 2 — 2026-11-27 (Phase 1)
User approved Phase 1; answered: clear npm cache + Temp (D-018), portable Postgres without Docker (D-015), CLIPX placeholder wordmark (D-017).
1. Environment: node 22.18.0, npm 11.5.2, corepack 0.33.0, git 2.38.1, python 3.13. Missing: pnpm (now corepack 10.34.9 in user dir), Docker, Postgres, Redis, WSL, make. Virtualization disabled; shell not admin. Disk 7.5 → 12 GB after cleanup → ~4.7 GB after installs.
2. Branch `feat/clipx-foundation`.
3. Planning docs (REQ-03.03..17) written by helper agents, checked for conflicts, committed (`afe5274`); DB doc reconciled with the implementation (§13a).
4. Commits in order: `993c7fd` root + shared packages · `4dcfacb` database · `d3a378c` API · `6e11d3c`/`4584614` worker · `b7be957` web + UI · `afe5274` planning docs · `4495c8c` CI/README/format · final docs commit.
5. Bugs found and fixed during testing: rate-limit IPv6 key bypass (ERR_ERL_KEY_GEN_IPV6), destructive button contrast 3.76:1 on dark, inline links not underlined (axe link-in-text-block), server→client icon serialization crash in shells, tsup bundling native argon2, worker build flags, Vitest collecting Playwright specs.

### Session 3 — 2026-11-27 (Phase 1 closure review; no Phase 2 work)
1. Recovered state: clean tree, `feat/clipx-foundation` 10 ahead of `main` (`d5ef529`), hashes unchanged.
2. Re-ran everything uncached: Phase 1 figures confirmed (43/43, 77 + 19 tests). First `pnpm audit`: 1 high.
3. Live probes found: client IP spoofable / collapsed behind the Next proxy (G-01); 500s on malformed ids and long X-Forwarded-For.
4. Independent code review (separate agent, 18 findings) + matrix audit (11 mismatches M-1..M-11).
5. Fixed with tests (F-1..F-17): logout after access expiry, open redirect, owner-removal race, token leakage in logs and outbox, config fail-open, rate-limit key normalisation, reset-link reuse, javascript: URLs, malformed-input 500s, worker lease safety, WCAG 2.5.3, hex tokens; built password-change UI and `/creator/settings/security`; added e2e for reset, change, invitation.
6. OPENAPI.yaml aligned to code (YAML valid, 467 refs resolve). Phase 2 scope proposal written (`PHASE2_SCOPE_PROPOSAL.md`).
7. Matrix re-checked: overclaimed rows downgraded (REQ-05.04, 08.01, 31.09), newly verified rows upgraded.

### Session 4 — 2026-11-27 (Phase 2, part 1)
User approved Phase 2 and decided D-019 (with conditions), D-020, D-021, dark theme (provisional), sandbox funding, platform stub, DB-polled jobs, storage gate, admin approvals gate, 8-step builder, no fees, switch naming. Recorded as D-019..D-031.
1. Git: verified state, `main` fast-forwarded (`--ff-only` equivalent) to `a5284cd`, tag `phase-1`, branch `feat/clipx-marketplace`.
2. `6fe4e33` security: TRUST_PROXY + production gate, approved rate limits, per-(email, IP) login throttling (no lockout), 10 s refresh grace, 12 h admin sessions + re-auth, terms acceptance stored, invite caps, email-name sanitising, outbox retention job, flags single source, `effect` override (audit clean).
3. `6d6f1a4` schema: 23 Phase 2 tables + reviewed constraints/triggers; 16 categories seeded.
4. `b606fde`/`e8306aa` foundations: contracts (transitions, builder, reward rules), integrations (funding gate, platform check, storage/scan), access rules, notify(), uploads, test harness, router stubs.
5. `2726857` D-031; `a8b4321` UI controls + shell (collapsed sidebar, mobile tab bar, agency area).
6. API workstreams A (campaigns/admin/jobs/dev seed), B (discovery/joining/applications/invitations/bookmarks/featured/categories/sandbox connections), C (creators/onboarding/dashboards/org brands/agency/lists), D (notifications/support/referrals/leaderboard) running in agent worktrees under `.claude/worktrees/` (git-ignored); to be reviewed and merged.
7. Disk: 2.3 GB free after the worktree installs — no new installs (Storybook) until worktrees are removed.

### Session 4b — 2026-11-27 (Phase 2, part 2: merge, web, verification)
1. Merged API workstreams A-D (`f5dcf2f`, `fd3fdd9`, `9331efc`, `9d70e65`) after review; integration fixes: notify() dedupe across channels (`7f592d5`), invitation-token log redaction (`e934a0a`), org campaign list and agency relationship list endpoints, API error details kept in the web client.
2. Web screens (`c1584d8`, `adf032e`, `f36760e`, `922da05`, `4df3c89`): discover, campaign detail, onboarding, creator area, brand dashboard/brands/lists/applications, 8-step builder, agency area, admin campaigns/featured/categories/support, notifications, support, referrals, leaderboard.
3. Storybook 10 in `packages/ui` (`08b8ca9`, D-020).
4. E2E (`175f456`, `ca91217`): every Phase 2 screen at 9 widths + axe WCAG 2.2 AA light and dark; creator journey and applicant review. Fixed a real ARIA defect (unread dot used aria-label on a span).
5. Independent security review (read-only agent, 14 findings, none high). Fixed with tests in `eef10ba`: F1-F4, F6-F11, F14 (see D-032). F5, F12, F13 left for the user.
6. Found and fixed my own Phase 1 error: commit `a5284cd` had removed all 444 rows from FEATURE_MATRIX.md (the `phase-1` tag carries the damaged file). Rows restored from `2a33d95` and re-classified (`7b3138f`).
7. Docs: D-032, ARCHITECTURE §1, matrix follow-up table, this file, SESSION_HANDOFF.
8. Acceptance-criteria audit (read-only agent): 9 MET / 24 PARTIAL at first. Closed gaps with tests (`35087f4`, agent-written, test-only), a production boot check refusing simulated data (`b13b5c6`), remaining-route 9-width/axe sweeps incl. dark for agency/admin, loading/error state e2e, and a gated agency fee-tier route (`295c516`). Now 22 MET / 11 PARTIAL.
9. Disk: **1.5 GB free** (down from 2.3 GB). No installs or cache clearing done.

### Session 5 — 2026-11-28 (Phase 2 closure audit; no Phase 3 work)
1. Verified state: clean tree on `feat/clipx-marketplace` at `2f424c6`; disk 7.1 GB free at start.
2. F5, F12, F13 implemented and tested (`25b51f8`, D-033): asset lock and post-approval re-review (C22), random slug suffix with identical 404s, brand If-Match + VERSION_CONFLICT.
3. Phase 1 checkpoint repaired without rewriting history: branch `checkpoint/phase-1-corrected`, tag `phase-1-corrected` (`2898245`), 444 rows, counts equal the closure record. Root cause: `re.S` in the closure script's summary regex.
4. OpenAPI completed for every implemented route + drift test (`f43a561`); stale Phase 1 auth rate-limit text corrected.
5. Criteria gaps closed with parallel agents and integrated: role matrix/isolation/builder/audit (`8508ca8`), browser journeys, keyboard, 44 px, states, gated UI, recommendation gating (`9e16b8c`), dead buttons and reduced motion (`863de13`), empty states (`0c53bba`).
6. Defects found and fixed: WIN1252 test databases (Hindi text → 500), invitation and funding audit rows without from/to, Dialog focus trap, sub-44 px targets, disabled pagination without a reason.
7. Docs: D-033, D-034, STATE_MACHINES C22, PERMISSIONS_MATRIX §8, DEPLOYMENT (UTF-8, boot refusals), ARCHITECTURE, FEATURE_MATRIX, this file, SESSION_HANDOFF.

### Session 6 — 2026-11-28 (Phase 2 final decisions; no Phase 3 work)
1. Verified state: clean tree on `feat/clipx-marketplace` at `0dc6c76`; `main` = `phase-1` = `a5284cd`; `phase-1-corrected` = `2898245`; disk 6.2 GB free at start, 17 GB at the end (not caused by this work).
2. Decision 1: `analytics:read` now guards campaign budget, pricing estimate, analytics, budget history, activity and export and the organization dashboard and activity; budget figures hidden from other organization roles in detail, list and rule snapshots unless the campaign is public.
3. Decision 2: `admin:campaigns:suspend` for risk_reviewer, platform_admin and super_admin; suspend-only holders list and open only suspendable or suspended campaigns.
4. Decision 3: required trimmed reason on every Phase 2 admin state change, stored in audit `metadata.reason`; refused attempts write nothing.
5. Decision 4: local dev database preserved and fingerprinted read-only before and after (identical); e2e ran against a throwaway UTF-8 cluster; `db:start` warning no longer advises deletion.
6. Decision 5: no merge, push, rebase, tag or history change.
7. UI updated by a delegated agent and reviewed; out-of-scope support-ticket assign buttons it added were removed. OpenAPI updated by a delegated agent and re-validated.
8. Docs: D-035, PERMISSIONS_MATRIX §8, FEATURE_MATRIX (row notes; counts unchanged), this file, SESSION_HANDOFF.

### Session 7 — 2026-11-28 (Phase 2 final review; no code change, no merge, no Phase 3)
1. Verified Git state against the reported one (branch, HEAD `cdccbad`, tags, `main` = merge base `a5284cd`, no remote, clean tree); Phase 1 matrix history checked from file contents (D-036).
2. Independent review of the 267-file Phase 2 diff by three read-only reviewers; findings re-checked in the code and recorded above (R-1..R-10, P-1..P-7).
3. Re-ran cheap checks: OpenAPI drift 4/4, 269 operations, 1,790 $refs, no problems; format:check pass; source hashes unchanged; immutable spec files unchanged main..HEAD; no generated files, secrets, provider SDKs or outbound calls in the diff. Confirmed from logs: 43/43 turbo, 482 unit/integration, 64 e2e; no tracked code file changed after the logged run started.
4. Local dev database: not running at review time (stopped outside this session); no file in `.local/pg` changed after the last identical fingerprint (06:58); not started, seeded or modified.
5. Accessibility: computed contrast check (two failures); no screen reader available to operate. Funding placeholders re-verified (D-036).
6. Merge plan prepared, not executed; awaiting the user's approval.

### Session 8 — 2026-11-28 (Phase 2 corrective batch; no merge, no Phase 3)
1. Verified state (`457c89d`, clean, refs unchanged). Implemented R-1..R-10 and P-1..P-6 with three parallel agents on disjoint files, reviewed their diffs, removed nothing of the user's; P-7 recorded as an open decision (D-037).
2. Each fix has a regression test that failed on the previous code (recorded by the agents) and passes now.
3. Follow-ups by the implementer: D-035 support test moved to a support agent (P-1); `audit()` keeps an explicit null actor (P-6); stale contract comment; e2e helper reports HTTP statuses.
4. OpenAPI updated (270 operations); STATE_MACHINES (§0 trigger status, C4, C10, C20, new §7a campaign invitations), PERMISSIONS_MATRIX §8, DEPLOYMENT, BACKGROUND_JOBS, `.env.example`.
5. Results above; local dev database untouched; browser tests only on a throwaway UTF-8 cluster.

### Session 9 — 2026-11-28 (post-backup audit; no merge, no push, no Phase 3)
1. Verified local and remote refs equal (4 branches, 2 tags, tag objects unchanged); no force-push or history rewrite (reflog linear).
2. GitHub Actions: three first runs failed in setup; causes found from the logs and fixed locally (turbo `^generate`; Linux embedded-postgres install allowed). Not re-verified on GitHub (push needs approval).
3. P-7 resolved from MS §29, DATABASE_SCHEMA and STATE_MACHINES §0: transition triggers for the three Phase 2 machines, with exhaustive and concurrency tests (D-038).
4. Browser failure reassessed: HTTP 429 from the per-IP login limit, reproduced; `pnpm test:e2e` now runs two shards with fresh servers; limits unchanged.
5. Corrective batch re-verified item by item against code and the tests executed in this session's pipeline.

### Session 10 — 2026-11-28 to 2026-12-01 (push, CI, pre-merge remediation; no merge, no tag, no Phase 3)
1. `c6235cd` pushed with approval; GitHub CI green on it (https://github.com/BySanjayy/CLIPX/actions/runs/46142451024).
2. Merge-review preparation: independent review of the post-D-036 code found F1–F4; local database and job-queue investigations (read-only).
3. Final session: F1–F4 fixed test-first by two agents on disjoint files and reviewed; follow-ups by the implementer (worker logger wired into the jobs; API pause/resume/close use the fan-out transaction limit; OpenAPI, STATE_MACHINES, BACKGROUND_JOBS).
4. Database move rehearsed end to end on disposable copies (`scripts/copy-db-data.mjs`); the real database was never started.
5. Queue decision documented with options; nothing installed. Dependency audit found a new critical advisory in development tooling; not fixed (decision).
6. Docs: D-039, this file, FEATURE_MATRIX, SESSION_HANDOFF, new SESSION_RECOVERY.

## Blockers and open items
| # | Item | Needs |
|---|---|---|
| B-2 | Screen recording + research doc (D-008) | Acknowledged; REFERENCE_ANALYSIS is DS-only |
| B-4 | External accounts: Google OAuth, Meta, Razorpay/RazorpayX sandbox, AWS, Sentry, SMS/OTP, KYC | Phases 3–4 (Google OAuth optional earlier) |
| B-5 | Legal/tax: GST/TDS, fund flow, legal page text, "escrow" wording | Qualified professionals |
| B-7 | Design sign-off for the D-037 colour values; review of the D-035/D-037/D-039 implementer choices; acceptance of criterion 29 and the eight not-started Phase 2 rows as tracked gaps; then the separate merge review (plan in D-036) and `phase-2` tag | User |
| B-8 | No Docker / Redis on dev machine; disk **5.8 GB free** (2026-11-28) | User (BIOS virtualization + Docker Desktop) |
| B-10 | Local dev database `.local/pg` is WIN1252, `Asia/Calcutta`, 3 of 4 migrations, preserved and never started since 2026-11-28. Move to UTF-8: rehearsed procedure in DEPLOYMENT.md; needs approval and the choice copy-data or start-empty (D-039) | User |
| B-12 | Job queue for Phase 3: MS §40 requires BullMQ + Redis; options A–D in BACKGROUND_JOBS.md §5.2 (D-039) | User |
| B-13 | Critical advisory in `cross-spawn` (development tooling); one-line override proposed, not applied (D-039) | User |
| B-14 | The GitHub repository is public (created private; changed 2026-11-28 14:44 UTC outside these sessions): confirm or set back to private | User |
| B-11 | Manual screen-reader pass of journeys 1-3 and manual dark-theme contrast review | User or an accessibility reviewer |
| B-9 | CI is green on `feat/clipx-marketplace`; `main` and `feat/clipx-foundation` stay red until Phase 2 is merged (their commit lacks the CI fixes) | Resolved for the feature branch; merge decides the rest |

## Known defects / limitations
Open: critical `cross-spawn` advisory in development tooling (D-039); staff acting as a creator can still be matched through entity ids in feeds (D-039 F1 limit); invitations created long before launch can expire unannounced; existing local data has timestamps written under a non-UTC session; the lower review findings listed in D-036 and D-039; CSP `'unsafe-inline'`; in-memory rate limits (Redis before multiple instances); admin 2FA (production gate for approvals); client-IP topology to verify before production; legal texts unpublished; uploads local-only (no S3, presigned URLs or real scanner); Storybook dev-only audit advisories; local dev DB WIN1252; the e2e suite runs as two shards because one process reaches the per-IP login limit (D-038); each shard must stay under 100 logins per 15 minutes and 60 verifications per hour; e2e writes to whatever `DATABASE_URL` points at (the local dev database by default).

## Exact next action
**Stop.** The D-039 final report has been delivered and the work is pushed. Read `docs/SESSION_RECOVERY.md` first. Wait for the user's decisions (dependency advisory, database move, job queue, colours and choices) and a separate merge review. Do not merge, tag, start or change the local database, or start Phase 3 without explicit approval.
