# CLIPX — Security and Threat Model

> **Status:** Phase 1 planning document (REQ-03.14, security half). Nothing implemented. Sources: MS §11 (auth/authz), §18 (OAuth), §25–§26 (payments/withdrawals), §30–§39 (API, idempotency), §45 (security requirements), §46 (India), §50 (observability), §51 (environments); D-012, D-013. Values or mechanisms not stated in the spec are proposals **[P]** or marked **Not specified — decision needed**. Related: `API_DESIGN.md`, `PERMISSIONS_MATRIX.md`, `OPENAPI.yaml`.

## 1. Non-negotiables
1. **Secrets are never committed.** Only `.env.example` (placeholder values) is tracked; `.env*` is git-ignored (D-009 record). CI secret scanning on every push [P]. Distinct credentials, keys, buckets, OAuth apps and webhook endpoints per environment (MS §51).
2. **Real money is disabled** by feature flag until provider, legal and accounting approvals are recorded (D-013, MS §46). Staging/development can never send real payouts (MS §51). No silent fallback to sandbox adapters in production (ARCHITECTURE §5.7).
3. Authorization in the backend on every request and every object lookup (MS §11).
4. Never log passwords, access/refresh tokens, full bank account details, full identity document numbers, payment credentials, private provider secrets (MS §45).
5. Never expose stack traces or secrets in responses (MS §30).
6. No claim of legal compliance merely because features exist (MS §46).

## 2. Assets and trust boundaries
| Asset | Sensitivity |
|---|---|
| Credentials, sessions, refresh tokens, 2FA secrets | Critical |
| Ledger, balances, withdrawals, payout accounts, payment records | Critical (financial) |
| KYC / identity documents, PAN, bank details | Critical (PII) |
| Social OAuth credentials (MS §18 "encrypted OAuth credentials") | High |
| Provider API keys / webhook secrets | Critical |
| Campaign drafts, private campaigns and assets (MS §17) | Medium–High (tenant data) |
| Audit logs | High (integrity) |
| Email, phone, name, country | Medium (personal data) |

Boundaries: Browser ↔ web (Next.js) ↔ API (Express) ↔ PostgreSQL / Redis / S3; API ↔ providers (Google, Meta, Razorpay, RazorpayX, SES, KYC); Providers → API webhooks; API → outbox → worker → providers; Admin users → admin surface of the same web/API.

## 3. STRIDE threat model

Columns: **Threat** → **Required control** (source) → **Phase**.

### 3.1 Web (apps/web, Next.js)
| STRIDE | Threat | Control | Ph |
|---|---|---|---|
| S | Session theft via XSS / token in JS | HttpOnly Secure SameSite cookies; no tokens in localStorage (MS §11, §45) | 1 |
| T | Stored/reflected XSS from campaign text, profiles, comments | React escaping; rich text sanitized server-side with allowlist; strict CSP (MS §45) | 1 (rich text 2) |
| R | User denies an action | Server-side audit of state changes (web holds no authority) | 1 |
| I | Private data in SSR cache / CDN | No caching of authenticated responses (`Cache-Control: private, no-store`); public pages only cached [P] | 1 |
| D | Asset flooding / bot traffic | CDN + rate limits at API (MS §45 excessive API usage) | 1/4 |
| E | UI-only gating bypass | All checks repeated in API (MS §11) | 1 |
| — | Clickjacking, open redirect | `frame-ancestors 'none'`; relative-path-only `returnTo` (MS §45 open redirects) | 1 |

### 3.2 API (apps/api, Express)
| STRIDE | Threat | Control | Ph |
|---|---|---|---|
| S | Credential stuffing, brute force | Rate limits on login/reset/OTP (MS §31); generic auth errors (MS §31); breached-password check [P]; 2FA (MS §11) | 1 |
| S | Session fixation | New session ID on login/privilege change; refresh rotation; family revocation on reuse (MS §31, §45) | 1 |
| S | OAuth callback attacks | Validated single-use state + PKCE; exact redirect URIs (MS §18, §45) | 1 (Google), 3 (social) |
| S | CSRF on cookie-auth mutations | CSRF token + Origin check (MS §11, §45); SameSite cookies | 1 |
| T | Mass assignment | Explicit Zod allowlist request schemas, `additionalProperties: false` (MS §45) | 1 |
| T | SQL injection | Prisma/parameterized queries only; reviewed raw SQL (MS §5, §45) | 1 |
| T | Conflicting concurrent reviews / state changes | `expectedVersion` optimistic concurrency; row locks (MS §36, §39) | 2/3 |
| R | Admin/financial actions not attributable | Audit log with actor, reason, requestId (MS §38, §45 security audit logs) | 1 |
| I | IDOR / tenant leakage | Ownership/membership check on every lookup; 404 for cross-tenant (MS §11, §34, §45) | 1 |
| I | Account enumeration | Generic responses for register/login/forgot (MS §31) | 1 |
| I | Verbose errors | Error envelope without stack traces (MS §30) | 1 |
| I | SSRF via submitted URLs | Platform domain allowlist; server never fetches arbitrary URLs; resolve via provider APIs (MS §45, ARCHITECTURE §5.5) | 3 |
| D | Excessive API usage | Redis rate limits per IP/user/route class (MS §5, §30, §45) | 1 |
| D | Large payloads / zip bombs | Body size limits; upload size limits (MS §45) | 1/2 |
| E | Broken access control / privilege escalation | Central RBAC middleware; role-escalation guard; deny by default (MS §11) | 1 |

### 3.3 Worker (apps/worker, BullMQ)
| STRIDE | Threat | Control | Ph |
|---|---|---|---|
| S | Forged jobs injected into Redis | Redis auth + private network; jobs carry business operation IDs validated against DB (MS §40) | 1 |
| T | Duplicate processing → double payout/earning | Idempotent consumers; outbox; unique constraints (MS §39, §40) | 3 |
| T | Blind retry after ambiguous provider response | Reconcile with provider by unique reference before retry (MS §26, §40) | 4 |
| R | Untraceable automated actions | Ledger entries record "automated service" actor (MS §24); job audit | 3 |
| I | Secrets/tokens in job payloads or logs | Payloads carry IDs only; redacted logs (MS §45) | 1 |
| D | Queue backlog | Queue depth metrics + alerts (MS §50) | 3/4 |
| E | Worker with over-broad DB/provider rights | Least-privilege DB role and IAM (MS §45) | 4 |

### 3.4 Database (PostgreSQL) and Redis
| STRIDE | Threat | Control | Ph |
|---|---|---|---|
| S | Direct DB access by unauthorized party | Restricted network access; per-service DB roles (MS §45 restricted database access) | 1 (local) / 4 (prod) |
| T | Ledger tampering | Append-only ledger; no UPDATE/DELETE grants on ledger tables [P]; balanced-journal validation (MS §24) | 3 |
| T | Financial race conditions / overspending | Transactions + row locks; constraints (positive amounts, scoped idempotency keys, unique provider event IDs) (MS §29, §39, §45) | 3/4 |
| R | Audit log tampering | Append-only audit table; no delete grants [P] | 1 |
| I | Disclosure of PII/secrets at rest | Application-level encryption for OAuth tokens, 2FA secrets, KYC numbers, bank details [P]; disk/backup encryption **decision needed** | 1 (2FA) / 3 / 4 |
| D | Resource exhaustion | Connection pool metrics + alerts (MS §50) | 4 |
| E | Cascade delete of financial records | No cascade deletes on financial tables (REQ-29.10) | 1 |

Redis is non-authoritative (cache, sessions, rate limits, queues) — cached values never authorize financial writes (ARCHITECTURE §5.3, MS §49).

### 3.5 Payments and payouts (Razorpay, RazorpayX, KYC provider)
| STRIDE | Threat | Control | Ph |
|---|---|---|---|
| S | Forged webhook | HMAC signature verification on raw body; `INVALID_WEBHOOK_SIGNATURE` (MS §25, §39) | 4 |
| T | Webhook replay / duplicate / out-of-order | Unique provider event ID; idempotent processing; state-machine ordering (MS §25, §45) | 4 |
| T | Amount/currency mismatch | Verify against stored order; `PAYMENT_AMOUNT_MISMATCH` (MS §25, §39) | 4 |
| T | Client-side "payment success" spoof | Server confirms with provider; client confirm is a hint only (MS §25) | 4 |
| R | Disputed payout | Provider reference + ledger + audit; reconciliation (MS §26, §27) | 4 |
| I | Bank/KYC data leakage | Masking; encrypted storage; support cannot reveal ID documents (MS §11, §45) | 4 |
| D | Provider outage | `PROVIDER_UNAVAILABLE`; no DB tx held across external calls (MS §39) | 4 |
| E | Unauthorized payout destination change | Extra verification + configurable cooling period (MS §26); step-up auth | 4 |
| — | Unlicensed custody | Provider-approved flows only (MS §25 regulatory constraints); real money gated (D-013) | 4 |

### 3.6 Admin surface
| STRIDE | Threat | Control | Ph |
|---|---|---|---|
| S | Compromised admin account | Mandatory stronger auth (2FA) for privileged admins (MS §11); step-up for financial actions [P]; shorter admin session TTL [P] | 1 |
| T | Single insider moves money / edits ledger | Maker-checker / independent approval (MS §11, §38); no ledger edit path (MS §24) | 4 |
| R | Admin denies action | Mandatory recorded reason + audit (MS §38) | 1 |
| I | Over-exposure of PII to support | Role-based masking; KYC reveal permission separate and audited (MS §11) | 1 (masking) / 4 (KYC) |
| D | Accidental mass action | Confirmation + reason; maintenance mode (MS §43) | 1 |
| E | Self-granting roles | Role grants by Super administrator only, dual approval for financial roles [P] | 1 |
| — | Admin access from anywhere | IP allowlist / VPN for admin: **Not specified — decision needed** | 4 |

## 4. Required controls (MS §45 and related) with phase

| Control | Requirement (source) | Design [P] unless stated | Ph |
|---|---|---|---|
| Password hashing | Argon2id or appropriate algorithm (MS §11) | Argon2id; parameters tuned on target hardware (decision at implementation; OWASP minimums as floor); rehash on login if params change | 1 |
| Password policy | Not specified — decision needed | min 12 chars, breached-password check, no composition rules | 1 |
| Access tokens | Short-lived (MS §11) | TTL 15 min [P]; format (opaque vs JWT) decision needed | 1 |
| Refresh sessions | Securely rotated; revoke compromised families (MS §11, §31) | Single-use rotating tokens stored hashed; reuse ⇒ revoke family + security alert notification (MS §41) | 1 |
| Session management | Device/session management, revocation, logout-all (MS §11, §31) | `auth_sessions` table; revoke on password change/reset, suspension | 1 |
| 2FA | 2FA; mandatory for privileged admins (MS §11) | TOTP + recovery codes (method decision needed); secrets encrypted | 1 |
| Account suspension / recovery | MS §11 | Suspension revokes sessions; recovery via verified email (phone when provider) | 1 |
| Cookies | HttpOnly, Secure, SameSite (MS §11, §45) | See API_DESIGN §1.11 | 1 |
| CSRF | Protect cookie-auth mutations (MS §11) | Double-submit token + Origin/Referer check | 1 |
| CORS | Allowlists (MS §45) | Exact origin allowlist per env; credentials only for allowlisted origins; no wildcard | 1 |
| HTTPS | MS §45 | TLS everywhere deployed; HSTS (preload decision later) | 1 (config) / 4 (prod) |
| Security headers / CSP | CSP (MS §45) | Helmet-equivalent: CSP with nonces, `frame-ancestors 'none'`, `X-Content-Type-Options nosniff`, `Referrer-Policy strict-origin-when-cross-origin`, `Permissions-Policy` minimal | 1 |
| Rate limiting | Login, reset, OTP + all APIs (MS §30, §31, §45) | Redis sliding window; limits in API_DESIGN §1.10 (numbers decision needed) | 1 |
| Input validation | Strict request validation (MS §45) | Zod schemas from `packages/contracts`; reject unknown fields; validated query params (MS §35) | 1 |
| Output encoding | XSS (MS §45) | React escaping; server-side sanitization for rich text | 1/2 |
| Idempotency | Money-moving ops (MS §37, §39) | `idempotency_records`; same key+payload ⇒ same result; different ⇒ 409 | 1 (framework) / 4 (money) |
| Request correlation | MS §50 | `requestId` in envelope + logs | 1 |
| File upload | Private S3, presigned up/download; validate size, MIME, actual file signature, filename safety, malware scanning status; no permanent public URLs for sensitive documents (MS §45) | Short-lived presigned URLs; quarantine until scan clean; magic-byte check; server-generated object keys | 2 (assets) / 4 (KYC) |
| Malware scanning | MS §45 | Provider **Not specified — decision needed**; files unusable until status = clean | 2 |
| Secrets management | MS §45 | Local `.env` (ignored); env validation at boot; prod via AWS Secrets Manager/SSM **decision needed**; rotation runbook | 1 / 4 |
| Encrypted OAuth credentials | MS §18, §45 | AES-256-GCM envelope encryption, key per env (MS §51); KMS choice decision needed | 3 |
| Encryption of identity documents | MS §11 ("encrypted identity documents") | Encrypted S3 objects + encrypted DB fields; reveal permission audited | 4 |
| Encryption at rest (DB, backups, S3) | Not specified — decision needed | Managed storage encryption on | 4 |
| Webhook signature verification | Invalid signatures handled (MS §25, §39) | Raw-body HMAC, constant-time compare, event-ID dedupe, timestamp/replay window where provider supports | 4 |
| Audit logging | Structured security audit logs (MS §45); admin reasons (MS §38); lifecycle transitions audited (MS §16) | Append-only `audit_logs`; actor, action, target, reason, requestId, redacted metadata | 1 |
| Log redaction | MS §45 never-log list | Logger redaction paths + tests asserting absence (REQ-45.05) | 1 |
| Admin access | Restricted administrative permissions (MS §45); stronger auth (MS §11) | See §3.6 and PERMISSIONS_MATRIX | 1 / 4 |
| Least-privilege IAM, restricted DB access | MS §45 | Separate IAM roles for api/worker; DB roles per service | 4 |
| Dependency scanning | MS §45 | CI dependency audit + lockfile; Dependabot-style updates [P] | 1 |
| Health info protection | MS §50 | Public health endpoints return minimal status | 1 |
| Financial inconsistency kill switch | Block money-moving workflows on material inconsistency (MS §50) | Feature flag + automated trip on reconciliation/ledger-invariant failure | 3/4 |
| Payout destination changes | Extra verification + cooling period (MS §26) | Step-up auth + configurable cooling period setting | 4 |
| Environment isolation | MS §51 | Separate DB/Redis/S3/keys/OAuth/webhooks; prod-only payout adapter | 1 (dev) / 4 |
| Security testing | MS §47 lists tests/security dir (REQ-06.03) | Authz matrix tests, CSRF/CORS tests, rate-limit tests, redaction tests; pen test before real money **decision needed** | 1+ |

## 5. Personal data protection (MS §45 data protection, MS §46)

**Spec facts:** MS §45 requires: collect only necessary personal data; privacy settings; data export; account deletion requests; retention schedules; token revocation; protected financial record retention; redacted logs. MS §46 requires design for "applicable data protection requirements", PAN verification when required, appropriate KYC, and says real-money launch requires legal and accounting review. **The spec does not name a specific law.** FEATURE_MATRIX REQ-46.04 tags this "DPDP".

**India DPDP checklist — for legal review, not spec facts.** The Digital Personal Data Protection Act, 2023 and its Rules are the likely applicable framework; applicability, obligations and timelines must be confirmed by qualified counsel (decision needed).

| Item | CLIPX design hook | Ph |
|---|---|---|
| Notice + consent at collection, itemised purposes | Register/onboarding consent records with versioned notice; per-purpose flags | 1 (record) / 4 (final text) |
| Consent withdrawal as easy as giving | Privacy settings (MS §45) | 2 |
| Data principal rights: access, correction, erasure | Data export, profile edit, deletion requests (MS §45) | 4 |
| Grievance redressal contact | Contact/support channel; named officer — decision needed | 4 |
| Retention limits vs statutory financial retention | Retention schedules; financial records retained per law while PII detached where possible (MS §45 protected financial record retention) | 4 |
| Breach notification process | Incident response doc (MS §50) incl. regulator/user notification steps | 4 |
| Children's data (verifiable parental consent) | Minimum creator age **Not specified — decision needed** | 1 (decision) |
| Processors (AWS, SES, Razorpay, KYC, Google/Meta) | Data processing terms; inventory of data shared | 4 |
| Cross-border transfer / data location | AWS region **Not specified — decision needed** | 4 |
| Data minimisation | Only MS §12 Step 1 fields at signup; KYC only when needed for payouts (MS §46 "when required") | 1 |
| PII in logs/analytics | Redaction (MS §45); no PII in client analytics [P] | 1 |

Other India items from MS §46 with security impact: PAN/KYC handling (Phase 4, encrypted, masked), UPI/bank payout destinations (Phase 4, masked, cooling period), configurable tax engine with no hardcoded GST/TDS (D-013), invoice-grade records (immutable, Phase 4).

## 6. Phase summary
| Phase | Security deliverables |
|---|---|
| 1 | Argon2id, sessions + refresh rotation + family revocation, logout-all, session list, 2FA (admins mandatory), Google OAuth with state+PKCE, CSRF, CORS allowlist, CSP/headers, rate limits on auth + global, Zod validation + mass-assignment protection, RBAC + tenant isolation, audit logs, log redaction, error envelope, idempotency framework, request IDs, secrets handling + `.env.example`, CI dependency/secret scanning, minimal health endpoints, consent record, real-money flags off |
| 2 | Upload pipeline (presigned, validation, scan status), private campaign isolation, rich-text sanitisation, privacy settings, notification channel privacy (MS §41) |
| 3 | Encrypted social OAuth credentials, SSRF allowlist, ledger append-only grants, financial concurrency controls, idempotent workers/outbox, kill switch |
| 4 | Webhook signature + replay protection, KYC/bank encryption + reveal controls, maker-checker, payout destination cooling period, data export/deletion/retention, DPDP legal review items, prod IAM/DB hardening, encryption at rest, admin network restriction, pen test, real-money enablement only after recorded approvals (D-013) |

## 7. Decisions needed
1. Token format, TTLs, CSRF mechanism, cookie names (see API_DESIGN §1.11).
2. Password policy; Argon2id parameters.
3. 2FA method; admin session TTL; step-up window.
4. Numeric rate limits.
5. KMS / secrets manager; encryption-at-rest scope.
6. Malware scanning provider.
7. Admin network restriction (IP allowlist/VPN).
8. Minimum creator age and parental consent handling.
9. AWS region / data location.
10. DPDP applicability and obligations (legal counsel); grievance officer.
11. Pen test requirement before real-money launch.
