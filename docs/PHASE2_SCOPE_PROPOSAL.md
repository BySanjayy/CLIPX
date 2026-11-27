# CLIPX - Phase 2 Scope (APPROVED 2026-11-27 with the safeguards in DECISIONS.md D-019..D-030)

> **Approved by the user on 2026-11-27.** Where this document says [P] or "decision", the decisions in DECISIONS.md D-019..D-030 now apply (e.g. sandbox endpoint `POST /campaigns/:id/sandbox-funding`, table `sandbox_funding_records`, flag names per D-029, no fee values seeded per D-028, database-polled jobs per D-024). Drafted 2026-11-27 during the Phase 1 closure review (see `docs/PHASE2_READINESS.md`). Reviewed by the lead agent; nothing here is implemented or approved. Update after closure review: X20 is partly resolved (Phase 1 axe checks now include the WCAG 2.2 AA rule set); the Phase 1 org-brand endpoints (REQ-34.03) remain NOT_STARTED and are carried into workstream (e).

**Status:** proposal for user review. Phase 2 has not been approved (SESSION_HANDOFF §1, DEVELOPMENT_PROGRESS). Nothing here is implemented.
**Basis:** EP §4 Phase 2 + §8; D-003 (Phase 2 = MS §53 Phase 2 + non-money parts of MS §53 Phase 7 items; money parts FEATURE_GATED until Phase 3/4); D-005 (MS §9 routes win); D-013 (fees test-only). 102 FEATURE_MATRIX rows have `2` in Ph (all NOT_STARTED).
**Refs:** `MS §N` master spec, `DS` embedded design spec, `EP` execution prompt, `REQ-xx.yy` feature matrix, `BR-` BUSINESS_RULES, `C#`/`A#` STATE_MACHINES transitions. "[P]" = proposal, needs approval. API paths are relative to `/api/v1`.

**Phase 1 baseline to reuse (ARCHITECTURE §1, schema.prisma):** auth/sessions/CSRF, RBAC `can()`, orgs + members + invitations, `organizations.type`, minimal `creator_profiles` (user_id, handle), `organization_brands` (no endpoints yet: REQ-34.03 NOT_STARTED), `agency_clients` (status varchar, no scope column), `audit_logs` (append-only), `outbox_events` + worker email relay, `idempotency_records`, `feature_flags`, `platform_settings` (versioned, `is_test_only`). No Redis/BullMQ, no S3/MinIO, no `files` table locally (D-015).

---

## 1. Workstreams

### (a) Discover and campaign detail pages (public + creator)
- **REQ:** 09.P02, 09.P03, 09.C02, 09.C03 (detail view), 10.05, 10.06, 10.07, 10.08, 10.09 (decision), 10.10, 10.11, 10.12, 10.13, 35.01 (list/get/by-slug), 35.03 (rules, assets GET), 33.03, 09.D11 (`/admin/categories`).
- **Routes:** `/discover`, `/campaigns/[slug]`, `/creator/discover`, `/creator/campaigns/[id]`, `/admin/categories`.
- **API (MS §35, §33):** `GET /campaigns` (search, platform, rewardModel, contentType, minBudgetMinor, sort, limit, cursor), `GET /campaigns/:id`, `GET /campaigns/by-slug/:slug`, `GET /campaigns/:id/rules`, `GET /campaigns/:id/assets`, `POST /content/estimate` (hypothetical, labelled, BR-1407). Category list/admin endpoints: not in MS §30-§38 - decision needed.
- **Data:** `campaign_categories` (16 MS §10.2 defaults, admin-configurable; DECISION-DB-10 lookup vs join table); discovery partial index + cursor with unique tie-breaker (MS §35); full-text strategy (pg_trgm vs tsvector) decision.
- **Rules:** card/detail stats computed by backend only (MS §10.3). Values that need Phase 3 data (rewarded amount, committed budget, remaining capacity, "Most rewarded" sort) are returned as `null` + availability status and rendered as "not available yet", never as invented zeros (REQ-10.03, MS §10.3). Simulated funded budgets carry the label in §2. Private and pre-activation campaigns never resolve publicly (MS §16, §17; BR-218). Primary action Join/Apply/Submit derives from backend eligibility + membership + status (REQ-10.13); "Submit" stays disabled-with-explanation until Phase 3. "Report campaign action" (MS §10.4): no endpoint in MS - [P] creates a support ticket (workstream f).
- **OUT:** AI search bar (REQ-10.09, LLM vs rule-based undecided); "Most rewarded" sort and committed/rewarded figures (Phase 3 rewards); real fee/net figures (D-013: test settings only, labelled).

### (b) Campaign creation and editing, state machine, rule versions, drafts
- **REQ:** 09.B02, 08.03, 08.05, 15.01-15.10, 16.01, 16.02, 16.03, 16.04, 16.08, 23.04 (breakdown display only), 29.04, 35.01 (create/patch/delete), 35.02, 35.03 (rule-versions, assets POST/DELETE), 35.04 (creators, activity, export; analytics/budget partial), 35.07, 38.02, 09.D03, 44.08 (duplication, templates), 45.03, 46.04 (disclosure + content-rights fields; legal text BLOCKED), 40.02 (P2 queues).
- **Routes:** `/brand/campaigns`, `/brand/campaigns/new`, `/brand/campaigns/[id]`, `/brand/campaigns/[id]/edit`, `/admin/campaigns`.
- **API (MS §35, §38):** `POST /campaigns`, `PATCH /campaigns/:id`, `DELETE /campaigns/:id` (eligible drafts only), `POST /campaigns/:id/submit-for-review | publish | schedule | pause | resume | close-submissions | end | cancel | archive | duplicate`, `GET /campaigns/:id/rule-versions`, `POST /campaigns/:id/assets`, `DELETE /campaigns/:id/assets/:assetId`, `GET /campaigns/:id/creators | activity | export`, `GET /admin/campaigns`, `POST /admin/campaigns/:id/approve | reject | suspend`.
- **New tables:** `campaigns`, `campaign_rule_versions` (IMM, trigger-blocked UPDATE/DELETE), `campaign_requirements`, `campaign_platforms`, `campaign_assets`, `files` (implied, MS §45), `legal_acceptances` (implied; DECISION-DB-05; also fixes unpersisted signup terms), `campaign_templates` (implied, MS §44), `campaign_budgets` with **requested budget only** [P] (ledger-derived columns added in Phase 3, see §2).
- **State machine:** STATE_MACHINES §1 with spec state names. In Phase 2: C1-C11, C14, C15, C17, C20, C21; C4/C6 funding guard via the §2 funding gate. C12/C13 (SETTLING/COMPLETED) and C16/C19 (cancel with obligations) depend on Phase 3 obligations - ship or defer: decision. Every transition: explicit action endpoint, `expectedVersion` (409 `CAMPAIGN_VERSION_CONFLICT`), audit row, outbox event (MS §16, BR-217).
- **Builder:** 8 MS §15 steps, backend autosave (PATCH with version), resume drafts, single reward model enforced (BR-202), visibility PUBLIC/APPLICATION_ONLY/PRIVATE (BR-203), step 5 live estimate from a backend endpoint (name not in MS - decision), taxes shown as "calculated separately" (MS §23 example), step 8 acceptances persisted. Publish creates immutable rule version (BR-208).
- **Jobs:** `campaign-scheduling` (C7, idempotent, REQ-16.04), `campaign-expiration` (C10/C11; application/invite expiry), `report-generation` (CSV, REQ-14.04) - runtime decision (Redis absent, D-015).
- **OUT:** `POST /campaigns/:id/funding/quote | funding/order | topups/quote | topups/order` (REQ-35.05, Phase 4), `budget-history` + `campaign_budget_events` (Phase 3 ledger), `/brand/campaigns/[id]/analytics | submissions | billing` (Phase 3/4), refunds on cancel (Phase 4), retainer agreements (Phase 3).

### (c) Joining, applications, invitations, bookmarks
- **REQ:** 17.01-17.05, 35.06, 36.01, 32.02, 09.C03, 09.C04, 09.B05, DS.08.
- **Routes:** `/creator/campaigns`, `/creator/campaigns/[id]`, `/creator/applications`, `/brand/campaigns/[id]/creators`, `/brand/campaigns/[id]/applications`; private-invite landing route: decision (USER_FLOWS F2 reuses `/invite/[token]`, which is the org-invite route).
- **API (MS §35, §36, §32):** `POST /campaigns/:id/join`, `POST /campaigns/:id/leave`, `GET /campaigns/:id/membership`, `POST /campaigns/:id/applications`, `GET /campaigns/:id/applications`, `GET /applications/:id`, `POST /applications/:id/accept | decline | withdraw`, `GET /creators/me/bookmarks`, `POST|DELETE /creators/me/bookmarks/:campaignId`. Campaign invitation create/list/revoke/accept: **no endpoints in MS** (table exists in MS §29) - decision.
- **New tables:** `campaign_members` (UNIQUE campaign_id+creator_id, `accepted_rule_version_id`, BR-302/307), `campaign_applications` (one PENDING per creator per campaign, BR-304 [P]), `campaign_invitations` (LINK/ASSIGNED, token hash, expiry, max uses), `campaign_bookmarks`.
- **State machines:** application A1-A5 (spec states); membership ACTIVE/LEFT/REMOVED (proposed, §7); invitation PENDING/ACCEPTED/DECLINED/REVOKED/EXPIRED (proposed, §10).
- **Join checks (MS §17):** campaign status, creator status, platform connection (§3 below), duplicate membership (`ALREADY_JOINED`), geography, content eligibility, creator capacity, availability; each fails with a specific code (`CREATOR_NOT_ELIGIBLE`, `APPLICATION_REQUIRED`, `CAMPAIGN_NOT_ACTIVE`, `SOCIAL_ACCOUNT_NOT_CONNECTED`). "Content eligibility" and "creator capacity" semantics: not specified - decision.
- **OUT:** content submission (`/campaigns/:id/submissions`, REQ-36.02+, Phase 3); retainer onboarding at join (Phase 3).

### (d) Creator onboarding, profile, dashboard
- **REQ:** 09.A06, 12.01, 12.02, 12.04, 12.05, 12.07 (policy decision), 09.C01, 09.C11, 09.C15, 13.03 (non-financial sections), 13.04, 32.01, 32.03, 44.04, 44.07, DS.04 (partial), DS.05 (decision).
- **Routes:** `/onboarding`, `/creator`, `/creator/profile`, `/creator/settings` (Profile / Accounts / Notifications tabs).
- **API (MS §32):** `GET|PATCH /creators/me`, `GET /creators/me/dashboard | campaigns | applications | recommendations`, `GET /creators/:id/public-profile`. `GET /creators/me/analytics | earnings | submissions` exist in Phase 2 only as explicit "not available until Phase 3" contracts [P] (or `FEATURE_DISABLED`) - decision.
- **Tables:** extend `creator_profiles` (display name, username - currently `handle` -, avatar file, bio, niches, languages, experience level, profile visibility, status, leaderboard opt-in); new `creator_preferences` (implied, MS §12 step 4).
- **Rules:** onboarding step 3 (social connect, REQ-12.03) skippable with "available later" until Phase 3; no KYC/bank to browse (BR-113); recommendations only from preferences + real availability (MS §12 step 5).
- **OUT:** financial overview (REQ-13.01) and performance overview (REQ-13.02) - Phase 3; earnings graph, recent transactions, settlement dates - Phase 3/4; DS "Lifetime earned + Withdraw" and "Balance" tile (Withdraw = Phase 4; MS §13 forbids a single spendable balance); KYC/payout settings (Phase 4).

### (e) Brand dashboard, organization brands, agency non-monetary workflows
- **REQ:** 09.B01, 09.B08, 09.B13 (settings), 14.02 (non-financial widgets), 14.03, 14.04, 34.03 (Phase 1 carry-over), 34.04, 34.05, 44.01, 44.03 (non-financial), 44.08 (verified brand program, saved creator lists, advanced reporting - non-paid parts), DS.06 (partial), 09.G01, 09.G02, 09.G04.
- **Routes:** `/brand`, `/brand/creators`, `/brand/settings`, `/brand/organizations` (add brands UI), `/agency`, `/agency/clients`, `/agency/clients/[id]`, `/agency/campaigns`, `/agency/analytics`, `/agency/reports`, `/agency/team`, `/agency/settings`.
- **API (MS §34):** `GET|POST /organizations/:id/brands`, `PATCH /organizations/:id/brands/:brandId`, `GET /organizations/:id/dashboard | analytics | activity`, `GET /agencies/:id/clients`, `POST /agencies/:id/client-invitations`, `GET /agencies/:id/reports | analytics`; team via existing Phase 1 member/invitation endpoints. Saved creator lists, agency verification request, agency directory: no MS endpoints - decision.
- **Tables:** extend `organization_brands` (status, logo file, soft delete), `agency_clients` (status enum INVITED/ACTIVE/ENDED/DECLINED [P], access scope, invited_by, accepted_at), `organizations.verification_status` [P]; new `saved_creator_lists`, `saved_creator_list_items`, `report_exports` (implied, DATABASE_SCHEMA §12.10).
- **Rules:** brand/agency dashboards in Phase 2 show only counts that exist (campaigns by status, pending applications, active creators, upcoming deadlines); spend/views/eCPM/fraud widgets render "available with tracking (Phase 3)" states, not hardcoded numbers (EP §4). Agency acts on client orgs only through the delegation model (decision; PERMISSIONS_MATRIX §2).
- **OUT:** REQ-14.01 financial metrics (Phase 3), payment activity (Phase 4), agency fee tiers REQ-44.02 (FEATURE_GATED, Phase 3), `/agency/billing` (Phase 4), managed services / subscriptions REQ-44.09 (Phase 4, gated), "Banned" creators tab needs a ban rule not in MS §16/§17 (decision).

### (f) Referrals, leaderboards, premium placements, support (non-monetary only)
- **REQ:** 09.P11, 44.05, 09.C13, 44.06, 44.08 (featured placement), 09.P15, 09.C14, 09.B13 (support), 09.D11 (`/admin/support`, `/admin/content`), 44.10, 08.21.
- **Routes:** `/leaderboard`, `/creator/referrals`, `/help`, `/help/[article]`, `/creator/support`, `/brand/support`, `/admin/support`, `/admin/content`.
- **API:** none of these features has endpoints in MS §30-§38 - all names: decision needed.
- **Tables:** `referrals` (link/code + attribution only), `featured_placements` (admin-curated, unpaid), `support_tickets`, `support_messages` (internal notes hidden from requester); help-content storage depends on CMS decision (PRD Q10).
- **Phase 2 builds:** referral link generation and attribution record; leaderboard opt-in toggle + page in GATED/empty state until a ranking metric with real data exists (metric not specified; data Phase 3); featured placement as admin-curated flag feeding Discover "Featured"; tickets: create, status, history, attachments, internal notes, escalation, copyright-report category, resolution history.
- **FEATURE_GATED (money):** referral rewards (BR-1406; flag `referrals.rewards` seeded OFF (D-029)), paid placements (flag `placements.paid`, OFF), subscriptions. Disputes (REQ-28.05) and appeals (REQ-36.05) stay Phase 4.

### (g) Notifications for these flows (MS §41; in Phase 2 per EP §4 "Notifications and user-facing workflow states"; FM REQ-41.01/41.03/41.04 Ph 2)
- **REQ:** 41.01 (in-app + email; SMS FEATURE_GATED), 41.02 (Phase 2 subset), 41.03, 41.04, 09.C12, 09.B13 (notifications).
- **Routes:** `/creator/notifications`, `/brand/notifications`. Agency has no notifications route in MS §9 - decision (bell menu only?).
- **API (MS §41):** `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `DELETE /notifications/:id`, `GET|PATCH /notification-preferences`.
- **Tables:** `notifications` (UNIQUE user_id+dedupe_key), `notification_preferences`, `notification_deliveries` (implied).
- **Types wired in Phase 2 (MS §41 names):** Welcome, New campaign recommendation, Campaign application received, Application accepted, Application declined, Campaign paused, Campaign ending, Support ticket update. Not in MS §41 but needed by Phase 2 flows: campaign approved/rejected (brand), private campaign invitation (creator), agency client invitation - decision whether to add types. "Campaign budget low" and "Campaign completed" wait for Phase 3 data.
- **Delivery:** transition writes `outbox_events` in the same tx; worker creates rows + email via existing relay; no private financial detail in email (BR-1405); unread count by polling [P] (interval not specified).

---

## 2. Sandbox campaign funding (design constraints)

**Problem:** MS §15 step 8 ("Do not publish an unfunded campaign") and MS §16 ("cannot activate without confirmed funding and required approval") vs real funding in Phase 4 (MS §25; D-003). Open as PRD Q6 / UF-1.

**Proposal [P]: funding gate port + non-production sandbox confirmation + labelled seeded test campaigns.**
1. **Port:** the campaign service never reads a "funded" column. Guards C4/C6 call `FundingGate.getStatus(campaignId)` -> `{ confirmed: boolean, source: 'SANDBOX' | 'LEDGER', simulated: boolean }`.
   - Production in Phase 2-3: `UnfundedGate` (always `confirmed=false`) -> campaigns stop at `FUNDING_REQUIRED` with `CAMPAIGN_NOT_FUNDED`.
   - Non-production: `SandboxFundingGate` reads `sandbox_funding_confirmations`.
   - Phase 4 (after Phase 3 ledger): `LedgerFundingGate` reads `campaign_budgets.confirmed_funding_minor`, posted only by ledger event E1 (FINANCIAL_LEDGER §4). No campaign-service change needed.
2. **Table `sandbox_funding_confirmations` [P]:** id, campaign_id, `simulated_reward_budget_minor` (copied from the draft's requested budget), currency, `is_simulated boolean NOT NULL CHECK (is_simulated)`, app_env, created_by, reason, created_at. Insert-only. Not referenced by any financial table, never read by ledger/reward code.
3. **Action:** brand owner/admin on step 8 (non-prod only) clicks "Simulate funding (test environment)". Endpoint name not in MS (`funding/quote` and `funding/order` are Phase 4 and imply stored quotes + provider orders) - decision. Idempotency-Key required [P]; audited (`campaign.sandbox_funding_confirmed`, metadata `simulated: true`).
4. **Seeded test campaigns:** dev/test seed (seed.ts already refuses production) creates a test brand and campaigns titled with a visible "[TEST]" marker. They move through the real domain service: real transitions, audit, rule versions; zero members, no invented creator counts. They serve Discover and E2E.

**Gating (names proposed, decision; see conflict X8 on flag naming):**
- Env `SANDBOX_FUNDING_ENABLED` (default false). `packages/config` superRefine rejects `true` when `APP_ENV=production`, mirroring the existing `REAL_MONEY_ENABLED` guard. It is also mutually exclusive with `REAL_MONEY_ENABLED`.
- Feature flag `sandbox.funding` (seeded OFF; D-029). The sandbox route is mounted only when env and flag are both on; otherwise 404.
- Startup assertion: production refuses to boot if `sandbox_funding_confirmations` has any row.
- No setting key is used, because no amounts are configured by it.

**Labelling and wording rules:**
- Every simulated amount shows a non-colour badge "Simulated - test only, no money moved". This covers card, detail, builder, dashboard, export (as a column) and email (simulated amounts are never emailed [P]).
- Non-prod builds show a persistent environment banner.
- Banned in UI/API/email copy: "escrow", "held funds", "segregated", "deposited", "secured funds", "wallet balance" for brand funding (MS §25, EP §9, REQ-DS.07). A copy-lint test enforces this.

**Ledger:** no ledger, payment, quote, order or `campaign_budget_events` rows/tables in Phase 2. Sandbox confirmations are never converted into ledger entries.

**Avoiding a later migration rewrite:**
- Campaign status enum = final MS §16 states.
- `campaign_budgets` holds only `requested_reward_budget_minor` in Phase 2. Ledger-derived columns plus the invariant CHECK are added additively in Phase 3 (migration rule M-4 allows expand-only).
- The sandbox table is isolated and dropped by a forward migration once a Phase 4 sandbox payment-provider adapter (MS §51) posts E1 through the real ledger in dev/test (MS §48 flow).

---

## 3. Mock creator platform-connection status (until Phase 3)

**Problem:** MS §17 join check "platform connection". Social adapters and the deterministic sandbox social adapter (REQ-18.10) are Phase 3. Open as PRD Q7 / UF-2.

**Proposal [P]:**
- **Port** `PlatformConnectionCheck.get(creatorId, platform)` -> `CONNECTED | NOT_CONNECTED | UNAVAILABLE` + `source`.
  - Production Phase 2: always `UNAVAILABLE`. Join fails closed with `SOCIAL_ACCOUNT_NOT_CONNECTED` and "Platform connection launches with social integrations". Production has no ACTIVE campaigns anyway (§2).
- **Dev/test stub table `sandbox_platform_connections`:** creator_user_id, platform (enabled platforms only; TikTok/Facebook/X disabled, REQ-18.04), status `SIMULATED_CONNECTED`, `is_simulated CHECK true`, created_at.
  - **No** handle, external id, avatar, scopes, follower or view counts are stored or shown (EP §9; REQ-18.07).
  - Created by a labelled "Simulate connection (test)" control (onboarding step 3 / settings Accounts tab) or by seed.
  - Gated by env `SANDBOX_PLATFORM_CONNECTIONS_ENABLED` + flag `sandbox.platform_connections` (D-029), with the same production refusal as §2.
- **Missing data never counts as passing:** if a campaign sets min followers or account eligibility (MS §15 step 4, BR-308), the check returns `UNAVAILABLE` -> `CREATOR_NOT_ELIGIBLE` (reason "account data unavailable"). Alternative (skip the check in non-prod): decision.
- **Membership trace:** `campaign_members` stores a join-check snapshot including `platformConnection.source='SANDBOX'`. Phase 3 can then require re-verification of those memberships (decision).
- **Phase 3:** replaced by `social_accounts` + REQ-18.10 adapter; stub table dropped by forward migration (dev/test rows only).

---

## 4. Phase 2 acceptance criteria (each = automated test unless marked MANUAL)

1. E2E creator journey: register -> verify -> onboarding (steps 1, 2, 4, 5; step 3 skipped) -> discover with filters -> detail -> join open campaign -> shown in `/creator/campaigns` -> bookmark/unbookmark -> apply to application-only campaign -> withdraw.
2. E2E brand journey: org + brand -> 8-step builder with autosave -> reload resumes identical draft -> submit-for-review -> admin approve -> simulated funding (labelled) -> schedule -> job activates -> visible on `/discover` -> pause/resume -> close-submissions.
3. Applicant review E2E: creator applies -> brand accepts (membership created atomically, A2) / declines -> creator sees state + notification.
4. Persistence: every builder field, application, membership, bookmark, ticket and preference is read back from PostgreSQL in integration tests (no client-only state).
5. Role matrix: every Phase 2 endpoint tested per PERMISSIONS_MATRIX role. Includes: analyst cannot change budget fields (MS §11), moderator cannot publish, creator cannot call brand endpoints, admin reviewer who belongs to the campaign org cannot approve (C2 [P]).
6. Tenant isolation / IDOR: for every `:id` route, a user of org A gets 404 on org B's campaigns, drafts, assets, applications, brands, exports, agency clients, tickets (D-019 non-member 404).
7. Agency scope: an agency sees only client orgs with an ACTIVE relationship; ending it revokes access on the next request.
8. Private campaigns: absent from `GET /campaigns` and search; by-slug/id/assets 404 for non-invited users; expired, revoked or over-used invitation rejected.
9. Visibility: DRAFT, PENDING_REVIEW, APPROVED, FUNDING_REQUIRED, REJECTED never appear publicly (other states: per decision X17).
10. Transition table test: every (from,to) pair of STATE_MACHINES §1 and §2; allowed pairs succeed, all others 409; no endpoint changes status via generic PATCH.
11. Activation guard: no path reaches SCHEDULED/ACTIVE without approval + funding gate `confirmed=true` + recorded step-8 acceptances; in production config the gate is always false.
12. Scheduling job idempotency: duplicate/concurrent runs yield one transition, one audit row, one outbox event.
13. Optimistic concurrency: stale `expectedVersion` -> 409 `CAMPAIGN_VERSION_CONFLICT`; two concurrent accepts of one application -> exactly one succeeds.
14. Rule versions: UPDATE/DELETE on `campaign_rule_versions` raises (DB test); publish creates version n+1; a member keeps `accepted_rule_version_id` after later edits.
15. Reward model exclusivity: payloads mixing two models' fields -> 422, nothing persisted (BR-202).
16. Money format: all amounts are paise decimal strings; min budget read from test setting; estimate computed server-side; UI never computes payable amounts (BR-006); test-only fee values carry a label.
17. Join checks: one failing test per MS §17 check with its error code; concurrent duplicate joins -> one membership (DB unique), others 409 `ALREADY_JOINED`.
18. Applications: only A1-A5 transitions; second PENDING application for same creator+campaign rejected.
19. Idempotency on mutations: replay with same key + payload returns the stored result; different payload -> 409 `IDEMPOTENCY_CONFLICT`. Covered: campaign create, duplicate, cancel, simulated funding, application create, client invitation, ticket create.
20. Audit: every lifecycle transition, admin decision, application decision, simulated funding, invitation and agency-client change writes `audit_logs` (actor, from, to, reason, requestId).
21. Notifications: each Phase 2 type fires once per event (dedupe_key replay test); preferences honoured; email goes through outbox relay; unread count correct after read/read-all/delete.
22. Sandbox guards: config rejects `SANDBOX_FUNDING_ENABLED` / `SANDBOX_PLATFORM_CONNECTIONS_ENABLED` in production (unit, like `env.test.ts`); routes 404 when off; production boot fails if sandbox rows exist.
23. Labelling: Playwright asserts the "Simulated" badge next to every simulated amount and connection; copy-lint finds no banned custody words.
24. No ledger: schema test asserts no ledger/payment/quote/order tables and no confirmed-funding column exist in Phase 2.
25. No fabricated data: Phase-3-dependent fields return `null` + status and the UI shows the unavailable state; sandbox connections store no handle/follower/view values.
26. Discover: filters survive reload via URL; cursor paging stable with tied sort keys; unknown params -> 400; count, skeleton, no-results, reset, mobile filter drawer.
27. Uploads: MIME/size/signature/filename validation; private assets reachable only via short-lived presigned URL; scan status recorded (provider: decision).
28. Responsive: every new Phase 2 screen at 320/375/390/480/768/1024/1280/1440/1920 with no horizontal overflow; sticky desktop summary and mobile bottom action on detail (REQ-10.12).
29. Accessibility: axe zero serious/critical on every new screen in light and dark themes at the MS §7 target (WCAG 2.2 AA); keyboard-only completion of builder, filters drawer, join, apply, ticket; dialog focus management; 44px targets; reduced motion. MANUAL: one recorded screen-reader pass of journeys 1-3.
30. States: every screen has loading, empty and error states; no button without action or explicit unavailable explanation (REQ-08.17).
31. Gated features (referral rewards, paid placement, agency fee tiers, SMS) return `FEATURE_DISABLED` and are hidden or labelled in UI.
32. Support: requester never receives internal notes (API test); attachments follow criterion 27.
33. Regression + traceability: all Phase 1 tests, lint, typecheck, build green with recorded results. MANUAL: each Phase 2 FEATURE_MATRIX row (agency and extended features individually) updated with status and evidence.

---

## 5. Decisions needed and conflicts found

**Conflicts between sources**

| # | Conflict | Refs |
|---|---|---|
| X1 | EP Phase 2 includes "Submission workflow foundations", but D-003/MS §53 put content submission in Phase 3; FM REQ-09.C05 says only "Foundations P2". Meaning of "foundations" undefined. | EP §4; MS §53; REQ-09.C05 |
| X2 | Funding required before publish/activation vs real funding in Phase 4 (§2). | MS §15, §16, §25; PRD Q6; UF-1 |
| X3 | Platform-connection join check vs social integrations in Phase 3 (§3). | MS §17; PRD Q7; UF-2 |
| X4 | MS §15 has 8 builder steps; DS proposes a 5-step wizard (DS marks it [Proposed]). | MS §15; DS brand app |
| X5 | "Backend pricing endpoint" is unnamed; API_DESIGN maps it to `POST /campaigns/:id/funding/quote`, which stores an expiring quote in Phase 4 `payment_quotes`. | MS §15, §25; API_DESIGN §2.6; REQ-35.05 |
| X6 | REQ-15.06/REQ-23.04 (Ph 2) need fee settings, but seed.ts says MS §23 test defaults are seeded in Phase 3. | BR-701-710; seed.ts |
| X7 | Background jobs need BullMQ + Redis; no Redis locally. Phase 2 needs campaign-scheduling, campaign-expiration, notification-delivery, report-generation. | MS §40; D-015; BACKGROUND_JOBS |
| X8 | Flag names differ in four places. seed.ts: `payments.live`, `payouts.live`, `marketplace.referrals`. DATABASE_SCHEMA §12.5: `payments.real_money`, `referrals.rewards`, `placements.paid`, `agency.fee_tiers`. PAYMENT_FLOWS §0: `payments.live_mode`. Env: `REAL_MONEY_ENABLED`. Flags for paid placements and agency fee tiers are not seeded. | seed.ts; DB §12.5; PAYMENT_FLOWS §0 |
| X9 | Uploads need S3 presign (Ph 2), but MinIO cannot run locally, there is no `files` table, logos/avatars are URL strings, and there is no malware-scan provider. | REQ-08.05, 45.03; D-015; schema.prisma |
| X10 | Admin campaign approval arrives in Ph 2, but MS §11 requires stronger auth for privileged admins and 2FA is FEATURE_GATED. | MS §11; REQ-11.09, 38.02 |
| X11 | Campaign invitations: the table is in MS §29 but MS §35/§36 define no endpoints; USER_FLOWS F2 reuses the org-invite route `/invite/[token]`. | MS §17, §29, §9 |
| X12 | No MS endpoints for: categories, support, help content, referrals, leaderboard, featured placement, campaign report, templates, saved lists, uploads, sandbox actions. | MS §30-§38, §44 |
| X13 | Creator Drafts (REQ-DS.05, Ph 2) maps to `/creator/submissions?tab=drafts` (D-005), but that route is Ph 3 (REQ-09.C05). | D-005; SITEMAP §8 |
| X14 | REQ-DS.04 (Ph 2) wants "Lifetime earned + Withdraw" and a Balance tile, but MS §13 financial overview is Ph 3, withdrawals Ph 4, and MS §13 forbids a single spendable balance. | MS §13; REQ-13.01, DS.04 |
| X15 | DS Finance "escrow held" vs MS §25/EP §9 no-custody wording (Ph 4 screen, but affects shared copy rules). | REQ-DS.07 |
| X16 | DS brand sidebar has a global "Applications" item; MS §9 only has per-campaign applications. `/brand/campaigns/[id]/settings` (REQ-09.B06) is Ph 4, yet lifecycle actions are Ph 2. | SITEMAP §4, §8 |
| X17 | Which non-DRAFT states are publicly listed or resolvable (SCHEDULED, PAUSED, SUBMISSIONS_CLOSED, COMPLETED): not specified. | MS §16, §10.2 |
| X18 | Role grants disagree. Cancel: STATE_MACHINES C15/C16 = owner + admin; PERMISSIONS_MATRIX = owner only. Pause: STATE_MACHINES = owner + admin; PERMISSIONS/API_DESIGN add moderator. | SM §1; PERMISSIONS §3; API §2.6 |
| X19 | `/admin/submissions` is build phase 2 in SITEMAP but "Submissions P3" in REQ-09.D03; `/brand/organizations` is marked BUILT incl. REQ-34.03, but org-brand endpoints are NOT_STARTED. | SITEMAP §4, §6; FM |
| X20 | MS §7 targets WCAG 2.2 AA; Phase 1 e2e evidence is axe WCAG 2.1 AA. | MS §7; ARCHITECTURE §1 |
| X21 | Implemented `agency_clients.status` (varchar default 'pending', no scope) and `creator_profiles.handle` differ from the DB plan (enum statuses, `access_scope`, `username`). Additive migrations are needed. | DB §4.9, §5; schema.prisma |
| X22 | MS §44 says extended features come after the payment system is reliable; EP puts them in Ph 2. Resolved by D-003 gating; restated here as the reason money parts stay gated. | MS §44; D-003 |

**Decisions the user must make (before = blocks start; during = can land mid-phase)**
- **Before:**
  - §2 funding approach (gate + sandbox + seeded campaigns) and its endpoint and flag names.
  - §3 connection stub, and the fail-closed rule for follower/account checks.
  - X7 job runtime (DB-polled worker like the outbox relay vs a local Redis install).
  - X9 storage adapter (local filesystem sandbox vs MinIO in CI only) and scan status handling.
  - X10 admin auth for campaign review.
  - X4 builder step count.
  - X6 seed fee test defaults in Ph 2.
  - X8 one flag naming scheme.
  - Branch base for `feat/clipx-marketplace` (SESSION_HANDOFF §7).
  - Pending Phase 1 items B-7 (D-019, D-020 Storybook, D-021, dark theme, error codes).
- **During:**
  - X5 pricing endpoint; X11-X12 endpoint names; X13 drafts location; X16 settings/applications screens; X17 public states; X18 role grants.
  - SM-C1-C5 (approval/funding order, end/settle triggers, cancel/suspend exits, resubmission); whether C12/C13 ship in Ph 2.
  - Application expiry and invite lifetime/max uses (BR-305/306).
  - Admin review for every campaign vs risk-based (UF-7).
  - Agency delegation model and who funds (UF-6, PERMISSIONS §2).
  - Adult eligibility policy (BR-114, PRD Q4).
  - "Content eligibility" / "creator capacity" meaning.
  - Post-publish editable fields and whether they need re-review (BR-208).
  - AI search (REQ-10.09); help CMS (PRD Q10); leaderboard metric; verified brand/agency criteria and featured placement rules (PRD Q13); referral attribution terms (PRD Q14).
  - Discord/Whop connect (PRD Q11); extra notification types (workstream g); agency notifications location; "Banned" creators rule.
- **Consequence to accept:** with real funding OFF, production can hold no ACTIVE campaign during Phase 2, so public Discover there stays empty. Phase 2 is demonstrable and verifiable only in local/test/staging.

---

## 6. Size estimate (approximate; depends on the decisions above)
- **New tables: ~27.**
  - Campaign group (10): campaigns, campaign_rule_versions, campaign_requirements, campaign_platforms, campaign_categories, campaign_assets, campaign_members, campaign_applications, campaign_invitations, campaign_bookmarks.
  - campaign_budgets, requested budget only (1).
  - Supporting (5): files, legal_acceptances, creator_preferences, campaign_templates, report_exports.
  - Notifications (3): notifications, notification_preferences, notification_deliveries.
  - Support (2): support_tickets, support_messages.
  - Extended (4): saved_creator_lists, saved_creator_list_items, referrals, featured_placements.
  - Sandbox (2): sandbox_funding_confirmations, sandbox_platform_connections.
  - A help-content table is +1 if the CMS decision is "in-DB".
- **Altered tables: 4-5.** creator_profiles, organization_brands, agency_clients, organizations, and possibly user_profiles.
- **Endpoints: 71 MS-defined.**
  - 68 tagged Ph 2 in API_DESIGN: §32 = 13, §33 = 1, §34 = 7, §35 = 30, §36 = 6, §38 = 4, §41 = 7.
  - Plus 3 Phase 1 carry-over org-brand endpoints.
  - 4 of the 68 return "unavailable until Phase 3": creators/me analytics, earnings and submissions; budget-history.
  - Another **~35-40 non-MS endpoints** (names: decision; X12), so **~105-110 in total**.
- **Screens: 40 MS §9 routes.**
  - By area: public 5, auth 1 (`/onboarding`), creator 10, brand 11, agency 8, admin 5. Counting `/admin/submissions`, which may move to Ph 3 (X19).
  - Plus brands UI on the existing `/brand/organizations`.
  - Plus the private-invite landing (X11).
- **New background jobs: 4.** campaign-scheduling, campaign-expiration, notification-delivery, report-generation.
- **State machines: 4.** Campaign (spec), application (spec), membership (proposed), campaign invitation (proposed).
