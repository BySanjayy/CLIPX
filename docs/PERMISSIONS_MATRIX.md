# CLIPX — Permissions Matrix

> **Status:** Phase 1 planning document (REQ-03.10). Nothing implemented. Source: MS §11 (roles, authorization examples), §29 (identity tables), §34 (tenant isolation), §38 (admin reasons, independent approval), §24/§43 (ledger immutability, versioned financial config). Role names are the spec's. **Permission strings and every role→permission assignment not stated in MS §11 are proposals [P] needing user approval.** Spec-mandated rules are marked **(MS)**.

## 1. Principles (MS §11, §34, REQ-11.12, REQ-11.14, REQ-34.06)
1. Authorization is enforced in the backend. Frontend hiding is not sufficient (MS).
2. Every object lookup enforces ownership or organization membership (MS). Cross-tenant lookups return `404` [P] so existence is not leaked; in-tenant lacking permission returns `403 PERMISSION_DENIED` / `ORGANIZATION_ACCESS_DENIED`.
3. One user account can hold several roles and memberships; a creator who becomes a brand customer keeps the same account (MS). Workspace switching changes the *active* context; it never widens permissions (MS, REQ-11.03).
4. Deny by default. A permission is granted only by an explicit role→permission row (`role_permissions`, MS §29).
5. Ownership checks are additional to permissions (e.g. `submission:withdraw` also requires `submission.creatorId == caller`).
6. Every admin mutation requires a recorded reason (MS §38) and writes an audit log entry.
7. High-risk financial operations require maker-checker / independent approval (MS §11, §38) — §5.

## 2. Roles (MS §11)

| Role (spec name) | Code [P] | Scope | Assigned how [P] |
|---|---|---|---|
| Guest | `GUEST` | none (unauthenticated) | implicit |
| Creator | `CREATOR` | platform (own resources) | on creating a creator profile (MS §12) |
| Brand owner | `BRAND_OWNER` | organization | creator of a brand org; transferable |
| Brand administrator | `BRAND_ADMINISTRATOR` | organization | invited by owner/admin |
| Brand moderator | `BRAND_MODERATOR` | organization | invited |
| Brand analyst | `BRAND_ANALYST` | organization | invited |
| Brand member | `BRAND_MEMBER` | organization | invited |
| Agency owner | `AGENCY_OWNER` | organization (agency) + delegated client orgs | creator of an agency org |
| Agency manager | `AGENCY_MANAGER` | organization (agency) + delegated client orgs | invited |
| Support agent | `SUPPORT_AGENT` | platform | granted by Super administrator |
| Finance administrator | `FINANCE_ADMINISTRATOR` | platform | granted by Super administrator (dual approval [P]) |
| Risk reviewer | `RISK_REVIEWER` | platform | granted by Super administrator |
| Platform administrator | `PLATFORM_ADMINISTRATOR` | platform | granted by Super administrator |
| Super administrator | `SUPER_ADMINISTRATOR` | platform | bootstrap via seed/CLI; further grants dual-approved [P] |

Notes / gaps:
- MS §11 example text says "finance operator"; the role list says "Finance administrator". Treated as the same role — **confirm**.
- Agency roles: only owner and manager exist in the spec. No "agency member/analyst" — **Not specified — decision needed** if needed.
- Org type (brand vs agency) is not an explicit field in MS §29 — **decision needed** ([P] `organizations.type`).
- Storage [P]: platform roles in `user_roles`; org roles in `organization_members.role` (FK to `roles`). Both resolve to `role_permissions`.
- Admin role grant/revoke has **no endpoint in MS §38** — **Not specified — decision needed** ([P] `POST /admin/users/:id/roles` with dual approval, or CLI-only).
- Agency access to client organizations (via `agency_clients`, MS §29): which permissions are delegated — **Not specified — decision needed**. [P] client org grants the agency a capped role (≤ `BRAND_ADMINISTRATOR`, never funding/refund) and agency owner/manager act through it.
- Mandatory stronger authentication for privileged administrators (MS §11): [P] all platform admin roles (Support agent and above) must have 2FA enrolled; financial actions require step-up re-auth.

## 3. Permission catalogue (`resource:action`) [P]

`○` = own resource only (ownership check). Phase = when the endpoint lands (D-003).

| Permission | Meaning | Scope | Phase |
|---|---|---|---|
| `self:read`, `self:update` | `/me`, own profile basics | user ○ | 1 |
| `session:read`, `session:revoke` | own sessions | user ○ | 1 |
| `organization:create` | create org | user | 1 |
| `organization:read` | org detail, brands list | org | 1 |
| `organization:update` | edit org | org | 1 |
| `member:read` | list members | org | 1 |
| `member:invite` | create invitation | org | 1 |
| `member:update_role` | change role (≤ own role) | org | 1 |
| `member:remove` | remove member (not last owner) | org | 1 |
| `brand:read`, `brand:create`, `brand:update` | organization brands | org | 1 |
| `admin.dashboard:read` | admin dashboard | platform | 1 |
| `admin.user:read` | search/view users (PII masked by role) | platform | 1 |
| `admin.user:suspend`, `admin.user:reactivate` | account suspension | platform | 1 |
| `admin.audit_log:read` | audit log search | platform | 1 |
| `admin.settings:read`, `admin.settings:update` | non-financial settings | platform | 1 |
| `admin.settings_financial:update` | fees, minimums, holds, windows (versioned, MS §43) | platform | 1 (versioning 3) |
| `admin.feature_flag:read`, `admin.feature_flag:update` | flags | platform | 1 |
| `admin.feature_flag_money:update` | real-money flags (D-013) | platform | 1 (used 4) |
| `admin.role:grant` | grant/revoke platform roles | platform | 1 (endpoint TBD) |
| `creator_profile:read`, `creator_profile:update` | creator profile ○ | user ○ | 2 |
| `bookmark:manage` | bookmarks ○ | user ○ | 2 |
| `campaign:read_private` | read org's draft/private campaigns | org | 2 |
| `campaign:create`, `campaign:update`, `campaign:delete_draft` | draft lifecycle | org | 2 |
| `campaign:publish` | submit-for-review, publish, schedule, resume, close-submissions, end, archive, duplicate | org | 2 |
| `campaign:pause` | pause | org | 2 |
| `campaign:cancel` | cancel (financial effects P4) | org | 2 |
| `campaign_asset:manage` | upload/delete assets | org | 2 |
| `campaign_analytics:read` | analytics, export, activity | org | 2/3 |
| `campaign_budget:read` | budget, budget-history | org | 2/3 |
| `campaign:join` | join/leave/membership ○ | user ○ | 2 |
| `application:create`, `application:withdraw` | apply / withdraw ○ | user ○ | 2 |
| `application:review` | accept/decline | org | 2 |
| `organization_analytics:read` | org dashboard/analytics/activity | org | 2 |
| `agency_client:read`, `agency_client:invite`, `agency_report:read` | agency tools | agency org | 2 |
| `notification:manage` | own notifications ○ | user ○ | 2 |
| `admin.campaign:review`, `admin.campaign:suspend` | campaign approval/suspension | platform | 2 |
| `social_account:manage` | connect/sync/disconnect ○ | user ○ | 3 |
| `content:resolve` | resolve/verify/estimate | user | 3 |
| `submission:create`, `submission:withdraw` | ○ | user ○ | 3 |
| `submission:read` | org submissions / own ○ | org / user ○ | 3 |
| `submission:review` | approve/reject/request-clarification (never own) | org | 3 |
| `submission:comment` | comment | org / user ○ | 3 |
| `submission:report` | report content | user | 3 |
| `settlement:read` | settlement rounds | org / user ○ | 3 |
| `admin.ledger:read` | ledger accounts/transactions | platform | 3 |
| `admin.reconciliation:read`, `admin.reconciliation:run` | reconciliation | platform | 3 |
| `admin.webhook:read`, `admin.webhook:reprocess` | webhook events | platform | 3 |
| `admin.job:read`, `admin.job:retry`, `admin.job_financial:retry` | jobs (financial queues separate) | platform | 3 |
| `campaign:fund` | funding/top-up quote + order | org | 4 |
| `payment:read`, `payment:confirm`, `invoice:read` | org payments/invoices | org | 4 |
| `refund:request` | refund requests | org | 4 |
| `wallet:read` | wallet, holds ○ | user ○ | 4 |
| `withdrawal:create`, `withdrawal:cancel`, `withdrawal:read` | ○ | user ○ | 4 |
| `kyc:submit`, `kyc:read` | ○ | user ○ | 4 |
| `payout_account:manage` | ○ (+ cooling period) | user ○ | 4 |
| `appeal:create` ○, `appeal:read` | appeals | user ○ / org / platform | 4 |
| `admin.kyc:review` | approve/reject KYC | platform | 4 |
| `admin.kyc_document:reveal` | view decrypted identity documents (audited, reason) | platform | 4 |
| `admin.fraud:read`, `admin.fraud:manage` | fraud cases | platform | 4 |
| `admin.payout_hold:read`, `admin.payout_hold:release` | holds | platform | 4 |
| `admin.withdrawal:read`, `admin.withdrawal:review`, `admin.withdrawal:reconcile` | payouts | platform | 4 |
| `admin.refund:read`, `admin.refund:review` | refunds | platform | 4 |
| `admin.ledger_adjustment:request` | maker | platform | 4 |
| `admin.ledger_adjustment:approve` | checker | platform | 4 |
| `admin.revenue:read`, `admin.report:read` | revenue/reports | platform | 4 |

There is deliberately **no** `ledger:write`/`ledger:edit` permission: posted entries are never edited or deleted; corrections are compensating transactions (MS §24) created only through the adjustment workflow.

## 4. Matrices

Legend: ✓ granted · ○ own only · ✗ denied · **✗(MS)** denial mandated by MS §11 · `—` not applicable. All ✓ are [P] unless marked (MS).

### 4.1 Organization-scoped roles (within their own organization)

| Permission | Brand owner | Brand admin | Brand moderator | Brand analyst | Brand member | Agency owner | Agency manager |
|---|---|---|---|---|---|---|---|
| organization:read | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| organization:update | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ | ✗ |
| member:read | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| member:invite / update_role / remove | ✓ | ✓ (≤ admin) | ✗ | ✗ | ✗ | ✓ | ✓ (≤ manager) |
| brand:read | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| brand:create / update | ✓ | ✓ | ✗ | ✗ | ✗ | — | — |
| campaign:read_private | ✓ | ✓ | ✓ | ✓ | ✓ | via client | via client |
| campaign:create / update / delete_draft | ✓ | ✓ | ✗ | ✗ | ✗ | via client | via client |
| campaign:publish | ✓ | ✓ | ✗ | ✗ | ✗ | via client | via client |
| campaign:pause | ✓ | ✓ | ✓ | ✗ | ✗ | via client | via client |
| campaign:cancel | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| campaign_asset:manage | ✓ | ✓ | ✗ | ✗ | ✗ | via client | via client |
| campaign_analytics:read / campaign_budget:read | ✓ | ✓ | ✗ | ✓ | ✗ | via client | via client |
| campaign:fund (budgets, top-ups) | ✓ | ✓ | **✗(MS)** money | **✗(MS)** budgets | ✗ | ✗ | ✗ |
| application:review | ✓ | ✓ | ✓ | ✗ | ✗ | via client | via client |
| submission:read | ✓ | ✓ | ✓ | ✓ | ✗ | via client | via client |
| submission:review (not own submission) | ✓ | ✓ | ✓ | ✗ | ✗ | via client | via client |
| submission:comment | ✓ | ✓ | ✓ | ✗ | ✗ | via client | via client |
| organization_analytics:read | ✓ | ✓ | ✗ | ✓ | ✗ | ✓ | ✓ |
| payment:read / invoice:read | ✓ | ✓ | ✗ | ✓ (read) | ✗ | own agency billing | ✗ |
| payment:confirm | ✓ | ✓ | **✗(MS)** | ✗ | ✗ | ✗ | ✗ |
| refund:request | ✓ | ✗ | **✗(MS)** | ✗ | ✗ | ✗ | ✗ |
| agency_client:read / invite, agency_report:read | — | — | — | — | — | ✓ | ✓ |

"via client" = only on client organizations that granted the agency access, capped by the delegation decision in §2. MS §11 examples encoded: *analyst cannot modify campaign budgets*; *moderator cannot transfer money*; *a brand cannot review submissions belonging to another brand* (org scope); *a creator cannot approve their own submission* (enforced even if the creator is also a reviewer in the brand org: `submission.creatorUserId != caller`).

### 4.2 Platform-scoped roles

| Permission | Guest | Creator | Support agent | Finance admin | Risk reviewer | Platform admin | Super admin |
|---|---|---|---|---|---|---|---|
| public campaign/profile read, `/content/estimate` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| self:*, session:*, notification:manage | ✗ | ○ | ○ | ○ | ○ | ○ | ○ |
| organization:create | ✗ | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ |
| creator_profile, bookmark, campaign:join, application:create/withdraw | ✗ | ○ | ✗ | ✗ | ✗ | ✗ | ✗ |
| social_account, content:resolve, submission:create/withdraw/report | ✗ | ○ | ✗ | ✗ | ✗ | ✗ | ✗ |
| submission:review | ✗ | **✗(MS)** own | ✗ | ✗ | ✗ | ✗ | ✗ |
| wallet, withdrawal, kyc:submit, payout_account | ✗ | ○ | ✗ | ✗ | ✗ | ✗ | ✗ |
| admin.dashboard:read | ✗ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ |
| admin.user:read (masked PII) | ✗ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ |
| admin.user:suspend / reactivate | ✗ | ✗ | ✗ | ✗ | ✓ (suspend) | ✓ | ✓ |
| admin.audit_log:read | ✗ | ✗ | ✗ | ✓ (financial) | ✓ (risk) | ✓ | ✓ |
| admin.settings:read | ✗ | ✗ | ✗ | ✓ | ✓ | ✓ | ✓ |
| admin.settings:update (non-financial) | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ | ✓ |
| admin.settings_financial:update ✱ | ✗ | ✗ | ✗ | ✓ maker | ✗ | ✗ | ✓ checker |
| admin.feature_flag:read / update | ✗ | ✗ | ✗ | ✓ read | ✓ read | ✓ | ✓ |
| admin.feature_flag_money:update ✱ | ✗ | ✗ | ✗ | ✓ maker | ✗ | ✗ | ✓ checker |
| admin.role:grant ✱ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ |
| admin.campaign:review / suspend | ✗ | ✗ | ✗ | ✗ | ✓ suspend | ✓ | ✓ |
| admin.kyc:review | ✗ | ✗ | ✗ | ✗ | ✓ | ✗ | ✓ |
| admin.kyc_document:reveal | ✗ | ✗ | **✗(MS)** | ✗ | ✓ (reason, audited) | ✗ | ✓ (reason, audited) |
| admin.fraud:read / manage | ✗ | ✗ | ✗ | ✓ read | ✓ | ✗ | ✓ |
| admin.payout_hold:release ✱ | ✗ | ✗ | ✗ | ✓ | ✓ | ✗ | ✓ |
| admin.withdrawal:review / reconcile ✱ | ✗ | ✗ | ✗ | ✓ | ✗ | ✗ | ✓ |
| admin.refund:review ✱ | ✗ | ✗ | ✗ | ✓ | ✗ | ✗ | ✓ |
| admin.ledger:read | ✗ | ✗ | ✗ | ✓ | ✓ | ✗ | ✓ |
| admin.ledger_adjustment:request (maker) | ✗ | ✗ | ✗ | ✓ | ✗ | ✗ | ✓ |
| admin.ledger_adjustment:approve (checker) | ✗ | ✗ | ✗ | ✓ (≠ maker) | ✗ | ✗ | ✓ (≠ maker) |
| direct ledger edit/delete | ✗ | ✗ | ✗ | **✗(MS)** | ✗ | ✗ | **✗(MS)** |
| admin.reconciliation:read / run | ✗ | ✗ | ✗ | ✓ | ✗ | ✗ | ✓ |
| admin.webhook:read / reprocess | ✗ | ✗ | ✗ | ✓ | ✗ | ✓ | ✓ |
| admin.job:read / retry | ✗ | ✗ | ✗ | ✓ read | ✗ | ✓ | ✓ |
| admin.job_financial:retry | ✗ | ✗ | ✗ | ✓ | ✗ | ✗ | ✓ |
| admin.revenue:read / report:read | ✗ | ✗ | ✗ | ✓ | ✗ | ✓ report | ✓ |
| support tickets / appeals read | ✗ | ○ | ✓ | ✗ | ✓ | ✗ | ✓ |

✱ = maker-checker (§5). Support agent sees masked PII only (no full bank, ID document numbers — MS §45).

## 5. Maker-checker / dual approval

### 5.1 Spec basis
- "High-risk financial adjustments require maker-checker approval." (MS §11, REQ-11.13)
- "Require independent approval for configured high-risk financial operations." (MS §38, REQ-38.10)
- `POST /admin/ledger/adjustment-requests` + `POST /admin/ledger/adjustment-requests/:id/approve` (MS §38).
- Posted ledger entries are never edited/deleted; corrections are linked compensating transactions (MS §24). "Approved manual adjustment" is a financial event type (MS §24).
- Financial configuration is versioned, prospective, with impact preview before fee changes (MS §43).
- Withdrawals: admin or automated policy reviews request (MS §26).

### 5.2 Operations requiring a second approver
| Operation | Spec status | Threshold |
|---|---|---|
| Ledger adjustment (any amount) | **(MS)** | always |
| Withdrawal approval | [P] "configured high-risk" | above amount X, first payout to a new destination, or risk flag — **decision needed** |
| Refund approval | [P] | above amount X — **decision needed** |
| Payout hold release where hold reason is fraud/risk | [P] | always — confirm |
| Publishing financial settings (fees, commissions, minimums, holds, windows) | [P] (MS §43 versioning) | always |
| Enabling real-money feature flags (D-013) | [P] | always, plus recorded provider/legal/accounting approvals |
| Granting Finance administrator / Super administrator roles | [P] | always |

Thresholds and the "configured" list itself are **Not specified — decision needed**; they will be versioned settings (MS §43).

### 5.3 Rules [P]
1. Maker and checker are different user IDs; a user can never approve their own request (also applies to Super administrator — no bypass).
2. Checker must hold the `:approve`/`:review` permission, have 2FA and pass step-up re-authentication.
3. Both maker and checker record a reason; the checker sees the full request, diff and financial impact preview.
4. Requests are immutable once submitted; changes require cancel + new request. Requests expire after a configurable window (**decision needed**, [P] 72 h).
5. Approval executes through the MS §39 pipeline (idempotency key, row locks, balanced journal, audit + outbox in one transaction).
6. Rejection and expiry are audited; no financial effect.
7. Emergency/break-glass procedure: **Not specified — decision needed** ([P] none in v1).

## 6. What Phase 1 implements (RBAC foundation only)
- Tables (MS §29): `roles`, `permissions`, `role_permissions`, `user_roles`, `organizations`, `organization_members`, `organization_invitations`, `organization_brands`; seeded with the role catalogue (§2) and Phase 1 permissions (§3). Later-phase permissions seeded when their endpoints land.
- Central authorization middleware: `requirePermission(perm, scopeResolver)` + ownership/membership helpers; deny by default; uniform 403/404 behaviour.
- Org endpoints (MS §34 Phase 1 subset) with role-escalation guard (cannot grant above own role; last owner protected).
- `/me/permissions` and `/me/workspaces` (UI gating only).
- Platform admin roles with mandatory 2FA; admin Phase 1 endpoints (users suspend/reactivate, settings, feature flags, audit logs) with reasons + audit.
- Tests: tenant isolation (REQ-34.06), role-escalation, suspended account denial, permission matrix table-driven tests generated from the seeded `role_permissions`.
- **Not in Phase 1:** maker-checker workflow (REQ-11.13 is Phase 4), KYC reveal, financial permissions (seeded only when used).

## 7. Decisions needed (summary)
1. Approve permission strings and all [P] role→permission assignments.
2. "Finance operator" = Finance administrator?
3. Org type field; agency delegation model on client orgs; need for additional agency roles.
4. Brand member capabilities (proposed: read-only).
5. Admin role grant mechanism (endpoint vs CLI) — none in MS §38.
6. Maker-checker operation list and thresholds; request expiry; break-glass.
7. Which admin roles may read which audit log categories.

## 8. Reconciliation with the implementation (2026-11-28)

`apps/api/src/role-matrix.integration.test.ts` checks 1,016 role, endpoint and isolation cells against the running API. Where this document and the code differ:

| Topic | This document | Code (tested) | Status |
|---|---|---|---|
| Pause a campaign | brand moderator allowed | refused (403): lifecycle actions need `campaign:publish` | Decided by D-031; this document is outdated |
| Cancel a campaign | brand owner only | brand owner, brand admin, agency owner/manager | Decided by D-031; this document is outdated |
| Campaign budget, pricing, analytics, activity, export; organization dashboard and activity | refused for moderator and member | refused (403): these need `analytics:read`; budget figures in campaign detail, list and rule snapshots hidden unless the campaign is public | Resolved by D-035: follows this document |
| Risk reviewer suspends a campaign | allowed (§4.2) | allowed: `admin:campaigns:suspend`; approve, reject, reinstate refused; may list and open only suspendable or suspended campaigns | Resolved by D-035: follows this document |
| Reason on every admin mutation (§1.6) | required | required on approve, reject, suspend, reinstate, featured placements, categories, ticket status and assignment (staff replies excluded: the text is the record) | Resolved by D-035: follows this document |
| Organization analytics | — | matches this document | consistent |
| Support tickets / appeals read (§4.2) | support agent, risk reviewer, super admin; platform admin ✗; masked PII | `admin:support:read`: support agent, risk reviewer, super admin; ticket changes (replies, notes, status, assignment) `admin:support:tickets`: support agent, super admin; platform admin has neither; requester email masked for every staff role | Resolved by D-037 (P-1): follows this document; ticket changes for support agents and super admins are the implementer's reading of a read-only row |
| A reviewer deciding their own application | MS §11 "no self-approval" (submissions) | refused: 403 `reviewer_is_applicant` | Resolved by D-037 (P-2) |
| `submission:read` for brand member (§4.1 ✗) | ✗ | removed (was granted through a shared read list) | Resolved by D-037 (P-5) |
