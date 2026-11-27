# CLIPX — Database Schema (Planning)

> **Status (2026-11-27): PLANNING DOCUMENT. NOTHING IMPLEMENTED.** No migration, Prisma schema or table exists yet. This document is the target design. It is not evidence that any table works.
>
> Source of truth: `docs/MASTER_SPECIFICATION.md` (cited `MS §N`). Requirements cited as `REQ-xx.yy` (`docs/FEATURE_MATRIX.md`). Decisions cited as `D-0xx` (`docs/DECISIONS.md`). Covers REQ-03.08, REQ-29.01–REQ-29.10.
>
> Companion docs: `BUSINESS_RULES.md` (BR-xxx), `STATE_MACHINES.md`, `BACKGROUND_JOBS.md`.

## 0. Legend

| Tag | Meaning |
|---|---|
| **P1–P4** | Execution phase that creates the table (D-003). P1 Foundation · P2 Marketplace · P3 Integrations/Rewards/Ledger · P4 Payments/Production |
| **Spec** | Table is named in MS §29 |
| **Implied** | Not named in MS §29 but required by another section (cited). Needs user confirmation |
| **Proposed** | Column/enum/value not stated in the spec; a design proposal |
| **DECISION** | Spec is silent or conflicting — "Not specified — decision needed" (collected in §13) |

## 1. Global conventions

| Topic | Rule | Source |
|---|---|---|
| Engine | PostgreSQL, explicit relational constraints; Prisma ORM with reviewed SQL migrations | MS §5, §29 |
| Primary keys | `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`. App may supply time-ordered UUIDv7 instead (DECISION-DB-01) | Brief; MS §29 |
| Money | `*_minor BIGINT` = integer **paise**; `currency char(3) NOT NULL CHECK (currency IN ('INR'))` (list widened only by migration). JSON: decimal strings (`"5000000"`). No `numeric`/`float` for amounts | D-012, MS §22, §29 |
| Percentages | Stored as integer **basis points** (`*_bps integer`) in settings and rule snapshots; never floats. Rounding direction per formula (`floor` for CPM) | MS §22 (no floats); representation Proposed |
| Timestamps | `timestamptz`, stored UTC; displayed in Asia/Kolkata by default | MS §29, §46 |
| Audit columns | Mutable tables: `created_at`, `updated_at timestamptz NOT NULL DEFAULT now()` | Proposed |
| Concurrency | Mutable aggregates carry `version integer NOT NULL DEFAULT 0`; updates use `WHERE id=$1 AND version=$expected` (→ `CAMPAIGN_VERSION_CONFLICT` / 409) or `SELECT … FOR UPDATE` | MS §16, §29, §36 |
| Soft delete | `deleted_at timestamptz NULL` only on user-facing, non-financial records (marked **SD**). Unique indexes on soft-deletable tables are partial `WHERE deleted_at IS NULL` | Proposed |
| Immutable | Marked **IMM**: app DB role has no `UPDATE`/`DELETE` grant; a `BEFORE UPDATE OR DELETE` trigger raises. Corrections = new rows linked to the original | MS §15, §24, §29 |
| Financial FKs | `ON DELETE RESTRICT` always. **Never `CASCADE`** on financial or immutable records | MS §29 |
| Non-financial FKs | `ON DELETE RESTRICT` by default; `CASCADE` only for pure child data of a soft-deleted parent where stated | Proposed |
| Enums | Postgres enum types generated from Prisma enums; adding a value is forward-only (DECISION-DB-02: PG enum vs `text`+`CHECK`) | Proposed |
| State columns | Transitions validated in the domain service (STATE_MACHINES.md) **and** by a `BEFORE UPDATE` trigger checking an allowed-transition table for financial/lifecycle states | MS §29 "valid state transitions" |
| Secrets | Tokens, OTPs, reset links stored only as SHA-256 hashes; OAuth tokens, 2FA secrets, PAN, bank/UPI numbers encrypted at application layer (`bytea`, envelope encryption, `key_version`) | MS §11, §18, §26, §45 |
| PII in logs | Never store passwords/tokens/full bank or ID numbers in `audit_logs`, `outbox_events.payload`, `job` data | MS §45 |
| Case-insensitive | Emails/usernames/slugs: `citext` | Proposed |
| Tenant column | Every org-owned row carries `organization_id` for row-level scoping in queries | MS §11, §34 |

## 2. Domain overview

| # | Domain | Tables | Phase |
|---|---|---|---|
| 3 | Identity & auth | users, user_credentials\*, user_oauth_identities\*, user_profiles, auth_sessions, refresh_tokens, email_verifications, phone_verifications, password_reset_tokens, two_factor_credentials, two_factor_recovery_codes\*, oauth_states, legal_acceptances\* | P1 |
| 4 | Organizations & RBAC | roles, permissions, role_permissions, user_roles, organizations, organization_members, organization_invitations | P1 |
| 4 | Organizations (cont.) | organization_brands, agency_clients | P2 (DECISION-DB-03) |
| 5 | Creators & social | creator_profiles, creator_preferences\*, social_accounts, social_credentials, social_sync_history, social_content, social_account_metric_snapshots\* | P2 / P3 |
| 6 | Campaigns | campaigns, campaign_rule_versions, campaign_budgets, campaign_assets, campaign_requirements, campaign_platforms, campaign_categories, campaign_invitations, campaign_bookmarks, campaign_budget_events, retainer_agreements, retainer_deliverables | P2 / P3 |
| 7 | Applications & submissions | campaign_applications, campaign_members, submissions, submission_reviews, submission_comments, submission_status_history, submission_evidence, submission_validation_results | P2 / P3 |
| 8 | Tracking snapshots | submission_metric_snapshots | P3 |
| 9 | Rewards & earnings | reward_calculations, reward_allocations, payout_rounds, earning_records, payout_holds | P3 |
| 10 | Ledger | ledger_accounts, ledger_transactions, ledger_entries, balance_projections, reconciliation_runs, reconciliation_items, ledger_adjustment_requests\* | P3 / P4 |
| 11 | Payments, wallet, withdrawals | payment_quotes, payment_orders, payment_transactions, payment_refunds, payment_disputes, payout_accounts, payout_account_versions\*, withdrawal_quotes\*, withdrawals, payout_attempts, invoices, tax_records, tax_profiles\* | P4 |
| 12 | Fraud & risk | fraud_signals, fraud_assessments, fraud_cases, fraud_reviews, disputes, kyc_profiles, kyc_verifications | P3 / P4 |
| 12 | Notifications & support | notifications, notification_preferences, notification_deliveries\*, support_tickets, support_messages, files\* | P2 |
| 3/12 | Audit, settings, flags | audit_logs, platform_settings, feature_flags | P1 |
| 12 | Idempotency, outbox, webhooks, jobs | idempotency_records, outbox_events (P1); webhook_events, webhook_delivery_attempts (P4); job_runs\* (DECISION-DB-09) | P1 / P4 |
| 12 | Extended (MS §44) | campaign_templates\*, saved_creator_lists\*, referrals\*, featured_placements\*, report_exports\* | P2–P4, some FEATURE_GATED |

`*` = Implied (not in MS §29).

### 2.1 Overview ER (domains, cardinality simplified)

```mermaid
erDiagram
    users ||--o| user_profiles : has
    users ||--o| creator_profiles : "may be creator"
    users ||--o{ organization_members : "member of"
    organizations ||--o{ organization_members : has
    organizations ||--o{ organization_brands : owns
    organizations ||--o{ campaigns : runs
    organization_brands ||--o{ campaigns : "brand of"
    creator_profiles ||--o{ social_accounts : connects
    social_accounts ||--o{ social_content : publishes
    campaigns ||--o{ campaign_rule_versions : versions
    campaigns ||--|| campaign_budgets : "budget projection"
    campaigns ||--o{ campaign_members : has
    campaigns ||--o{ campaign_applications : receives
    campaigns ||--o{ submissions : receives
    social_content ||--o{ submissions : "submitted as"
    submissions ||--o{ submission_metric_snapshots : tracked
    submissions ||--o{ reward_allocations : earns
    payout_rounds ||--o{ reward_allocations : groups
    earning_records ||--o{ reward_allocations : "increments"
    ledger_transactions ||--|{ ledger_entries : "balanced entries"
    ledger_accounts ||--o{ ledger_entries : posts
    reward_allocations }o--|| ledger_transactions : posted_by
    payment_orders ||--o{ payment_transactions : has
    creator_profiles ||--o{ withdrawals : requests
    withdrawals ||--o{ payout_attempts : attempts
    submissions ||--o| fraud_assessments : assessed
```

## 3. Identity & auth (P1) — REQ-11.04–REQ-11.11, REQ-29.01

### 3.1 Phase 1 ER

```mermaid
erDiagram
    users ||--o| user_credentials : "password (optional)"
    users ||--o{ user_oauth_identities : "Google etc."
    users ||--o| user_profiles : has
    users ||--o{ auth_sessions : has
    auth_sessions ||--o{ refresh_tokens : "rotation family"
    users ||--o{ email_verifications : ""
    users ||--o{ phone_verifications : ""
    users ||--o{ password_reset_tokens : ""
    users ||--o{ two_factor_credentials : ""
    users ||--o{ two_factor_recovery_codes : ""
    users ||--o{ legal_acceptances : ""
    users ||--o{ user_roles : "platform roles"
    roles ||--o{ user_roles : ""
    roles ||--o{ role_permissions : ""
    permissions ||--o{ role_permissions : ""
    organizations ||--o{ organization_members : ""
    users ||--o{ organization_members : ""
    roles ||--o{ organization_members : "org role"
    organizations ||--o{ organization_invitations : ""
    users ||--o{ audit_logs : "actor"
```

### 3.2 `users` — Spec · P1 · SD
Purpose: one account per person; creator and brand capacities hang off it (no duplicate accounts, MS §11).

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| email | citext NOT NULL | |
| email_verified_at | timestamptz NULL | |
| phone_e164 | text NULL | India-standard format validated in app (MS §46) |
| phone_verified_at | timestamptz NULL | |
| status | user_status NOT NULL | Proposed: `PENDING_VERIFICATION, ACTIVE, SUSPENDED, DEACTIVATED, DELETION_REQUESTED` (STATE_MACHINES §8) |
| suspended_reason | text NULL | |
| mfa_required | boolean NOT NULL DEFAULT false | Forced true for privileged platform roles (MS §11) |
| last_login_at | timestamptz NULL | |
| created_at / updated_at / deleted_at / version | | |

Constraints/indexes: `UNIQUE (email) WHERE deleted_at IS NULL`; `UNIQUE (phone_e164) WHERE phone_verified_at IS NOT NULL AND deleted_at IS NULL` (DECISION-DB-04: phone uniqueness); `CHECK (phone_e164 ~ '^\+[1-9][0-9]{6,14}$')`. Deletion = soft + anonymisation; financial records keep FK (RESTRICT) (MS §45 retention).

### 3.3 `user_credentials` — Implied (MS §11 email+password, Argon2id) · P1
Purpose: password hash separated from `users` to keep it out of ordinary reads. Absent for Google-only accounts.

| Column | Type | Notes |
|---|---|---|
| user_id | uuid PK FK→users | RESTRICT |
| password_hash | text NOT NULL | Argon2id encoded string (params inside) |
| password_changed_at | timestamptz NOT NULL | |
| failed_attempts | integer NOT NULL DEFAULT 0 | Lockout threshold: Not specified — decision needed |
| locked_until | timestamptz NULL | |
| updated_at | timestamptz | |

### 3.4 `user_oauth_identities` — Implied (MS §11 Google sign-in, §31 `/auth/google/*`) · P1
Purpose: links an external identity (Google) to a user for sign-in. Distinct from `social_accounts` (creator channels, P3).

Columns: `id`, `user_id FK`, `provider oauth_provider ('GOOGLE')`, `provider_subject text` (OIDC `sub`), `email_at_link citext`, `email_verified_by_provider boolean`, `linked_at`, `last_used_at`, `unlinked_at NULL`.
Constraints: `UNIQUE (provider, provider_subject) WHERE unlinked_at IS NULL`. No provider tokens stored for sign-in (Proposed; only ID token claims verified).

### 3.5 `user_profiles` — Spec · P1 · SD
Purpose: account-level profile (MS §12 step 1). Columns: `user_id uuid PK FK`, `full_name text`, `country char(2)`, `locale text` (i18n, REQ-46.06), `timezone text DEFAULT 'Asia/Kolkata'`, `theme_preference` (`SYSTEM|LIGHT|DARK`, D-007), `active_workspace_type`/`active_organization_id NULL` (last workspace, MS §11), `created_at/updated_at/version`.

### 3.6 `legal_acceptances` — Implied (MS §12 "acceptance of relevant terms"; MS §15 step 8 policy/commercial terms) · P1 · IMM
Columns: `id`, `user_id FK`, `organization_id NULL`, `document_type` (`TERMS, PRIVACY, CREATOR_TERMS, BRAND_TERMS, CAMPAIGN_POLICY, COMMERCIAL_TERMS`), `document_version text`, `subject_type/subject_id NULL` (e.g. campaign), `accepted_at`, `ip_hash`, `user_agent`. Index `(user_id, document_type)`. Phase placement: DECISION-DB-05.

### 3.7 `auth_sessions` — Spec · P1
Purpose: device/session management, revocation (MS §11, §31 `/auth/sessions`).

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK→users | |
| auth_method | text | `PASSWORD, GOOGLE, PHONE_OTP` |
| mfa_verified_at | timestamptz NULL | Step-up for privileged/financial actions |
| device_label / user_agent | text | |
| ip_hash | bytea | Salted hash, not raw IP (MS §28 no invasive tracking) — DECISION-DB-06 |
| created_at / last_seen_at | timestamptz | |
| idle_expires_at / absolute_expires_at | timestamptz | Durations: Not specified — decision needed |
| revoked_at / revoke_reason | timestamptz / text | `LOGOUT, LOGOUT_ALL, ADMIN, REUSE_DETECTED, PASSWORD_CHANGED, SUSPENDED` |

Indexes: `(user_id) WHERE revoked_at IS NULL`.

### 3.8 `refresh_tokens` — Spec · P1
Purpose: rotating refresh tokens; one session = one rotation family (MS §31 "revoke compromised session families").
Columns: `id`, `session_id FK→auth_sessions`, `token_hash bytea NOT NULL UNIQUE`, `parent_token_id NULL FK self`, `issued_at`, `expires_at`, `used_at NULL`, `revoked_at NULL`.
Rule: presenting a token whose `used_at IS NOT NULL` → revoke whole session (reuse detection). Index `(session_id)`. Expired rows purged by retention job (period: DECISION).

### 3.9 `email_verifications` — Spec · P1
Columns: `id`, `user_id FK`, `email citext`, `purpose` (`VERIFY_EMAIL, CHANGE_EMAIL`), `token_hash bytea UNIQUE`, `expires_at`, `consumed_at NULL`, `attempts integer`, `created_at`. Partial index `(user_id, purpose) WHERE consumed_at IS NULL`. TTL: Not specified — decision needed.

### 3.10 `phone_verifications` — Spec · P1 · FEATURE_GATED (REQ-11.06)
Columns: `id`, `user_id FK`, `phone_e164`, `otp_hash bytea`, `provider`, `provider_ref`, `expires_at`, `attempts`, `max_attempts`, `consumed_at`, `created_at`. OTP length/TTL/attempt limits: Not specified — decision needed. Table created P1; endpoint disabled until an approved provider is configured.

### 3.11 `password_reset_tokens` — Spec · P1
Columns: `id`, `user_id FK`, `token_hash bytea UNIQUE`, `expires_at`, `used_at NULL`, `requested_ip_hash`, `created_at`. On use: revoke all sessions (Proposed). Generic responses to avoid enumeration (MS §31).

### 3.12 `two_factor_credentials` — Spec · P1
Columns: `id`, `user_id FK`, `type` (`TOTP`; `WEBAUTHN` future — Proposed), `secret_encrypted bytea`, `key_version int`, `label`, `confirmed_at NULL`, `last_used_counter bigint` (TOTP replay guard), `disabled_at NULL`, `created_at`. `UNIQUE (user_id, type) WHERE disabled_at IS NULL`.

### 3.13 `two_factor_recovery_codes` — Implied (MS §11 account recovery) · P1
Columns: `id`, `user_id FK`, `code_hash bytea`, `used_at NULL`, `created_at`. Number of codes: Not specified — decision needed.

### 3.14 `oauth_states` — Spec (listed under social) · **P1** (used by Google sign-in first)
Purpose: validated OAuth `state` + PKCE verifier (MS §18). Columns: `id`, `state_hash bytea UNIQUE`, `purpose` (`SIGN_IN, LINK_IDENTITY, SOCIAL_CONNECT`), `provider`, `user_id NULL`, `code_verifier_encrypted bytea`, `redirect_path text` (allowlisted, MS §45 open redirect), `expires_at`, `consumed_at NULL`. Single use. DECISION-DB-07 (store in Postgres vs Redis).

## 4. Organizations & RBAC — REQ-11.01–11.03, REQ-11.12, REQ-29.02

### 4.1 `roles` — Spec · P1
Columns: `id`, `key text UNIQUE` (e.g. `CREATOR, BRAND_OWNER, BRAND_ADMIN, BRAND_MODERATOR, BRAND_ANALYST, BRAND_MEMBER, AGENCY_OWNER, AGENCY_MANAGER, SUPPORT_AGENT, FINANCE_ADMIN, RISK_REVIEWER, PLATFORM_ADMIN, SUPER_ADMIN` — names from MS §11), `scope` (`PLATFORM | ORGANIZATION`), `organization_type NULL` (`BRAND|AGENCY` for org roles), `name`, `is_system boolean`, `is_privileged boolean` (forces MFA), `created_at`. Guest = unauthenticated, no row.

### 4.2 `permissions` — Spec · P1
Columns: `id`, `key text UNIQUE` (`resource.action`, e.g. `campaign.budget.update`, `submission.review`, `ledger.adjustment.request`), `description`, `risk_level` (`LOW, HIGH, FINANCIAL`) — Proposed. Full matrix lives in PERMISSIONS_MATRIX.md (REQ-03.10, not yet written).

### 4.3 `role_permissions` — Spec · P1
`PRIMARY KEY (role_id, permission_id)`, both FK RESTRICT. Changes audited.

### 4.4 `user_roles` — Spec · P1
Purpose: **platform-scoped** grants (creator, support, finance, risk, admins). Org roles live on `organization_members`.
Columns: `id`, `user_id FK`, `role_id FK` (trigger: role.scope = PLATFORM), `granted_by FK users`, `granted_at`, `revoked_at NULL`, `reason text NOT NULL`. `UNIQUE (user_id, role_id) WHERE revoked_at IS NULL`. Grant/revoke audited.

### 4.5 `organizations` — Spec · P1 · SD
Columns: `id`, `type` (`BRAND | AGENCY`), `name`, `slug citext`, `legal_name NULL`, `country char(2)`, `status` (Proposed `ACTIVE, SUSPENDED, CLOSED`), `verification_status` (agency/brand verification, MS §44; Proposed `UNVERIFIED, PENDING, VERIFIED, REJECTED`), `billing_profile jsonb NULL` (GST-compatible fields, populated P4, not hardcoded — MS §46), `created_by FK users`, `created_at/updated_at/deleted_at/version`.
Constraints: `UNIQUE (slug) WHERE deleted_at IS NULL`. An org with funded campaigns cannot be deleted (RESTRICT via campaigns FK).

### 4.6 `organization_members` — Spec · P1
Columns: `id`, `organization_id FK`, `user_id FK`, `role_id FK` (scope = ORGANIZATION, org type matches), `status` (`ACTIVE, SUSPENDED, REMOVED`), `invited_by NULL`, `joined_at`, `removed_at NULL`, `version`.
Constraints: `UNIQUE (organization_id, user_id) WHERE status <> 'REMOVED'`; at least one active owner per org (app-enforced + deferred trigger). One role per membership — DECISION-DB-08.
Indexes: `(user_id) WHERE status='ACTIVE'` (workspace list, `/me/workspaces`).

### 4.7 `organization_invitations` — Spec · P1
Columns: `id`, `organization_id FK`, `email citext`, `role_id FK`, `token_hash bytea UNIQUE`, `status` (STATE_MACHINES §10), `invited_by FK`, `expires_at`, `accepted_user_id NULL`, `accepted_at/declined_at/revoked_at NULL`, `created_at`. `UNIQUE (organization_id, email) WHERE status='PENDING'`. Expiry: Not specified — decision needed.

### 4.8 `organization_brands` — Spec · **P2** (DECISION-DB-03; REQ-29.02 lists P1)
Purpose: multiple brands per org; `campaigns.brand_id` target. Columns: `id`, `organization_id FK`, `name`, `slug citext`, `logo_file_id NULL FK files`, `website`, `status`, `deleted_at`, `version`. `UNIQUE (organization_id, slug) WHERE deleted_at IS NULL`.

### 4.9 `agency_clients` — Spec · P2 (REQ-44.01)
Columns: `id`, `agency_organization_id FK` (type AGENCY), `client_organization_id FK` (type BRAND), `status` (Proposed `INVITED, ACTIVE, ENDED, DECLINED`), `access_scope jsonb` (which brands/campaigns), `invited_by`, `invited_at`, `accepted_at`, `ended_at`. `UNIQUE (agency_organization_id, client_organization_id) WHERE status IN ('INVITED','ACTIVE')`; `CHECK (agency_organization_id <> client_organization_id)`. Fee tiers: FEATURE_GATED until P3 (D-003).

## 5. Creators & social — REQ-12.*, REQ-18.*, REQ-29.03

| Table | Tag · Phase | Purpose | Key columns | Constraints / indexes | Rules |
|---|---|---|---|---|---|
| `creator_profiles` | Spec · P2 · SD | Creator capacity of a user (MS §12 step 2) | `id`, `user_id FK UNIQUE`, `display_name`, `username citext`, `avatar_file_id`, `bio`, `niches text[]`, `languages text[]`, `experience_level`, `profile_visibility`, `status` (Proposed `ACTIVE, RESTRICTED, SUSPENDED`), `version` | `UNIQUE (username) WHERE deleted_at IS NULL` | No KYC/bank data here (MS §12) |
| `creator_preferences` | Implied (MS §12 step 4) · P2 | Preferred categories/platforms | `creator_id FK PK`, `category_ids uuid[]`, `platforms platform[]` | — | — |
| `social_accounts` | Spec · P3 | Connected channel/account | `id`, `creator_id FK`, `platform` (`YOUTUBE, INSTAGRAM, TIKTOK, FACEBOOK, X`), `external_account_id`, `handle`, `display_name`, `avatar_url`, `account_type`, `connection_status`, `ownership_status`, `granted_scopes text[]`, `last_synced_at`, `last_sync_error_code`, `connected_at`, `disconnected_at`, `version` | `UNIQUE (platform, external_account_id) WHERE disconnected_at IS NULL` (one creator per channel); idx `(creator_id)` | States: STATE_MACHINES §9. TikTok/FB/X rows impossible while flag off (REQ-18.04) |
| `social_credentials` | Spec · P3 | Encrypted OAuth tokens | `social_account_id FK UNIQUE`, `access_token_encrypted bytea`, `refresh_token_encrypted bytea`, `expires_at`, `scopes text[]`, `key_version` | — | Never logged/returned (MS §45). Deleted (crypto-shred) on disconnect |
| `social_sync_history` | Spec · P3 · IMM | Each sync attempt | `id`, `social_account_id FK`, `job_operation_id UNIQUE`, `sync_type`, `status` (`OK, PARTIAL, RATE_LIMITED, AUTH_REVOKED, PROVIDER_ERROR`), `error_code`, `started_at`, `finished_at`, `quota_cost` | idx `(social_account_id, started_at DESC)` | Ops visibility (MS §21) |
| `social_content` | Spec · P3 | Canonical platform content | `id`, `platform`, `external_content_id`, `social_account_id FK NULL`, `canonical_url`, `content_type`, `published_at NULL`, `published_at_source` (`PROVIDER, MANUAL, UNKNOWN`), `title`, `duration_seconds`, `availability_status` (`AVAILABLE, PRIVATE, DELETED, UNKNOWN`), `last_checked_at` | **`UNIQUE (platform, external_content_id)`** (MS §29) | Unknown ≠ deleted (MS §21) |
| `social_account_metric_snapshots` | Implied (MS §21 "account-level history") · P3 · IMM | Follower/aggregate history | `id`, `social_account_id`, `metric_name`, `metric_value bigint NULL`, `observed_at`, `retrieval_status`, `job_operation_id UNIQUE` | idx `(social_account_id, metric_name, observed_at)` | NULL = unavailable, not zero |

## 6. Campaigns — REQ-15.*, REQ-16.*, REQ-29.04, REQ-29.08

### 6.1 Campaign ER

```mermaid
erDiagram
    organizations ||--o{ campaigns : owns
    organization_brands ||--o{ campaigns : brand
    campaign_categories ||--o{ campaigns : categorises
    campaigns ||--o{ campaign_rule_versions : "immutable versions"
    campaigns ||--o| campaign_rule_versions : "active_rule_version_id"
    campaigns ||--|| campaign_budgets : ""
    campaigns ||--o{ campaign_budget_events : ""
    campaigns ||--o{ campaign_assets : ""
    campaigns ||--|| campaign_requirements : "draft requirements"
    campaigns ||--o{ campaign_platforms : ""
    campaigns ||--o{ campaign_invitations : ""
    campaigns ||--o{ campaign_bookmarks : ""
    campaigns ||--o{ campaign_applications : ""
    campaigns ||--o{ campaign_members : ""
    campaigns ||--o{ retainer_agreements : ""
    retainer_agreements ||--o{ retainer_deliverables : ""
    campaign_members ||--o| campaign_applications : "via"
```

### 6.2 `campaigns` — Spec · P2 · SD (drafts only)
Key columns (MS §29 list, plus builder fields from MS §15):

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| organization_id | uuid FK→organizations RESTRICT | |
| brand_id | uuid FK→organization_brands RESTRICT | |
| title / slug | text / citext | `UNIQUE (slug)` |
| description / short_description | text | |
| category_id | uuid FK→campaign_categories | |
| objective | text | |
| thumbnail_file_id / cover_file_id | uuid NULL FK files | |
| content_type | content_type | `CLIPPING, UGC, LOGO_PLACEMENT, SOUND_PROMOTION, SLIDESHOW, SPONSORED_ORIGINAL, CUSTOM` (MS §15) |
| reward_model | reward_model | `CPM, FIXED_PER_POST, RETAINER, REWARD_POOL` (MS §15) |
| visibility | visibility | `PUBLIC, APPLICATION_ONLY, PRIVATE` (MS §15 step 7) |
| status | campaign_status | MS §16 (STATE_MACHINES §1) |
| currency | char(3) | `INR` |
| active_rule_version_id | uuid NULL FK→campaign_rule_versions | NULL while DRAFT |
| starts_at / ends_at / submission_deadline_at / review_deadline_at | timestamptz NULL | MS §15 step 6 |
| created_by | uuid FK users | |
| created_at / updated_at / deleted_at / version | | `deleted_at` allowed only when `status='DRAFT'` and never funded (CHECK + trigger; MS §35) |

Indexes: `(organization_id, status)`; discovery partial `(starts_at DESC, id) WHERE status='ACTIVE' AND visibility='PUBLIC' AND deleted_at IS NULL` (cursor pagination with unique tie-breaker, MS §35); `(status, starts_at) WHERE status='SCHEDULED'` (activation job); full-text index on title/description (DECISION: pg_trgm vs tsvector).
`CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)`.

### 6.3 Other campaign tables

| Table | Tag · Phase | Purpose | Key columns | Constraints / indexes | Mutability |
|---|---|---|---|---|---|
| `campaign_rule_versions` | Spec · P2 · **IMM** | Frozen rules a creator/submission is governed by (MS §15) | `id`, `campaign_id FK`, `version_number int`, `reward_model`, `reward_rules jsonb` (e.g. `ratePerThousandViewsMinor`, `maximumPerSubmissionMinor`, `perCreatorCapMinor`, `minimumEligibleViews`, `submissionWindowMinutes`, `trackingPeriodDays` — MS §35), `requirements jsonb`, `schedule jsonb` (settlement interval, hold), `commercial_terms jsonb` (fee bps + `platform_settings` version ids used), `stacking_policy`, `content_hash bytea`, `created_by`, `published_at` | `UNIQUE (campaign_id, version_number)` | Insert-only; trigger blocks UPDATE/DELETE |
| `campaign_budgets` | Spec · P2 (financial cols P3) | Budget projection per campaign | `campaign_id PK FK`, `currency`, `requested_reward_budget_minor`, `confirmed_funding_minor`, `unallocated_minor`, `reserved_minor`, `allocated_minor`, `paid_out_minor`, `last_ledger_transaction_id`, `version` | `CHECK` all ≥ 0; `CHECK (confirmed_funding_minor = unallocated_minor + reserved_minor + allocated_minor)` (MS §23; see DECISION-DB-11 for paid-out) | Derived from ledger; updated only in the same tx as the ledger post; rebuildable |
| `campaign_budget_events` | Spec · P3 · IMM | Budget history (`/campaigns/:id/budget-history`) | `id`, `campaign_id`, `event_type` (mirrors ledger event types), `amount_minor > 0`, `bucket_from`, `bucket_to`, `ledger_transaction_id FK NOT NULL`, `created_at` | idx `(campaign_id, created_at)` | Insert-only |
| `campaign_assets` | Spec · P2 · SD | Brand files | `id`, `campaign_id`, `file_id FK files`, `kind` (`THUMBNAIL, COVER, SOURCE_MATERIAL, EXAMPLE_VIDEO, BRAND_KIT`), `access` (`PUBLIC, MEMBERS_ONLY`) | — | Private-campaign assets never public (MS §17) |
| `campaign_requirements` | Spec · P2 | Editable draft requirements (MS §15 step 4) | `campaign_id PK`, `min_duration_seconds`, `max_duration_seconds`, `content_format`, `required_hashtags text[]`, `required_mentions text[]`, `disclosure_requirements`, `languages text[]`, `target_audience`, `geo_eligibility jsonb`, `account_eligibility jsonb`, `min_followers int NULL`, `submission_frequency jsonb`, `max_submissions_per_creator int NULL`, `content_rights`, `prohibited_content`, `version` | `CHECK (max_duration_seconds IS NULL OR max_duration_seconds >= min_duration_seconds)` | Snapshotted into rule version at publish |
| `campaign_platforms` | Spec · P2 | Allowed platforms | `campaign_id`, `platform` | `PK (campaign_id, platform)` | — |
| `campaign_categories` | Spec · P2 | Admin-managed category lookup (MS §43) | `id`, `slug UNIQUE`, `name`, `is_active`, `sort_order` | — | DECISION-DB-10 (lookup vs join table) |
| `campaign_invitations` | Spec · P2 | Private-campaign links/assignments (MS §17) | `id`, `campaign_id`, `type` (`LINK, ASSIGNED`), `creator_id NULL`, `token_hash bytea UNIQUE`, `max_uses NULL`, `use_count`, `expires_at`, `status`, `created_by` | `UNIQUE (campaign_id, creator_id) WHERE type='ASSIGNED' AND status='PENDING'` | Expiry: Not specified — decision needed |
| `campaign_bookmarks` | Spec · P2 | Creator saves | `creator_id`, `campaign_id`, `created_at` | `PK (creator_id, campaign_id)` | Hard delete OK (non-financial) |
| `retainer_agreements` | Spec · P3 | Retainer per creator per campaign (MS §22.3) | `id`, `campaign_id`, `creator_id`, `rule_version_id`, `cycle_amount_minor > 0`, `required_deliverables int > 0`, `cycle_starts_at`, `cycle_ends_at`, `partial_policy` (`PROPORTIONAL, ALL_OR_NOTHING`), `milestones jsonb`, `status` (STATE_MACHINES §12), `reservation_ledger_transaction_id NULL`, `version` | idx `(campaign_id, creator_id)` | Cannot be ACTIVE without reservation (MS §22.3) |
| `retainer_deliverables` | Spec · P3 | Submission counted toward a cycle | `id`, `retainer_agreement_id`, `cycle_index int`, `submission_id UNIQUE`, `status` (`COUNTED, VOIDED`), `counted_at` | `UNIQUE (retainer_agreement_id, cycle_index, submission_id)` | — |

## 7. Applications & submissions — REQ-17.*, REQ-19.*, REQ-20.*, REQ-29.05

### 7.1 Submission ER

```mermaid
erDiagram
    campaigns ||--o{ submissions : ""
    campaign_rule_versions ||--o{ submissions : "governs"
    creator_profiles ||--o{ submissions : ""
    social_accounts ||--o{ submissions : ""
    social_content ||--o{ submissions : ""
    submissions ||--o{ submission_reviews : ""
    submissions ||--o{ submission_comments : ""
    submissions ||--o{ submission_status_history : ""
    submissions ||--o{ submission_evidence : ""
    submissions ||--o{ submission_validation_results : ""
    submissions ||--o{ submission_metric_snapshots : ""
    submissions ||--o| fraud_assessments : "risk_assessment_id"
```

| Table | Tag · Phase | Purpose | Key columns | Constraints / indexes | Mutability |
|---|---|---|---|---|---|
| `campaign_applications` | Spec · P2 | Application-only campaigns (MS §17) | `id`, `campaign_id`, `creator_id`, `social_account_id NULL`, `message`, `portfolio_urls text[]`, `experience`, `answers jsonb`, `status` (`PENDING, ACCEPTED, DECLINED, WITHDRAWN, EXPIRED`), `decided_by NULL`, `decided_at`, `decline_reason`, `expires_at NULL`, `version` | `UNIQUE (campaign_id, creator_id) WHERE status='PENDING'`; idx `(campaign_id, status, created_at)` | Status per STATE_MACHINES §2 |
| `campaign_members` | Spec · P2 | Joined creators (MS §17) | `id`, `campaign_id`, `creator_id`, `joined_via` (`OPEN_JOIN, APPLICATION, INVITATION`), `application_id NULL`, `invitation_id NULL`, `accepted_rule_version_id FK`, `status` (Proposed `ACTIVE, LEFT, REMOVED`), `joined_at`, `left_at` | **`UNIQUE (campaign_id, creator_id)`** (MS §29) | Re-join = reactivate same row (DECISION) |
| `submissions` | Spec · P3 | Content submitted to a campaign | MS §29 fields: `id`, `campaign_id`, `campaign_rule_version_id`, `creator_id`, `social_account_id`, `social_content_id`, `canonical_url`, `submitted_at` (server time, MS §19), `published_at`, `review_status`, `verification_status` (Proposed `PENDING, VERIFIED, FAILED, MANUAL_REQUIRED`), `tracking_starts_at`, `tracking_ends_at`, `risk_assessment_id NULL`, `created_at`, `updated_at`, `version`; plus `rejection_reason_code`, `withdrawn_at`, `invalidated_reason` | Default (no stacking): `UNIQUE (social_content_id) WHERE review_status NOT IN ('REJECTED','WITHDRAWN')`; always `UNIQUE (campaign_id, social_content_id)`. idx `(campaign_id, review_status, submitted_at)`, `(creator_id, submitted_at DESC)` | Never hard-deleted; RESTRICT from allocations |
| `submission_reviews` | Spec · P3 · IMM | Each review action (MS §20) | `id`, `submission_id`, `reviewer_user_id`, `action` (`APPROVE, REJECT, REQUEST_CLARIFICATION, REQUEST_CORRECTION, FLAG, ESCALATE`), `reason_code`, `reason`, `internal_note`, `creator_feedback`, `expected_version`, `created_at` | `CHECK (action <> 'REJECT' OR reason IS NOT NULL)`; trigger: reviewer ≠ submission creator (MS §11) | Insert-only |
| `submission_comments` | Spec · P3 · SD | Timestamped video comments | `id`, `submission_id`, `author_user_id`, `visibility` (`INTERNAL, CREATOR_VISIBLE`), `body`, `video_timestamp_ms int NULL`, `edited_at` | idx `(submission_id, created_at)` | Internal comments never returned to creator |
| `submission_status_history` | Spec · P3 · IMM | Transition log for review + verification machines | `id`, `submission_id`, `machine` (`REVIEW, VERIFICATION`), `from_status`, `to_status`, `actor_type`, `actor_id`, `reason`, `created_at` | idx `(submission_id, created_at)` | Insert-only |
| `submission_evidence` | Spec · P3 | Manual/provider evidence (MS §18 manual path) | `id`, `submission_id`, `kind`, `file_id NULL`, `is_manual boolean`, `reviewed_by NULL`, `reviewed_at`, `review_outcome` | — | Manual evidence must be reviewed before eligibility |
| `submission_validation_results` | Spec · P3 · IMM | Automated checklist (MS §20) | `id`, `submission_id`, `check_key`, `check_version`, `result` (`PASS, FAIL, WARN, UNKNOWN`), `details jsonb`, `created_at` | idx `(submission_id)` | Assistive only (MS §20) |

## 8. Tracking snapshots — REQ-21.*

### `submission_metric_snapshots` — Spec · P3 · **IMM**
| Column | Type | Notes (MS §21) |
|---|---|---|
| id | uuid PK | |
| submission_id | uuid FK RESTRICT | |
| platform | platform | |
| metric_name | text | `VIEWS, LIKES, COMMENTS, SHARES` |
| metric_value | bigint NULL | **NULL = unavailable**; 0 = legitimate zero |
| metric_definition_version | text NOT NULL | Platform definitions not assumed equal |
| observed_at | timestamptz NOT NULL | |
| provider_source | text | e.g. `YOUTUBE_DATA_API`, `SANDBOX`, `MANUAL` |
| retrieval_status | text | `OK, UNAVAILABLE, RATE_LIMITED, PROVIDER_ERROR, NOT_FOUND, PRIVATE` |
| verification_status | text | `VERIFIED, UNVERIFIED, MANUAL_PENDING` |
| raw_evidence_ref | text NULL | Protected object key |
| job_operation_id | text UNIQUE | Repeated job ≠ duplicate snapshot |

Indexes: `(submission_id, metric_name, observed_at DESC)`. Partitioning by `observed_at` month: DECISION-DB-12 (volume unknown).

## 9. Rewards & earnings — REQ-22.*, REQ-27.*, REQ-29.06

| Table | Tag · Phase | Purpose | Key columns | Constraints / indexes | Mutability |
|---|---|---|---|---|---|
| `reward_calculations` | Spec · P3 · IMM | Deterministic calculation record (inputs + outputs) | `id`, `submission_id`, `campaign_id`, `rule_version_id`, `calculation_version`, `snapshot_ids uuid[]`, `eligible_cumulative_views bigint`, `excluded_views bigint`, `exclusion_reasons jsonb`, `eligible_cumulative_reward_minor`, `capped_cumulative_reward_minor`, `previous_net_gross_allocations_minor`, `newly_eligible_minor`, `operation_id UNIQUE`, `created_at` | idx `(submission_id, created_at)` | Insert-only; reproducible from inputs |
| `reward_allocations` | Spec · P3 · IMM | Money actually committed (MS §29 field list) | `id`, `submission_id`, `campaign_id`, `payout_round_id NULL`, `rule_version_id`, `calculation_version`, `eligible_views`, `gross_amount_minor`, `creator_fee_minor`, `deductions_minor`, `net_amount_minor`, `currency`, `status` (Proposed `POSTED, REVERSED`), `ledger_transaction_id FK NOT NULL`, `idempotency_key UNIQUE`, `created_at`; `reward_calculation_id FK`; `earning_record_id FK` | `CHECK (gross_amount_minor > 0)`, `CHECK (net_amount_minor = gross_amount_minor - creator_fee_minor - deductions_minor)`, all ≥ 0 | Insert-only; reversal = new linked allocation + compensating ledger tx (status change only via trigger-allowed `POSTED→REVERSED`) |
| `payout_rounds` | Spec · P3 | **Settlement round** (API calls it `settlement-rounds`; DECISION-DB-13 naming) | `id`, `campaign_id`, `round_number`, `period_start`, `period_end`, `metric_cutoff_at`, `rule_version_id`, `status` (STATE_MACHINES §11), `gross_minor`, `creator_fee_minor`, `deductions_minor`, `net_minor`, `hold_release_at`, `close_operation_id UNIQUE NULL`, `closed_at`, `version` | `UNIQUE (campaign_id, round_number)`; `CHECK (period_end > period_start)` | Totals frozen once CLOSED |
| `earning_records` | Spec · P3 | Creator-facing earning with its own state machine (MS §20). **One row per submission per settlement round** (Proposed, DECISION-DB-19); allocations within the round add to it | `id`, `creator_id`, `submission_id`, `campaign_id`, `payout_round_id`, `gross_minor`, `creator_fee_minor`, `deductions_minor`, `net_minor`, `status` (`NOT_ELIGIBLE, TRACKING, ACCRUED, PENDING_SETTLEMENT, ON_HOLD, AVAILABLE, REVERSED`), `hold_release_at NULL`, `version` | `UNIQUE (submission_id, payout_round_id)`; idx `(creator_id, status)`, `(status, hold_release_at) WHERE status='ON_HOLD'` | Amount columns = Σ of its allocations (trigger-checked); status changes post ledger tx in same DB transaction |
| `payout_holds` | Spec · P3 (ops P4) | Explicit hold with reason (MS §27, §28) | `id`, `subject_type` (`EARNING_RECORD, CREATOR, WITHDRAWAL, SUBMISSION`), `subject_id`, `reason_code` (`POST_SETTLEMENT_HOLD, FRAUD_INVESTIGATION, DISPUTE, VERIFICATION_REQUIRED, MANUAL`), `status` (STATE_MACHINES §13), `release_at NULL`, `fraud_case_id NULL`, `dispute_id NULL`, `created_by`, `released_by NULL`, `resolution`, `hold_ledger_transaction_id`, `release_ledger_transaction_id NULL`, `version` | idx `(subject_type, subject_id) WHERE status='ACTIVE'` | Release never solely by timer when blocking reasons exist |

## 10. Ledger — REQ-24.*, REQ-23.06–23.08

### 10.1 Ledger ER

```mermaid
erDiagram
    ledger_accounts ||--o{ ledger_entries : ""
    ledger_transactions ||--|{ ledger_entries : "≥2 entries, debits=credits"
    ledger_transactions ||--o| ledger_transactions : "reverses_transaction_id"
    ledger_accounts ||--|| balance_projections : "derived"
    reward_allocations }o--|| ledger_transactions : ""
    withdrawals }o--o{ ledger_transactions : "reserve / complete / release"
    payment_transactions }o--o| ledger_transactions : "funding confirmed"
    ledger_adjustment_requests }o--o| ledger_transactions : "maker-checker post"
    reconciliation_runs ||--o{ reconciliation_items : ""
```

| Table | Tag · Phase | Purpose | Key columns | Constraints / indexes | Mutability |
|---|---|---|---|---|---|
| `ledger_accounts` | Spec · P3 | Chart of accounts (MS §24 categories) | `id`, `code text UNIQUE`, `category` (`PROVIDER_CLEARING, BRAND_FUNDING_LIABILITY, CAMPAIGN_UNALLOCATED, CAMPAIGN_RESERVED, CREATOR_PENDING, CREATOR_HELD, CREATOR_AVAILABLE, CREATOR_WITHDRAWALS_PAYABLE, DEFERRED_PLATFORM_FEES, PLATFORM_FEE_REVENUE, PAYMENT_PROCESSING_EXPENSE, TAX_LIABILITY, REFUND_LIABILITY, RECONCILIATION_ADJUSTMENT`), `owner_type` (`PLATFORM, CAMPAIGN, CREATOR, ORGANIZATION, PROVIDER`), `owner_id NULL`, `currency`, `normal_balance` (`DEBIT, CREDIT`), `allow_negative boolean DEFAULT false`, `status` | `UNIQUE (category, owner_type, owner_id, currency)` | Never deleted. Chart to be validated by accountant (MS §24) |
| `ledger_transactions` | Spec · P3 · **IMM** | Journal header (MS §24 field list) | `id`, `event_type` (MS §24 17 event types, e.g. `CAMPAIGN_FUNDING_CONFIRMED … APPROVED_MANUAL_ADJUSTMENT`), `reference_type`, `reference_id`, `idempotency_key`, `currency`, `effective_at`, `created_at`, `actor_type` (`USER, SERVICE`), `actor_id`, `calculation_version NULL`, `reverses_transaction_id NULL FK self`, `audit_metadata jsonb`, `description` | **`UNIQUE (event_type, idempotency_key)`** (scope DECISION-DB-14); idx `(reference_type, reference_id)` | Insert-only |
| `ledger_entries` | Spec · P3 · **IMM** | Journal lines (MS §29 field list) | `id`, `transaction_id FK`, `account_id FK`, `entry_direction` (`DEBIT, CREDIT`), `amount_minor bigint`, `currency`, `created_at`; `sequence bigserial` (ordering) | **`CHECK (amount_minor > 0)`**; currency = transaction currency (trigger); **deferred constraint trigger: Σdebits = Σcredits per transaction, ≥2 entries**; idx `(account_id, sequence)` | Insert-only; FKs RESTRICT |
| `balance_projections` | Spec · P3 | Derived balance per account | `account_id PK FK`, `balance_minor bigint`, `last_entry_sequence bigint`, `updated_at` | `CHECK (balance_minor >= 0)` for non-`allow_negative` accounts (trigger) | Updated in the posting transaction; rebuildable from entries; reconciled nightly |
| `reconciliation_runs` | Spec · P3 | Reconciliation jobs | `id`, `type` (`LEDGER_INVARIANT, BUDGET, PAYMENT_PROVIDER, PAYOUT_PROVIDER`), `status` (`RUNNING, PASSED, FAILED, ERROR`), `started_at`, `finished_at`, `summary jsonb`, `triggered_by` | idx `(type, started_at DESC)` | Append-mostly |
| `reconciliation_items` | Spec · P3 | Discrepancies | `id`, `run_id`, `item_type`, `reference_type/id`, `expected_minor`, `actual_minor`, `status` (`MISMATCH, RESOLVED, ACCEPTED`), `resolution`, `resolved_by` | idx `(run_id)`, `(status) WHERE status='MISMATCH'` | A material mismatch blocks money movement (MS §50) |
| `ledger_adjustment_requests` | Implied (MS §11 maker-checker, §38 `/admin/ledger/adjustment-requests`) · P4 | Manual adjustments | `id`, `requested_by`, `approved_by NULL`, `reason NOT NULL`, `proposed_entries jsonb`, `status` (STATE_MACHINES §14), `ledger_transaction_id NULL`, `version` | **`CHECK (approved_by IS NULL OR approved_by <> requested_by)`** | Posted only after independent approval |

## 11. Payments, wallet, withdrawals — REQ-25.*, REQ-26.*, REQ-46.02 (all P4; real money FEATURE_GATED, D-013)

| Table | Tag | Purpose | Key columns | Constraints / indexes | Mutability |
|---|---|---|---|---|---|
| `payment_quotes` | Spec | Expiring funding/top-up quote (MS §25) | `id`, `campaign_id`, `organization_id`, `quote_type` (`FUNDING, TOPUP`), `reward_budget_minor`, `brand_fee_minor`, `tax_minor`, `processing_charge_minor`, `total_minor`, `settings_versions jsonb`, `tax_profile_version_id`, `is_simulated_tax boolean`, `expires_at`, `accepted_at`, `status` (`OPEN, ACCEPTED, EXPIRED, SUPERSEDED`) | `CHECK (total_minor = reward_budget_minor + brand_fee_minor + tax_minor + processing_charge_minor)` | Amounts immutable after creation |
| `payment_orders` | Spec | Provider order | `id`, `quote_id UNIQUE`, `organization_id`, `provider`, `provider_order_id UNIQUE`, `amount_minor`, `currency`, `status` (payment machine, MS §25), `version` | idx `(organization_id, created_at)` | Status per STATE_MACHINES §6 |
| `payment_transactions` | Spec | Provider payment attempts/captures | `id`, `payment_order_id`, `provider_payment_id UNIQUE`, `status`, `amount_minor`, `currency`, `method`, `captured_at`, `ledger_transaction_id NULL` | — | RESTRICT |
| `payment_refunds` | Spec | Refunds | `id`, `payment_transaction_id`, `provider_refund_id UNIQUE NULL`, `amount_minor > 0`, `reason`, `status` (STATE_MACHINES §15), `requested_by`, `approved_by`, `ledger_transaction_id NULL`, `version` | Σ refunds ≤ captured − owed-to-creators (app + reconciliation) | — |
| `payment_disputes` | Spec | Chargebacks | `id`, `payment_transaction_id`, `provider_dispute_id UNIQUE`, `amount_minor`, `status` (Proposed `OPEN, UNDER_REVIEW, WON, LOST, CLOSED`), `opened_at`, `resolved_at` | — | — |
| `payout_accounts` | Spec · SD | Creator payout destination (bank/UPI) | `id`, `creator_id`, `method` (`BANK_ACCOUNT, UPI`), `status` (`PENDING_VERIFICATION, VERIFIED, REJECTED, DISABLED`), `is_default`, `current_version_id`, `cooling_period_ends_at`, `deleted_at`, `version` | `UNIQUE (creator_id) WHERE is_default AND deleted_at IS NULL` | Soft delete only (withdrawals reference versions) |
| `payout_account_versions` | Implied (MS §29 `payout_account_version_id`) · IMM | Snapshot of destination details | `id`, `payout_account_id`, `version_number`, `beneficiary_name`, `account_number_encrypted bytea`, `account_last4`, `ifsc`, `upi_id_encrypted bytea`, `upi_masked`, `verification_status`, `verified_at`, `provider_destination_ref`, `created_at` | `UNIQUE (payout_account_id, version_number)`; idx on hashed account/UPI for "shared payout destination" fraud signal (MS §28) | Insert-only |
| `withdrawal_quotes` | Implied (MS §37 `/withdrawals/quote`) | Fee/deduction preview | `id`, `creator_id`, `amount_minor`, `fee_minor`, `deduction_minor`, `net_minor`, `expires_at`, `consumed_at` | — | — |
| `withdrawals` | Spec | Withdrawal (MS §29 field list) | `id`, `creator_id`, `payout_account_version_id`, `quote_id`, `requested_amount_minor`, `fee_amount_minor`, `deduction_amount_minor`, `net_amount_minor`, `currency`, `status` (MS §20), `provider_reference UNIQUE NULL`, `idempotency_key`, `requested_at`, `completed_at`, `reviewed_by`, `reservation_ledger_transaction_id`, `version` | **`UNIQUE (creator_id, idempotency_key)`**; `CHECK (net_amount_minor = requested_amount_minor - fee_amount_minor - deduction_amount_minor)`, all ≥0; idx `(status, requested_at)` | Never deleted |
| `payout_attempts` | Spec · IMM-ish | Provider submissions | `id`, `withdrawal_id`, `attempt_number`, `provider_reference UNIQUE`, `status` (Proposed `SUBMITTED, PENDING, SUCCEEDED, FAILED, UNKNOWN`), `request_meta jsonb`, `response_meta jsonb`, `created_at`, `resolved_at` | `UNIQUE (withdrawal_id, attempt_number)`; **`UNIQUE (withdrawal_id) WHERE status IN ('SUBMITTED','PENDING','UNKNOWN')`** (one in-flight; MS §26) | New attempt only after definitive failure |
| `invoices` | Spec · IMM after issue | Receipts/invoices/credit notes | `id`, `series`, `number`, `type` (`RECEIPT, INVOICE, CREDIT_NOTE`), `organization_id`, `payment_order_id NULL`, `original_invoice_id NULL`, `amounts jsonb`, `tax_breakdown jsonb`, `issued_at`, `file_id`, `status` (`DRAFT, ISSUED, VOID_BY_CREDIT_NOTE`) | `UNIQUE (series, number)` | Corrections via credit note (MS §46) |
| `tax_records` | Spec · IMM | Tax computed per event | `id`, `subject_type/id`, `tax_profile_version_id`, `tax_code` (configurable, not hardcoded), `base_minor`, `rate_bps`, `amount_minor`, `is_simulated boolean`, `ledger_transaction_id` | — | D-013 simulated profile labelled |
| `tax_profiles` | Implied (MS §46 configurable tax engine) | Versioned tax configuration | `id`, `key`, `version`, `rules jsonb`, `is_simulated`, `approved_by`, `effective_from` | `UNIQUE (key, version)` | Insert-only versions; could live in `platform_settings` (DECISION-DB-15) |

## 12. Fraud/risk, notifications, support, audit, settings, flags, idempotency, outbox, webhooks, jobs

### 12.1 Fraud & risk — REQ-28.*, REQ-46.03

| Table | Tag · Phase | Purpose | Key columns | Constraints | Mutability |
|---|---|---|---|---|---|
| `fraud_signals` | Spec · P3 · IMM | Explainable signal observations | `id`, `subject_type/id`, `signal_key`, `signal_version`, `value jsonb`, `weight int`, `evidence_ref`, `observed_at` | idx `(subject_type, subject_id)` | Insert-only |
| `fraud_assessments` | Spec · P3 · IMM | Score snapshot | `id`, `subject_type/id`, `score int CHECK (score BETWEEN 0 AND 100)`, `risk_level` (`LOW, MEDIUM, HIGH`), `thresholds_setting_version_id`, `confidence` (Proposed `LOW, MEDIUM, HIGH`), `evidence_availability` (Proposed `FULL, PARTIAL, MINIMAL`), `engine_version`, `signal_ids uuid[]`, `created_at` | — | New assessment per run; never overwrite |
| `fraud_cases` | Spec · P4 (foundation P3) | Investigation | `id`, `subject_type/id`, `assessment_id`, `status` (STATE_MACHINES §16), `assignee_user_id`, `resolution`, `decided_by`, `decided_at`, `version` | — | — |
| `fraud_reviews` | Spec · P4 · IMM | Review actions/notes on a case | `id`, `fraud_case_id`, `reviewer_user_id`, `action`, `notes`, `created_at` | — | Insert-only |
| `disputes` | Spec · P4 | Creator disputes/appeals of rejection or hold (MS §28, §36 appeals, §44) | `id`, `raised_by_user_id`, `subject_type` (`SUBMISSION_REJECTION, EARNING_HOLD, WITHDRAWAL, OTHER`), `subject_id`, `reason`, `status` (STATE_MACHINES §17), `resolution`, `resolved_by`, `version` | `UNIQUE (subject_type, subject_id) WHERE status IN ('OPEN','UNDER_REVIEW')` | — |
| `kyc_profiles` | Spec · P4 | KYC state per user | `id`, `user_id UNIQUE`, `status` (STATE_MACHINES §18), `legal_name`, `pan_encrypted bytea`, `pan_last4`, `provider`, `provider_ref`, `verified_at`, `expires_at NULL`, `version` | — | Support role cannot decrypt (MS §11) |
| `kyc_verifications` | Spec · P4 · IMM | Each KYC attempt | `id`, `kyc_profile_id`, `attempt_number`, `document_type`, `document_file_id` (private bucket), `provider_check_ref`, `result`, `reviewed_by`, `reason`, `created_at` | `UNIQUE (kyc_profile_id, attempt_number)` | Insert-only |

### 12.2 Notifications & support — REQ-41.*, REQ-44.10 (P2)

| Table | Tag | Key columns | Constraints |
|---|---|---|---|
| `notifications` | Spec | `id`, `user_id`, `type` (24 types MS §41), `title`, `body`, `data jsonb` (no sensitive financial detail for non-secure channels), `read_at`, `deleted_at`, `dedupe_key`, `created_at` | `UNIQUE (user_id, dedupe_key)`; idx `(user_id, created_at DESC) WHERE deleted_at IS NULL`, `(user_id) WHERE read_at IS NULL` |
| `notification_preferences` | Spec | `user_id`, `type`, `channel` (`IN_APP, EMAIL, SMS, PUSH`), `enabled` | `PK (user_id, type, channel)`; mandatory security notices not disable-able |
| `notification_deliveries` | Implied (MS §41 dedupe, `email-delivery` queue) | `id`, `notification_id NULL`, `channel`, `recipient_hash`, `template_key`, `status`, `provider_message_id`, `attempts`, `sent_at` | `UNIQUE (notification_id, channel)` |
| `support_tickets` | Spec | `id`, `requester_user_id`, `organization_id NULL`, `category` (incl. `COPYRIGHT`, `COMPLAINT`), `subject`, `status` (Proposed `OPEN, PENDING_USER, PENDING_SUPPORT, ESCALATED, RESOLVED, CLOSED`), `assignee_user_id`, `priority`, `version` | idx `(status, created_at)` |
| `support_messages` | Spec | `id`, `ticket_id`, `author_user_id`, `is_internal_note boolean`, `body`, `attachment_file_ids uuid[]`, `created_at` | Internal notes hidden from requester |
| `files` | Implied (MS §45 file storage) | `id`, `owner_user_id`, `organization_id NULL`, `bucket`, `object_key UNIQUE`, `mime_type`, `size_bytes`, `sha256`, `malware_scan_status` (`PENDING, CLEAN, INFECTED, SKIPPED_NO_PROVIDER`), `visibility` (`PRIVATE, PUBLIC`), `deleted_at` | Private by default; presigned access |

### 12.3 `audit_logs` — Spec · **P1** · **IMM** — REQ-16.08, REQ-38, REQ-45.02

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| occurred_at | timestamptz NOT NULL DEFAULT now() | |
| actor_type | text NOT NULL | `USER, SYSTEM, WORKER, PROVIDER_WEBHOOK` |
| actor_user_id | uuid NULL FK users RESTRICT | |
| actor_role_context | text NULL | role/workspace used |
| organization_id | uuid NULL | tenant scoping |
| action | text NOT NULL | e.g. `auth.login.succeeded`, `campaign.status.changed`, `setting.published` |
| target_type / target_id | text / uuid NULL | |
| before / after | jsonb NULL | Redacted (MS §45) |
| reason | text NULL | Required for admin actions (MS §38) — enforced in app |
| request_id | text NULL | Correlation ID (MS §50) |
| ip_hash / user_agent | bytea / text | |
| metadata | jsonb | |

Indexes: `(target_type, target_id, occurred_at DESC)`, `(actor_user_id, occurred_at DESC)`, `(organization_id, occurred_at DESC)`, `(action, occurred_at DESC)`. Insert-only (trigger + no UPDATE/DELETE grant). Partitioning/retention: DECISION-DB-16. Optional hash chain for tamper evidence: DECISION-DB-16.

### 12.4 `platform_settings` — Spec · **P1** · versioned, IMM per version — REQ-23.02, REQ-43.02, REQ-43.03

Each row is one immutable version of one setting.

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| key | text NOT NULL | e.g. `campaign.min_reward_budget_minor`, `withdrawal.min_amount_minor`, `fee.brand_platform_bps`, `fee.creator_service_bps`, `fee.verified_agency_bps`, `submission.window_minutes`, `cpm.tracking_period_days`, `settlement.earning_period_days`, `settlement.post_hold_days`, `fraud.thresholds`, `maintenance.mode` |
| version | integer NOT NULL | |
| value | jsonb NOT NULL | Amounts as decimal strings of paise |
| value_schema | text | Zod schema id for validation |
| is_financial | boolean | Financial keys need approval + impact preview (MS §43) |
| is_test_only | boolean NOT NULL | **true for all MS §23 seeded defaults (D-013)** |
| status | text | `DRAFT, PENDING_APPROVAL, PUBLISHED, SUPERSEDED, REJECTED` |
| effective_from | timestamptz NULL | Prospective only (MS §43) |
| created_by / approved_by | uuid FK users | `CHECK (approved_by IS NULL OR approved_by <> created_by)` for financial keys |
| reason | text NOT NULL | |
| created_at / published_at | timestamptz | |

Constraints: `UNIQUE (key, version)`; `CHECK (effective_from IS NULL OR status <> 'PUBLISHED' OR effective_from >= published_at)` (no retroactive effect). Effective value = latest `PUBLISHED` with `effective_from <= now()`. Rows are never updated except `status` progression via trigger-allowed transitions. Campaign rule versions store the setting version ids they used (no retroactive change, MS §23).
Production guard: application refuses to boot in production with any `is_test_only=true` financial setting effective while real-money flag is on (Proposed, D-013).

### 12.5 `feature_flags` — Spec · **P1** — REQ-43.02, REQ-25.06

Columns: `id`, `key text UNIQUE` (seed, all off by default: `payments.real_money`, `payouts.real_money`, `auth.phone_otp`, `social.tiktok`, `social.facebook`, `social.x`, `referrals.rewards`, `placements.paid`, `subscriptions`, `agency.fee_tiers` — from MS §18, §25, §44, D-003), `description`, `enabled boolean NOT NULL DEFAULT false`, `targeting jsonb` (environments, org/user allowlist), `is_kill_switch boolean`, `requires_approval boolean` (money flags), `updated_by`, `updated_at`, `version`. Every change → `audit_logs` with reason. History via audit log (or implied `feature_flag_versions`: DECISION-DB-17).

### 12.6 `idempotency_records` — Spec · **P1** — REQ-39.01–39.02

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| scope_type / scope_id | text / uuid | e.g. `USER` + user id, `ORGANIZATION` + org id |
| operation | text NOT NULL | e.g. `POST /withdrawals` |
| idempotency_key | text NOT NULL | client-supplied `Idempotency-Key` |
| request_fingerprint | bytea NOT NULL | SHA-256 of canonical body + path params |
| status | text | `IN_PROGRESS, COMPLETED` |
| response_status | integer NULL | |
| response_body | jsonb NULL | Redacted of secrets |
| resource_type / resource_id | text / uuid NULL | |
| locked_until | timestamptz NULL | Recover crashed IN_PROGRESS |
| created_at / completed_at / expires_at | timestamptz | Retention: Not specified — decision needed |

Constraint: **`UNIQUE (scope_type, scope_id, operation, idempotency_key)`**. Same key + same fingerprint → stored response; different fingerprint → 409 `IDEMPOTENCY_CONFLICT`. Row written inside the business transaction (MS §39 step 12).

### 12.7 `outbox_events` — Spec · **P1** — REQ-39.03

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | also the consumer dedupe id |
| aggregate_type / aggregate_id | text / uuid | |
| event_type | text NOT NULL | e.g. `user.registered`, `campaign.activated` |
| payload | jsonb NOT NULL | No secrets/PII beyond ids |
| headers | jsonb | `request_id`, `actor` |
| occurred_at | timestamptz NOT NULL | |
| available_at | timestamptz NOT NULL DEFAULT now() | backoff scheduling |
| status | text | `PENDING, DISPATCHED, FAILED, DEAD` |
| attempts | integer DEFAULT 0 | |
| last_error | text NULL | |
| dispatched_at | timestamptz NULL | |

Indexes: `(available_at, id) WHERE status IN ('PENDING','FAILED')`; `(aggregate_type, aggregate_id, occurred_at)`. Inserted in the same transaction as the state change; relay uses `FOR UPDATE SKIP LOCKED` (BACKGROUND_JOBS §4). Dispatched rows retained: DECISION.

### 12.8 Webhooks — P4 (payments) / P3 if social webhooks are used

| Table | Tag | Key columns | Constraints |
|---|---|---|---|
| `webhook_events` | Spec | `id`, `provider`, `provider_event_id`, `event_type`, `signature_valid boolean`, `received_at`, `payload jsonb` (protected), `processing_status` (`RECEIVED, PROCESSED, IGNORED_DUPLICATE, FAILED, REJECTED_SIGNATURE`), `processed_at`, `attempts`, `last_error` | **`UNIQUE (provider, provider_event_id)`** (MS §29) |
| `webhook_delivery_attempts` | Spec | `id`, `webhook_event_id`, `attempt_number`, `started_at`, `outcome`, `error` | `UNIQUE (webhook_event_id, attempt_number)`. Meaning ambiguous (inbound processing vs outbound delivery): DECISION-DB-18 |

### 12.9 `job_runs` — Implied (MS §38 `/admin/jobs`, `/admin/jobs/:id/retry`; MS §40 dead-letter, monitoring) · DECISION-DB-09
Columns: `id`, `queue`, `job_name`, `operation_id`, `status` (`DEAD_LETTERED, RETRIED, DISCARDED`), `attempts`, `last_error`, `payload_redacted jsonb`, `dead_lettered_at`, `retried_by`, `retried_at`. `UNIQUE (queue, operation_id)`. Live job state stays in Redis/BullMQ; this table keeps a durable record of dead-lettered jobs and authorized manual retries.

### 12.10 Extended features (MS §44) — Implied

| Table | Phase | Note |
|---|---|---|
| `campaign_templates` | P2 | Brand templates / duplication source |
| `saved_creator_lists`, `saved_creator_list_items` | P2 | Brand saved lists |
| `referrals` | P2 (links) / rewards FEATURE_GATED | Rewards need eligibility, anti-abuse, budget backing (MS §44) |
| `featured_placements` | P2, paid FEATURE_GATED | |
| `report_exports` | P2–P4 | `report-generation` queue output, access-restricted (MS §14) |

## 13. Phase 1 table set (authoritative list)

| Table | Status in spec | Note |
|---|---|---|
| users, user_profiles, auth_sessions, refresh_tokens, email_verifications, phone_verifications, password_reset_tokens, two_factor_credentials | Spec | phone OTP FEATURE_GATED |
| user_credentials, user_oauth_identities, two_factor_recovery_codes | Implied | |
| oauth_states | Spec (social group) | Moved to P1 for Google sign-in |
| legal_acceptances | Implied | DECISION-DB-05 |
| roles, permissions, role_permissions, user_roles | Spec | |
| organizations, organization_members, organization_invitations | Spec | |
| audit_logs, platform_settings, feature_flags, idempotency_records, outbox_events | Spec | |

Not in P1 although REQ-29.01/29.02 say "1": `creator_profiles` (P2, creator onboarding REQ-12.02), `organization_brands`, `agency_clients` (P2) — see DECISION-DB-03.


### 13a. As implemented in Phase 1 (migration `20261127112513_foundation`)

The code (`packages/database/prisma/schema.prisma` + migration SQL) is the source of truth; where it differs from the plan above:

| Difference | Implemented | Why / follow-up |
|---|---|---|
| `creator_profiles`, `organization_brands`, `agency_clients` | **Created in Phase 1** (minimal columns) | REQ-29.01/29.02 mark them Phase 1 and signup needs `creator_profiles`; onboarding columns arrive in Phase 2. Resolves DECISION-DB-03 in favour of P1 tables. |
| `user_credentials` (implied) | **Not created**; Argon2id hash is `users.password_hash` | MS §29 lists no credentials table. Can be split out later without API change. |
| `user_oauth_identities`, `oauth_states`, `two_factor_recovery_codes`, `legal_acceptances` | **Not created** | Google sign-in and 2FA are FEATURE_DISABLED in Phase 1; recovery codes are a `text[]` column on `two_factor_credentials`. Terms acceptance is validated at registration but **not yet persisted** (open: DECISION-DB-05). |
| `organizations.type` (brand/agency) | Added | Needed for role validation; not in MS §29 (flagged by API doc). |
| DB-level guards | CHECKs (normalized email, slugs, E.164, counters, versions), partial unique indexes (`user_roles` active grant, pending invitation per email, pending outbox), append-only triggers on `audit_logs` and `platform_settings` | Verified by `packages/database/src/db.integration.test.ts`. |

## 14. Migration policy — REQ-29.09, EP §4 Phase 1

| # | Rule |
|---|---|
| M-1 | Schema source: Prisma schema in `packages/database`; **every migration is a reviewed SQL file** (`prisma migrate dev --create-only`, then hand-edited). Constraints Prisma cannot express (CHECKs, partial unique indexes, triggers, deferred constraint triggers, grants, `citext`) are written in the same migration SQL. |
| M-2 | One migration per logical change; filename `YYYYMMDDHHMMSS_<slug>`; never edit a migration after it has run in any shared environment. |
| M-3 | **Forward-only in staging/production.** No `migrate reset`/down migrations in prod. Rollback = a new forward migration. Local dev may reset. |
| M-4 | **No destructive change without a written plan** (drop/rename column or table, type narrowing, adding NOT NULL to populated column, enum value removal): expand → backfill → switch reads/writes → contract, across separate releases, with a backup taken and restore verified first. Plan recorded in DECISIONS.md. |
| M-5 | Financial/immutable tables (ledger, allocations, snapshots, audit, rule versions, settings versions): no `UPDATE`/`DELETE` backfills ever; corrections are compensating inserts. |
| M-6 | Large-table index creation uses `CREATE INDEX CONCURRENTLY` in its own non-transactional migration. |
| M-7 | Migrations run by a dedicated migration role; the application role gets least-privilege grants (no DDL; no UPDATE/DELETE on IMM tables) (MS §45). |
| M-8 | CI: apply all migrations to an empty DB, run schema-drift check (`prisma migrate diff`), run constraint tests (positive amounts, balanced journals, immutability triggers, uniqueness). |
| M-9 | Seed data: dev/test only, deterministic, labeled; MS §23 defaults seeded with `is_test_only=true` (D-013). No seed runs in production except roles/permissions/system ledger accounts via migration. |
| M-10 | Every migration PR states: tables touched, lock impact, backfill plan, rollback-forward plan, feature-matrix REQ IDs. |

## 15. Decisions needed (DB)

| ID | Question |
|---|---|
| DECISION-DB-01 | UUID v4 (`gen_random_uuid()`) vs app-generated UUIDv7 (better index locality). |
| DECISION-DB-02 | Postgres enum types vs `text` + `CHECK`. |
| DECISION-DB-03 | `organization_brands` / `agency_clients` / `creator_profiles` in P2 (brief: P1 = foundation only) vs P1 (REQ-29.01/29.02, and REQ-34.03 org-brands API is marked P1). Recommendation: move `organization_brands` to P1 if REQ-34.03 stays P1. |
| DECISION-DB-04 | Must a verified phone number be unique across users? |
| DECISION-DB-05 | `legal_acceptances` (implied) in P1 for registration terms acceptance? |
| DECISION-DB-06 | Store IP as salted hash vs raw (security forensics vs minimisation, MS §28/§45). |
| DECISION-DB-07 | `oauth_states` in Postgres vs Redis TTL keys. |
| DECISION-DB-08 | One role per org membership vs multiple. |
| DECISION-DB-09 | Durable `job_runs` table: needed? which phase? |
| DECISION-DB-10 | `campaign_categories`: global lookup (proposed) vs campaign↔category join table (multi-category campaigns). |
| DECISION-DB-11 | How paid-out rewards are excluded from the budget invariant (MS §23 "historical paid rewards must not be counted again"): separate `paid_out_minor` outside the equality (proposed) — confirm with accountant. |
| DECISION-DB-12 | Partitioning for snapshots/audit/ledger entries — volume not specified. |
| DECISION-DB-13 | Name: `payout_rounds` (MS §29) vs `settlement_rounds` (MS §37 API). Proposed: keep table name from §29, API exposes "settlement rounds". |
| DECISION-DB-14 | Scope of ledger idempotency uniqueness: global vs per `event_type` vs per reference. |
| DECISION-DB-15 | Tax configuration in `tax_profiles` (implied) vs `platform_settings`. |
| DECISION-DB-16 | Audit log retention period, partitioning, hash-chain tamper evidence. |
| DECISION-DB-17 | Feature-flag history: audit log only vs `feature_flag_versions` table. |
| DECISION-DB-19 | Earning-record granularity: one row per (submission, settlement round) (proposed) vs one per submission vs one per allocation. Spec's single earnings state list does not fit multi-round CPM tracking with one row per submission. |
| DECISION-DB-18 | Meaning of `webhook_delivery_attempts` (inbound processing attempts — proposed — vs outbound webhooks to brands, which the spec does not otherwise mention). |
| — | TTLs/limits not specified: session idle/absolute lifetime, refresh-token lifetime, email/reset token TTL, OTP length/TTL/attempts, lockout thresholds, invitation expiry, application expiry, idempotency-record retention, outbox retention. |
