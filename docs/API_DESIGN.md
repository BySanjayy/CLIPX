# CLIPX — API Design

> **Status:** Phase 1 planning document (REQ-03.09). Nothing implemented. Source of truth: `docs/MASTER_SPECIFICATION.md` (MS). Where the spec is silent the text says **"Not specified — decision needed"** and any value given is a *proposal* (marked **[P]**) pending user approval. Machine-readable contract: `docs/OPENAPI.yaml`. Role/permission detail: `docs/PERMISSIONS_MATRIX.md`. Security controls: `docs/SECURITY.md`.

## 1. Conventions

### 1.1 Base URL and versioning
| Item | Rule | Source |
|---|---|---|
| Base path | `/api/v1` | MS §30, REQ-30.01 |
| Versioning | URI major version (`/v1`). Breaking changes → `/api/v2`; additive changes (new optional fields, new endpoints, new enum values announced in advance) stay in v1. | Base path from MS §30; deprecation policy **Not specified — decision needed** ([P] `Deprecation`/`Sunset` headers, ≥ 90 days notice) |
| Health endpoints | `GET /health/live`, `GET /health/ready` | MS §50. Whether mounted at root or under `/api/v1`: **Not specified — decision needed** ([P] root, outside version prefix). Detailed internal health info must be protected (MS §50). |
| Contract | OpenAPI 3.1 generated from / checked against shared Zod contracts in `packages/contracts` | MS §5 (REQ-05.03), MS §6 (REQ-06.04) |

### 1.2 Resource naming
- Plural nouns for collections (`/campaigns`, `/organizations`); `:id` path params (OpenAPI writes `{id}`). MS §30.
- **Explicit action endpoints** for meaningful state transitions: `POST /<resource>/:id/<verb>` (e.g. `/campaigns/:id/publish`, `/submissions/:id/approve`). Never transition state through a generic `PATCH status`. MS §30, §35, §36.
- `me` aliases the authenticated principal (`/me`, `/creators/me`); creator identity is derived from authentication, never from a body field. MS §36 (REQ-36.06).
- JSON field casing: camelCase (as in all MS §33–§37 examples). Path segments: lower-kebab-case (as in spec: `logout-all`, `rule-versions`).
- Enum values: UPPER_SNAKE_CASE (MS examples: `YOUTUBE`, `CPM`, `UNDER_REVIEW`).
- IDs: opaque strings. Format (UUIDv7 / ULID / prefixed like `org_001` in examples) **Not specified — decision needed** ([P] prefixed ULID, e.g. `org_01J…`).
- Timestamps: ISO-8601 UTC with `Z` (MS §30 examples); display in Asia/Kolkata is a client concern (MS §46, REQ-29.10).

### 1.3 Money (D-012)
- Amount fields end in `Minor` and carry integer **paise** serialized as **decimal strings** matching `^-?[0-9]+$` (MS §35 "All financial amounts in this example are represented in paise"; `"rewardBudgetMinor": "5000000"`).
- Every amount travels with `currency` (ISO-4217; `INR` initially). No floats anywhere in financial paths.
- Negative values allowed only where semantically meaningful (e.g. adjustments); positivity enforced per field.

### 1.4 Envelopes (MS §30, REQ-30.03)
Success:
```json
{ "success": true, "data": {}, "meta": { "requestId": "req_01", "timestamp": "2026-11-27T10:00:00Z" } }
```
Error:
```json
{ "success": false, "error": { "code": "CAMPAIGN_BUDGET_EXHAUSTED", "message": "This campaign has no remaining reward budget.", "details": {}, "requestId": "req_01" } }
```
- `204` responses have no body (MS §30).
- `error.details` for validation errors [P]: `{ "fields": [{ "path": "email", "issue": "INVALID_FORMAT" }] }` — shape **Not specified — decision needed**.
- Never expose stack traces or secrets (MS §30). `message` is user-safe; clients map `code` to localized copy (MS §39 "Translate errors into clear user-facing messages").

### 1.5 HTTP status codes (MS §30, REQ-30.04)
200 OK · 201 Created · 202 Accepted (async) · 204 No Content · 400 invalid request · 401 auth required · 403 permission denied · 404 not found / unavailable (also used to avoid leaking existence of other tenants' objects [P]) · 409 state conflict / duplicate · 422 business validation failure · 429 rate limited · 500 internal · 503 temporarily unavailable.

### 1.6 Stable error codes
**Spec-defined (MS §39, REQ-39.04)** — 29 codes in the spec text (FEATURE_MATRIX REQ-39.04 says "31 listed"; actual count is 29 — matrix note needs correcting):

| Area | Codes |
|---|---|
| Auth / access | `AUTH_REQUIRED` (401), `INVALID_CREDENTIALS` (401), `PERMISSION_DENIED` (403), `ACCOUNT_SUSPENDED` (403), `ORGANIZATION_ACCESS_DENIED` (403) |
| Campaign | `CAMPAIGN_NOT_ACTIVE`, `CAMPAIGN_NOT_FUNDED`, `CAMPAIGN_BUDGET_EXHAUSTED` (422), `CAMPAIGN_VERSION_CONFLICT` (409) |
| Joining | `ALREADY_JOINED` (409), `APPLICATION_REQUIRED`, `CREATOR_NOT_ELIGIBLE` (422) |
| Social / content | `UNSUPPORTED_PLATFORM`, `INVALID_CONTENT_URL` (400/422), `SOCIAL_ACCOUNT_NOT_CONNECTED`, `SOCIAL_OWNERSHIP_MISMATCH`, `SOCIAL_METRICS_UNAVAILABLE` (422/503) |
| Submission | `SUBMISSION_WINDOW_EXPIRED` (422), `DUPLICATE_SUBMISSION` (409), `INVALID_SUBMISSION_TRANSITION` (409) |
| Wallet / payout | `INSUFFICIENT_AVAILABLE_BALANCE`, `KYC_REQUIRED`, `PAYOUT_ACCOUNT_UNVERIFIED`, `PAYOUT_ON_HOLD` (422), `WITHDRAWAL_ALREADY_PROCESSED` (409) |
| Payments / infra | `PAYMENT_AMOUNT_MISMATCH` (422), `INVALID_WEBHOOK_SIGNATURE` (401 [P]), `IDEMPOTENCY_CONFLICT` (409), `PROVIDER_UNAVAILABLE` (503) |

HTTP statuses per code are **[P]** (spec lists codes but not their statuses).

**Generic codes — not in spec, needed by the conventions above [P] (decision needed):** `VALIDATION_FAILED` (400), `NOT_FOUND` (404), `CONFLICT` (409), `RATE_LIMITED` (429), `CSRF_TOKEN_INVALID` (403), `EMAIL_NOT_VERIFIED` (403), `TWO_FACTOR_REQUIRED` (401), `SESSION_REVOKED` (401), `TOKEN_INVALID_OR_EXPIRED` (400), `IDEMPOTENCY_KEY_REQUIRED` (400), `IDEMPOTENCY_IN_PROGRESS` (409), `FEATURE_DISABLED` (403/404, REQ-09.X01), `MAINTENANCE_MODE` (503, MS §43), `INTERNAL_ERROR` (500), `SERVICE_UNAVAILABLE` (503). Codes are append-only once published; never repurposed.

### 1.7 Request IDs and correlation
- Every response carries `meta.requestId` / `error.requestId` (MS §30) and request correlation IDs in logs (MS §50).
- [P] Header `X-Request-Id`: server generates (`req_` + ULID); an inbound value from a trusted edge/proxy may be accepted if it matches `^[A-Za-z0-9_-]{8,64}$`, otherwise replaced. Echoed in the response header. Header name **Not specified — decision needed**.

### 1.8 Pagination, filtering, sorting (MS §35, REQ-35.01)
- **Cursor pagination** with `limit` and opaque `cursor` (MS §35 discovery query). Offset pagination is not used for list endpoints [P].
- `limit`: [P] default 24 (spec example), max 100 — max **Not specified — decision needed**.
- Response [P]: `meta.pagination = { "limit": 24, "nextCursor": "…" | null, "hasMore": true }`. Total counts are not returned by default [P] (expensive; leaks size). Shape **Not specified — decision needed**.
- **Stable sorting with unique tie-breakers** (MS §35): every sort appends the primary key (e.g. `createdAt DESC, id DESC`). Cursor encodes the sort tuple; cursors are signed/opaque [P] and invalid if the sort/filter changes.
- **Filtering**: flat, validated query parameters (MS §35 example: `search`, `platform`, `rewardModel`, `contentType`, `minBudgetMinor`, `sort`, `limit`, `cursor`). Unknown parameters → `400 VALIDATION_FAILED` [P]. Multi-value: repeated param or comma list — **Not specified — decision needed** ([P] comma list).
- `sort`: named sort keys (`newest`, per MS §35), not raw column names [P].

### 1.9 Idempotency (MS §37, §39, REQ-39.01–03)
- Header `Idempotency-Key` (MS §37 example). **Required for money-moving operations** (MS §37). Recommended set of endpoints marked `Key-req` in §2.
- Key scope [P]: (`principal user id`, `method`, `route template`, `key`). DB uniqueness on scoped key (REQ-29.09 "scoped idempotency keys").
- Format [P]: 8–128 chars `^[A-Za-z0-9_.:-]+$`; client-generated (UUID recommended).
- Request fingerprint = hash of canonical body + route params (MS §39 "check request fingerprint").
- **Same key + same payload → return the stored previous result** (status + body). **Same key + different payload → `409 IDEMPOTENCY_CONFLICT`** (MS §39).
- Concurrent duplicate while first is in flight → [P] `409 IDEMPOTENCY_IN_PROGRESS` with `Retry-After`.
- Retention window of stored results: **Not specified — decision needed** ([P] ≥ 24 h; financial ops ≥ 30 days).
- Missing key on a `Key-req` endpoint → [P] `400 IDEMPOTENCY_KEY_REQUIRED`.
- Webhooks use the **provider event ID** as the idempotency key (REQ-29.09 "unique provider event IDs").
- Pipeline order (MS §39): authenticate → validate schema → authorize → check key → check fingerprint → begin tx → lock rows → validate state → domain op → post ledger → audit + outbox → store idempotency result → commit → respond. No DB transaction held open across slow external APIs; external side effects via transactional outbox; idempotent consumers.
- Optimistic concurrency on review/state actions via `expectedVersion` in body (MS §36) → `409 CAMPAIGN_VERSION_CONFLICT` / `INVALID_SUBMISSION_TRANSITION` on mismatch.

### 1.10 Rate limits
- Required on every API (MS §30) and specifically on login, password reset and OTP (MS §31); excessive API usage, credential stuffing and brute force must be mitigated (MS §45). Redis-backed (MS §5).
- **Numeric limits: Not specified — decision needed.** [P] starting values:

| Class | Key | [P] Limit |
|---|---|---|
| Login | IP + normalized email | 5 / 15 min per email, 20 / 15 min per IP, progressive backoff |
| Password forgot / email verification request | IP + email | 3 / hour per email |
| OTP request / verify | phone + IP | 3 requests / 10 min; 5 verify attempts per code |
| Register | IP | 10 / hour |
| Authenticated reads | user | 300 / min |
| Authenticated mutations | user | 60 / min |
| Money-moving | user | 10 / min |
| Webhooks | provider IP allowlist + signature | not user-limited |

- 429 response: `RATE_LIMITED`, `Retry-After` header; [P] `RateLimit-Limit` / `RateLimit-Remaining` / `RateLimit-Reset` headers.
- Login/reset responses remain generic regardless of limit state to avoid enumeration (MS §31).

### 1.11 Authentication transport
- Short-lived access tokens + securely rotated refresh sessions; HttpOnly, Secure, SameSite cookies "where applicable"; CSRF protection on cookie-authenticated mutations (MS §11, REQ-11.11). Refresh rotation + compromised session family revocation (MS §31).
- [P] Browser clients: cookies only.
  - `clipx_at` — access token, HttpOnly, Secure, SameSite=Lax, Path=`/api`, TTL [P] 15 min.
  - `clipx_rt` — refresh token, HttpOnly, Secure, SameSite=Strict, Path=`/api/v1/auth/refresh`, TTL [P] 30 days sliding, rotated on every use; reuse of a rotated token revokes the whole family.
  - CSRF [P]: double-submit — readable `clipx_csrf` cookie echoed in `X-CSRF-Token` header on every non-GET request; plus `Origin` check against allowlist.
- [P] Non-browser clients (future mobile, internal tools): `Authorization: Bearer <access token>`; CSRF not applicable. Whether to support at all in v1: **Not specified — decision needed**.
- Token format (opaque vs JWT), exact TTLs, cookie names: **Not specified — decision needed**.
- Active workspace [P]: selected via `POST /me/workspaces/switch` and stored on the session; org-scoped endpoints also take the org id in the path, which is authoritative for authorization.
- Privileged admins require stronger authentication (MS §11) — [P] 2FA enrolled + step-up re-auth within 15 min for financial admin actions (see `SECURITY.md`).
- Webhooks: no session; provider signature verification (MS §25 "invalid signatures", MS §39 `INVALID_WEBHOOK_SIGNATURE`).

### 1.12 Other cross-cutting rules
- Every endpoint documents request/response schema, authN, permission, ownership validation, rate limit, errors, idempotency, transaction boundary, tests (MS §30, REQ-30.02).
- Every object lookup enforces ownership or organization membership (MS §11, REQ-11.14); tenant isolation on all org endpoints (MS §34, REQ-34.06).
- Mass assignment prevention: request schemas are explicit allowlists (MS §45).
- Admin actions require a recorded `reason` (MS §38, REQ-38.10).
- Deletes on campaigns restricted to eligible drafts; funded records preserved (MS §35). No cascade deletes on financial records (REQ-29.10).
- Unreleased endpoints are hidden or explicitly feature-gated (REQ-09.X01) [P] → `404` (hidden) or `403 FEATURE_DISABLED`.

## 2. Endpoint inventory

Paths are copied exactly from MS §31–§38, §41, §50 and are relative to `/api/v1` (health: see §1.1).

**Legend.** *Auth* column is a summary — authoritative mapping in `PERMISSIONS_MATRIX.md`; role assignments beyond MS §11 examples are **[P]**. `Pub` = no auth; `Auth` = any authenticated user; `Org(x)` = member of the path org with role x; `Adm(x)` = platform admin sub-role x. *Idem*: `Safe` = read-only; `Nat` = naturally idempotent (repeat has same effect); `Key-req` = `Idempotency-Key` required; `Key-opt` = accepted, recommended; `Evt` = provider event ID dedupe; `No` = not idempotent (repeat may conflict → 409). Key requirements beyond MS §37 "money-moving" are [P]. *Phase* per D-003 mapping; *REQ* from `FEATURE_MATRIX.md`.

### 2.1 Operational — MS §50 (REQ-05.* / MS §50) — Phase 1
| Method | Path | Purpose | Auth | Idem | Ph |
|---|---|---|---|---|---|
| GET | `/health/live` | Liveness | Pub (minimal body) | Safe | 1 |
| GET | `/health/ready` | Readiness (DB, Redis) | Pub minimal; detail internal-only | Safe | 1 |

### 2.2 Authentication — MS §31 (REQ-31.01–09) — Phase 1
| Method | Path | Purpose | Auth | Idem | Ph | REQ |
|---|---|---|---|---|---|---|
| POST | `/auth/register` | Create account (email+password) | Pub, rate-limited | No (409 hidden, generic response [P]) | 1 | 31.01 |
| POST | `/auth/login` | Password login; sets cookies | Pub, rate-limited | No | 1 | 31.01 |
| POST | `/auth/logout` | Revoke current session | Auth | Nat | 1 | 31.01 |
| POST | `/auth/logout-all` | Revoke all sessions of user | Auth | Nat | 1 | 31.01 |
| POST | `/auth/refresh` | Rotate refresh token, new access token | Refresh cookie | No (reuse ⇒ family revoke) | 1 | 31.01 |
| POST | `/auth/email/verification/request` | Send verification email | Auth or Pub+email [P] | Nat (rate-limited) | 1 | 31.02 |
| POST | `/auth/email/verification/confirm` | Confirm email token | Pub (token) | Nat | 1 | 31.02 |
| POST | `/auth/phone/otp/request` | Send phone OTP | Auth | No (rate-limited) | 1 (FEATURE_GATED until provider) | 31.03 |
| POST | `/auth/phone/otp/verify` | Verify OTP | Auth | Nat | 1 (gated) | 31.03 |
| POST | `/auth/password/forgot` | Start reset (generic response) | Pub, rate-limited | Nat | 1 | 31.04 |
| POST | `/auth/password/reset` | Reset with token; revokes sessions [P] | Pub (token) | Nat (single-use token) | 1 | 31.04 |
| POST | `/auth/password/change` | Change password (current required) | Auth | No | 1 | 31.04 |
| GET | `/auth/google/start` | Begin Google OAuth (state+PKCE) | Pub | Safe | 1 | 31.05 |
| GET | `/auth/google/callback` | OAuth callback | Pub (validated state) | Nat (state single-use) | 1 | 31.05 |
| POST | `/auth/2fa/setup` | Begin 2FA enrolment | Auth | No | 1 | 31.06 |
| POST | `/auth/2fa/verify` | Confirm enrolment / challenge | Auth or pending-2FA session | No | 1 | 31.06 |
| POST | `/auth/2fa/disable` | Disable 2FA (re-auth) | Auth (+step-up) | Nat | 1 | 31.06 |
| GET | `/auth/sessions` | List devices/sessions | Auth (own) | Safe | 1 | 31.07 |
| DELETE | `/auth/sessions/:sessionId` | Revoke one session | Auth (own) | Nat | 1 | 31.07 |
| GET | `/me` | Current user | Auth | Safe | 1 | 31.08 |
| PATCH | `/me` | Update own profile basics | Auth | Nat | 1 | 31.08 |
| GET | `/me/permissions` | Effective permissions (per active workspace) | Auth | Safe | 1 | 31.08 |
| GET | `/me/workspaces` | List personal + org workspaces | Auth | Safe | 1 | 31.08, 11.03 |
| POST | `/me/workspaces/switch` | Set active workspace | Auth (must be member) | Nat | 1 | 31.08, 11.03 |

2FA method (TOTP, SMS, WebAuthn): **Not specified — decision needed** ([P] TOTP + recovery codes; ARCHITECTURE.md already assumes TOTP).

### 2.3 Creator — MS §32 (REQ-32.01–05)
| Method | Path | Purpose | Auth | Idem | Ph | REQ |
|---|---|---|---|---|---|---|
| GET | `/creators/me` | Own creator profile | Creator | Safe | 2 | 32.01 |
| PATCH | `/creators/me` | Update creator profile | Creator | Nat | 2 | 32.01 |
| GET | `/creators/me/dashboard` | Dashboard aggregates | Creator | Safe | 2 (data P3) | 32.01 |
| GET | `/creators/me/analytics` | Analytics | Creator | Safe | 2 (data P3) | 32.01 |
| GET | `/creators/me/earnings` | Earnings summary | Creator | Safe | 2 (data P3) | 32.01 |
| GET | `/creators/me/campaigns` | Joined campaigns | Creator | Safe | 2 | 32.01 |
| GET | `/creators/me/applications` | Own applications | Creator | Safe | 2 | 32.01 |
| GET | `/creators/me/submissions` | Own submissions | Creator | Safe | 2 (data P3) | 32.01 |
| GET | `/creators/me/recommendations` | Recommended campaigns | Creator | Safe | 2 | 32.01 |
| GET | `/creators/me/bookmarks` | Bookmarks | Creator | Safe | 2 | 32.02 |
| POST | `/creators/me/bookmarks/:campaignId` | Add bookmark | Creator | Nat | 2 | 32.02 |
| DELETE | `/creators/me/bookmarks/:campaignId` | Remove bookmark | Creator | Nat | 2 | 32.02 |
| GET | `/creators/:id/public-profile` | Public profile (privacy-filtered) | Pub | Safe | 2 | 32.03 |
| POST | `/creators/me/kyc` | Submit KYC | Creator | Key-req [P] | 4 | 32.04 |
| GET | `/creators/me/kyc` | KYC status (no raw docs) | Creator | Safe | 4 | 32.04 |
| POST | `/creators/me/kyc/resubmit` | Resubmit KYC | Creator | Key-req [P] | 4 | 32.04 |
| GET | `/creators/me/payout-accounts` | Masked payout accounts | Creator | Safe | 4 | 32.05 |
| POST | `/creators/me/payout-accounts` | Add payout account (verification + cooling period, MS §26) | Creator (+step-up) | Key-req [P] | 4 | 32.05 |
| DELETE | `/creators/me/payout-accounts/:id` | Remove account | Creator (+step-up) | Nat | 4 | 32.05 |
| POST | `/creators/me/payout-accounts/:id/set-default` | Set default | Creator (+step-up) | Nat | 4 | 32.05 |

### 2.4 Social accounts & content — MS §33 (REQ-33.01–03) — Phase 3 (estimate: 2)
| Method | Path | Purpose | Auth | Idem | Ph | REQ |
|---|---|---|---|---|---|---|
| GET | `/social-accounts` | List own connected accounts | Creator | Safe | 3 | 33.01 |
| POST | `/social-accounts/:platform/connect` | Start OAuth (state + PKCE) | Creator | No | 3 | 33.01 |
| GET | `/social-accounts/:platform/callback` | OAuth callback | Validated state | Nat | 3 | 33.01 |
| GET | `/social-accounts/:id` | Account detail | Creator (owner) | Safe | 3 | 33.01 |
| POST | `/social-accounts/:id/sync` | Enqueue sync (202) | Creator (owner) | Nat (dedupe job) | 3 | 33.01 |
| POST | `/social-accounts/:id/reconnect` | Re-authorize | Creator (owner) | No | 3 | 33.01 |
| DELETE | `/social-accounts/:id` | Disconnect | Creator (owner) | Nat | 3 | 33.01 |
| POST | `/content/resolve` | Resolve content URL (allowlisted domains) | Creator | Safe (POST, no state) | 3 | 33.02 |
| POST | `/content/verify-ownership` | Verify ownership | Creator | Nat | 3 | 33.02 |
| POST | `/content/estimate` | Hypothetical earnings estimate (labelled) | Pub or Auth [P] | Safe | 2 | 33.03 |

### 2.5 Organizations & agencies — MS §34 (REQ-34.01–06)
| Method | Path | Purpose | Auth | Idem | Ph | REQ |
|---|---|---|---|---|---|---|
| POST | `/organizations` | Create org; creator becomes owner | Auth (email verified [P]) | Key-opt | 1 | 34.01 |
| GET | `/organizations` | Orgs the caller belongs to | Auth | Safe | 1 | 34.01 |
| GET | `/organizations/:id` | Org detail | Org(any) | Safe | 1 | 34.01 |
| PATCH | `/organizations/:id` | Update org | Org(owner, admin) | Nat | 1 | 34.01 |
| GET | `/organizations/:id/members` | List members | Org(any) [P] | Safe | 1 | 34.02 |
| POST | `/organizations/:id/invitations` | Invite member (expiring token) | Org(owner, admin) | Key-opt | 1 | 34.02 |
| PATCH | `/organizations/:id/members/:memberId` | Change member role | Org(owner, admin; no escalation above own) | Nat | 1 | 34.02 |
| DELETE | `/organizations/:id/members/:memberId` | Remove member (not last owner) | Org(owner, admin) | Nat | 1 | 34.02 |
| POST | `/invitations/:token/accept` | Accept invitation | Auth (email match [P]) | Nat | 1 | 34.02 |
| POST | `/invitations/:token/decline` | Decline invitation | Pub/Auth (token) | Nat | 1 | 34.02 |
| GET | `/organizations/:id/brands` | List brands of org | Org(any) | Safe | 1 | 34.03 |
| POST | `/organizations/:id/brands` | Create brand | Org(owner, admin) | Key-opt | 1 | 34.03 |
| PATCH | `/organizations/:id/brands/:brandId` | Update brand | Org(owner, admin) | Nat | 1 | 34.03 |
| GET | `/organizations/:id/dashboard` | Org dashboard | Org(any except member? [P]) | Safe | 2 | 34.04 |
| GET | `/organizations/:id/analytics` | Org analytics | Org(owner, admin, analyst) | Safe | 2 | 34.04 |
| GET | `/organizations/:id/activity` | Activity feed | Org(owner, admin) | Safe | 2 | 34.04 |
| GET | `/agencies/:id/clients` | Agency clients | Agency(owner, manager) | Safe | 2 | 34.05 |
| POST | `/agencies/:id/client-invitations` | Invite client | Agency(owner, manager) | Key-opt | 2 | 34.05 |
| GET | `/agencies/:id/reports` | Client reports | Agency(owner, manager) | Safe | 2 | 34.05 |
| GET | `/agencies/:id/analytics` | Cross-client analytics | Agency(owner, manager) | Safe | 2 | 34.05 |

Org "type" (brand vs agency): `organizations` + `agency_clients` tables exist (MS §29) but an explicit type field is **Not specified — decision needed** ([P] `type: BRAND | AGENCY`).

### 2.6 Campaigns — MS §35 (REQ-35.01–07) — Phase 2 (funding: 4)
| Method | Path | Purpose | Auth | Idem | Ph | REQ |
|---|---|---|---|---|---|---|
| GET | `/campaigns` | Discovery (filters, cursor) | Pub (public only) | Safe | 2 | 35.01 |
| GET | `/campaigns/:id` | Detail | Pub (public) / member (private) | Safe | 2 | 35.01 |
| GET | `/campaigns/by-slug/:slug` | Detail by slug | as above | Safe | 2 | 35.01 |
| POST | `/campaigns` | Create draft | Org(owner, admin) | Key-opt | 2 | 35.01 |
| PATCH | `/campaigns/:id` | Edit draft/allowed fields | Org(owner, admin) | Nat | 2 | 35.01 |
| DELETE | `/campaigns/:id` | Delete eligible draft only | Org(owner, admin) | Nat | 2 | 35.01 |
| POST | `/campaigns/:id/submit-for-review` | → admin review | Org(owner, admin) | No | 2 | 35.02 |
| POST | `/campaigns/:id/publish` | Publish | Org(owner, admin) | No | 2 | 35.02 |
| POST | `/campaigns/:id/schedule` | Schedule | Org(owner, admin) | No | 2 | 35.02 |
| POST | `/campaigns/:id/pause` | Pause | Org(owner, admin, moderator [P]) | No | 2 | 35.02 |
| POST | `/campaigns/:id/resume` | Resume | Org(owner, admin) | No | 2 | 35.02 |
| POST | `/campaigns/:id/close-submissions` | Close submissions | Org(owner, admin) | No | 2 | 35.02 |
| POST | `/campaigns/:id/end` | End | Org(owner, admin) | No | 2 | 35.02 |
| POST | `/campaigns/:id/cancel` | Cancel (financial effects P4) | Org(owner) [P] | Key-req [P] | 2 | 35.02 |
| POST | `/campaigns/:id/archive` | Archive | Org(owner, admin) | No | 2 | 35.02 |
| POST | `/campaigns/:id/duplicate` | Duplicate as draft | Org(owner, admin) | Key-opt | 2 | 35.02 |
| GET | `/campaigns/:id/rules` | Current rules | Pub/member | Safe | 2 | 35.03 |
| GET | `/campaigns/:id/rule-versions` | Rule history | Org(any) / joined creator [P] | Safe | 2 | 35.03 |
| GET | `/campaigns/:id/assets` | Assets | member/eligible | Safe | 2 | 35.03 |
| POST | `/campaigns/:id/assets` | Upload asset (presigned) | Org(owner, admin) | Key-opt | 2 | 35.03 |
| DELETE | `/campaigns/:id/assets/:assetId` | Remove asset | Org(owner, admin) | Nat | 2 | 35.03 |
| GET | `/campaigns/:id/analytics` | Analytics | Org(owner, admin, analyst) | Safe | 2/3 | 35.04 |
| GET | `/campaigns/:id/budget` | Budget buckets | Org(owner, admin, analyst) | Safe | 2/3 | 35.04 |
| GET | `/campaigns/:id/budget-history` | Budget events | Org(owner, admin, analyst) | Safe | 2/3 | 35.04 |
| GET | `/campaigns/:id/creators` | Participating creators | Org(any) | Safe | 2 | 35.04 |
| GET | `/campaigns/:id/activity` | Activity | Org(owner, admin) | Safe | 2 | 35.04 |
| GET | `/campaigns/:id/export` | CSV export | Org(owner, admin, analyst) | Safe | 2/3 | 35.04 |
| POST | `/campaigns/:id/funding/quote` | Funding quote | Org(owner, admin) | Safe | 4 (quote P2 for estimate) | 35.05 |
| POST | `/campaigns/:id/funding/order` | Create payment order | Org(owner, admin) | **Key-req** | 4 | 35.05 |
| POST | `/campaigns/:id/topups/quote` | Top-up quote | Org(owner, admin) | Safe | 4 | 35.05 |
| POST | `/campaigns/:id/topups/order` | Top-up order | Org(owner, admin) | **Key-req** | 4 | 35.05 |
| POST | `/campaigns/:id/join` | Join campaign | Creator | Nat (409 `ALREADY_JOINED`) | 2 | 35.06 |
| POST | `/campaigns/:id/leave` | Leave | Creator | Nat | 2 | 35.06 |
| GET | `/campaigns/:id/membership` | Own membership | Creator | Safe | 2 | 35.06 |

### 2.7 Applications & submissions — MS §36 (REQ-36.01–06)
| Method | Path | Purpose | Auth | Idem | Ph | REQ |
|---|---|---|---|---|---|---|
| POST | `/campaigns/:id/applications` | Apply | Creator | No (409 duplicate) | 2 | 36.01 |
| GET | `/campaigns/:id/applications` | List applicants | Org(owner, admin, moderator) | Safe | 2 | 36.01 |
| GET | `/applications/:id` | Detail | applicant or Org | Safe | 2 | 36.01 |
| POST | `/applications/:id/accept` | Accept | Org(owner, admin, moderator) | No (`expectedVersion` [P]) | 2 | 36.01 |
| POST | `/applications/:id/decline` | Decline | Org(owner, admin, moderator) | No | 2 | 36.01 |
| POST | `/applications/:id/withdraw` | Withdraw own | Creator (owner) | Nat | 2 | 36.01 |
| POST | `/campaigns/:id/submissions` | Submit content (202/201) | Creator | Key-opt; `DUPLICATE_SUBMISSION` | 3 | 36.02 |
| GET | `/campaigns/:id/submissions` | Campaign submissions | Org(owner, admin, moderator, analyst) | Safe | 3 | 36.02 |
| GET | `/submissions` | Own submissions (creator) / scoped list | Auth | Safe | 3 | 36.02 |
| GET | `/submissions/:id` | Detail | owner creator or Org | Safe | 3 | 36.02 |
| POST | `/submissions/:id/approve` | Approve (`expectedVersion`) | Org(owner, admin, moderator); not self | No | 3 | 36.03 |
| POST | `/submissions/:id/reject` | Reject (`reasonCode`) | Org(owner, admin, moderator) | No | 3 | 36.03 |
| POST | `/submissions/:id/request-clarification` | Ask creator | Org(owner, admin, moderator) | No | 3 | 36.03 |
| POST | `/submissions/:id/withdraw` | Withdraw own | Creator (owner) | Nat | 3 | 36.03 |
| POST | `/submissions/:id/report` | Report content | Auth | No | 3 | 36.03 |
| GET | `/submissions/:id/comments` | Comments | owner creator or Org | Safe | 3 | 36.04 |
| POST | `/submissions/:id/comments` | Add comment | owner creator or Org(reviewers) | No | 3 | 36.04 |
| GET | `/submissions/:id/metrics` | Metric snapshots | owner creator or Org | Safe | 3 | 36.04 |
| GET | `/submissions/:id/reviews` | Review history | owner creator or Org | Safe | 3 | 36.04 |
| GET | `/submissions/:id/history` | Status history | owner creator or Org | Safe | 3 | 36.04 |
| GET | `/submissions/:id/earnings` | Earnings for submission | owner creator or Org(owner, admin, analyst) | Safe | 3 | 36.04 |
| POST | `/submissions/:id/appeals` | Appeal decision | Creator (owner) | No | 4 | 36.05 |
| GET | `/submissions/:id/appeals` | Appeals | owner creator, Org, Adm(risk, support) | Safe | 4 | 36.05 |

### 2.8 Payments, wallet, settlement — MS §37 (REQ-37.01–05)
| Method | Path | Purpose | Auth | Idem | Ph | REQ |
|---|---|---|---|---|---|---|
| GET | `/payments/:id` | Payment detail | Org(owner, admin) | Safe | 4 | 37.01 |
| GET | `/organizations/:id/payments` | Org payments | Org(owner, admin, analyst [P]) | Safe | 4 | 37.01 |
| GET | `/organizations/:id/transactions` | Org transactions | Org(owner, admin, analyst [P]) | Safe | 4 | 37.01 |
| GET | `/organizations/:id/invoices` | Invoices | Org(owner, admin) | Safe | 4 | 37.01 |
| GET | `/invoices/:id` | Invoice | Org(owner, admin) | Safe | 4 | 37.01 |
| GET | `/invoices/:id/download` | Presigned download | Org(owner, admin) | Safe | 4 | 37.01 |
| POST | `/payments/:id/confirm` | Client-side confirm (server verifies with provider) | Org(owner, admin) | **Key-req** | 4 | 37.01 |
| POST | `/payments/:id/refund-requests` | Request refund | Org(owner) [P] | **Key-req** | 4 | 37.01 |
| GET | `/wallet` | Wallet balances (ledger-derived) | Creator | Safe | 4 (D-003 note: read model may land P3) | 37.02 |
| GET | `/wallet/transactions` | Wallet transactions | Creator | Safe | 4 | 37.02 |
| GET | `/wallet/earnings` | Earnings | Creator | Safe | 4 | 37.02 |
| GET | `/wallet/holds` | Holds | Creator | Safe | 4 | 37.02 |
| GET | `/wallet/summary` | Summary | Creator | Safe | 4 | 37.02 |
| POST | `/withdrawals/quote` | Withdrawal quote | Creator | Safe | 4 | 37.03 |
| POST | `/withdrawals` | Request withdrawal; reserves funds | Creator (+step-up when required) | **Key-req** (MS §37) | 4 | 37.03 |
| GET | `/withdrawals` | List own | Creator | Safe | 4 | 37.03 |
| GET | `/withdrawals/:id` | Detail | Creator (owner) | Safe | 4 | 37.03 |
| POST | `/withdrawals/:id/cancel` | Cancel before processing | Creator (owner) | **Key-req** [P] | 4 | 37.03 |
| GET | `/campaigns/:id/settlement-rounds` | Rounds | Org(owner, admin, analyst) / joined creator [P] | Safe | 3 | 37.04 |
| GET | `/settlement-rounds/:id` | Round | as above | Safe | 3 | 37.04 |
| GET | `/settlement-rounds/:id/summary` | Round summary | as above | Safe | 3 | 37.04 |
| POST | `/webhooks/razorpay/payments` | Payment webhook | Provider signature | Evt | 4 | 37.05 |
| POST | `/webhooks/razorpay/payouts` | Payout webhook | Provider signature | Evt | 4 | 37.05 |

### 2.9 Notifications — MS §41 (REQ-41.03) — Phase 2 (outside §30–§38, included for completeness)
| Method | Path | Purpose | Auth | Idem | Ph |
|---|---|---|---|---|---|
| GET | `/notifications` | List | Auth | Safe | 2 |
| GET | `/notifications/unread-count` | Unread count | Auth | Safe | 2 |
| POST | `/notifications/:id/read` | Mark read | Auth (owner) | Nat | 2 |
| POST | `/notifications/read-all` | Mark all read | Auth | Nat | 2 |
| DELETE | `/notifications/:id` | Delete | Auth (owner) | Nat | 2 |
| GET | `/notification-preferences` | Preferences | Auth | Safe | 2 |
| PATCH | `/notification-preferences` | Update preferences | Auth | Nat | 2 |

### 2.10 Administration — MS §38 (REQ-38.01–10)
All admin endpoints: platform-scoped admin role, 2FA mandatory (MS §11), mutations require `reason` (MS §38), audited. ✱ = maker-checker / independent approval candidate (see `PERMISSIONS_MATRIX.md` §5).

| Method | Path | Purpose | Auth | Idem | Ph | REQ |
|---|---|---|---|---|---|---|
| GET | `/admin/dashboard` | Ops dashboard | Adm(any) | Safe | 1 (metrics P4) | 38.01 |
| GET | `/admin/users` | Search users | Adm(support, platform, super) | Safe | 1 | 38.01 |
| GET | `/admin/users/:id` | User detail (PII masked by role) | Adm(support, platform, super) | Safe | 1 | 38.01 |
| POST | `/admin/users/:id/suspend` | Suspend + revoke sessions | Adm(platform, super; risk [P]) | Nat | 1 | 38.01 |
| POST | `/admin/users/:id/reactivate` | Reactivate | Adm(platform, super) | Nat | 1 | 38.01 |
| GET | `/admin/campaigns` | Campaign queue | Adm(platform, super, support) | Safe | 2 | 38.02 |
| POST | `/admin/campaigns/:id/approve` | Approve campaign | Adm(platform, super) | No | 2 | 38.02 |
| POST | `/admin/campaigns/:id/reject` | Reject | Adm(platform, super) | No | 2 | 38.02 |
| POST | `/admin/campaigns/:id/suspend` | Suspend | Adm(platform, super, risk) | Nat | 2 | 38.02 |
| GET | `/admin/kyc` | KYC queue | Adm(risk, super) | Safe | 4 | 38.03 |
| POST | `/admin/kyc/:id/approve` | Approve KYC | Adm(risk) | No | 4 | 38.03 |
| POST | `/admin/kyc/:id/reject` | Reject KYC | Adm(risk) | No | 4 | 38.03 |
| GET | `/admin/fraud-cases` | Fraud cases | Adm(risk, super) | Safe | 4 | 38.04 |
| GET | `/admin/fraud-cases/:id` | Case detail | Adm(risk, super) | Safe | 4 | 38.04 |
| POST | `/admin/fraud-cases/:id/assign` | Assign | Adm(risk, super) | Nat | 4 | 38.04 |
| POST | `/admin/fraud-cases/:id/resolve` | Resolve | Adm(risk) | No | 4 | 38.04 |
| GET | `/admin/payout-holds` | Holds | Adm(risk, finance, super) | Safe | 4 | 38.04 |
| POST | `/admin/payout-holds/:id/release` | Release hold ✱ | Adm(risk, finance) | **Key-req** | 4 | 38.04 |
| POST | `/admin/payout-holds/:id/resolve` | Resolve hold ✱ | Adm(risk, finance) | **Key-req** | 4 | 38.04 |
| GET | `/admin/withdrawals` | Withdrawal queue | Adm(finance, super) | Safe | 4 | 38.05 |
| POST | `/admin/withdrawals/:id/approve` | Approve payout ✱ | Adm(finance) | **Key-req** | 4 | 38.05 |
| POST | `/admin/withdrawals/:id/reject` | Reject (releases reservation) | Adm(finance) | **Key-req** | 4 | 38.05 |
| POST | `/admin/withdrawals/:id/reconcile` | Reconcile with provider | Adm(finance) | **Key-req** | 4 | 38.05 |
| GET | `/admin/refunds` | Refund queue | Adm(finance, super) | Safe | 4 | 38.05 |
| POST | `/admin/refunds/:id/approve` | Approve refund ✱ | Adm(finance) | **Key-req** | 4 | 38.05 |
| POST | `/admin/refunds/:id/reject` | Reject refund | Adm(finance) | **Key-req** | 4 | 38.05 |
| GET | `/admin/ledger/accounts` | Ledger accounts | Adm(finance, super) | Safe | 3 | 38.06 |
| GET | `/admin/ledger/transactions` | Ledger transactions | Adm(finance, super) | Safe | 3 | 38.06 |
| GET | `/admin/ledger/transactions/:id` | Transaction + entries | Adm(finance, super) | Safe | 3 | 38.06 |
| POST | `/admin/ledger/adjustment-requests` | Propose compensating adjustment (maker) ✱ | Adm(finance) | **Key-req** | 4 (admin-finance; D-003) | 38.06, 11.13 |
| POST | `/admin/ledger/adjustment-requests/:id/approve` | Approve (checker ≠ maker) ✱ | Adm(finance, super) | **Key-req** | 4 | 38.06, 11.13 |
| GET | `/admin/reconciliation` | Reconciliation results | Adm(finance, super) | Safe | 3 | 38.07 |
| POST | `/admin/reconciliation/run` | Trigger run (202) | Adm(finance) | Key-req [P] | 3 | 38.07 |
| GET | `/admin/revenue` | Revenue | Adm(finance, super) | Safe | 4 | 38.07 |
| GET | `/admin/reports` | Reports | Adm(finance, platform, super) | Safe | 4 | 38.07 |
| GET | `/admin/audit-logs` | Audit log search | Adm(super; platform read [P]) | Safe | 1 | 38.07, 09.D09 |
| GET | `/admin/webhooks` | Webhook events | Adm(platform, finance, super) | Safe | 3 | 38.08 |
| POST | `/admin/webhooks/:id/reprocess` | Reprocess (idempotent consumer) | Adm(platform, finance) | Nat (event-id dedupe) | 3 | 38.08 |
| GET | `/admin/jobs` | Jobs | Adm(platform, super) | Safe | 3 | 38.08 |
| GET | `/admin/jobs/:id` | Job | Adm(platform, super) | Safe | 3 | 38.08 |
| POST | `/admin/jobs/:id/retry` | Retry (financial jobs: reconcile first, MS §26/§40) | Adm(platform; finance for financial queues) | No | 3 | 38.08 |
| GET | `/admin/settings` | Platform settings | Adm(platform, finance, super) | Safe | 1 | 38.09 |
| PATCH | `/admin/settings` | Update settings (financial config versioned, prospective, impact preview, MS §43) ✱ for financial keys | Adm(platform, super; finance for financial keys) | Nat (version check) | 1 (financial versioning P3) | 38.09, 43.02–03 |
| GET | `/admin/feature-flags` | Flags | Adm(platform, super) | Safe | 1 | 38.09 |
| PATCH | `/admin/feature-flags/:id` | Toggle flag (real-money flags ✱, D-013) | Adm(super) | Nat | 1 | 38.09 |

Phase notes: D-003 places ledger/reconciliation/webhooks/jobs in Phase 3 and "admin-finance" in Phase 4. FEATURE_MATRIX REQ-38.06 lists ledger admin as 3/4; this table puts read-only ledger views in 3 and adjustment requests in 4 — **confirm**.

## 3. Gaps and decisions needed (summary)
1. Health endpoint mount point (root vs `/api/v1`).
2. Pagination response shape, max `limit`, multi-value filter syntax.
3. HTTP status per spec error code; adoption of the generic error codes in §1.6.
4. All numeric rate limits.
5. Token format, TTLs, cookie names, CSRF mechanism, Bearer support.
6. ID format.
7. Idempotency key retention window and the endpoint set beyond "money-moving".
8. 2FA method.
9. Organization type field (brand vs agency).
10. Role assignments per endpoint beyond MS §11 examples (see `PERMISSIONS_MATRIX.md`).
11. FEATURE_MATRIX REQ-39.04 count (31) vs spec (29 codes).
12. Notification API (MS §41) and health (MS §50) are outside MS §30–§38 but included.
