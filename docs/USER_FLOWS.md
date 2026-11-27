# CLIPX - User Flows (Journey Maps)

**Status:** Phase 1 planning document (REQ-03.06). No flow is implemented yet.
**Date:** 2026-11-27
**Sources:** MS §11-§28, §34, §38, §43-§44; phases per D-003 and `FEATURE_MATRIX.md`.

**Phase tags** in diagrams: `P1` Foundation, `P2` Marketplace, `P3` Integrations/tracking/rewards/ledger, `P4` Payments/production. A step is "real" (backed by persisted data, backend validation, permissions, tests) only from its tagged phase; before that the screen is a SHELL or GATED (see `SITEMAP.md`).

**Global rules applied to every flow:** backend enforces auth, ownership and state transitions (MS §11, §16); no client-computed money (MS §6, §56); every financial or lifecycle transition is audited (MS §16, §24); sensitive mutations use idempotency keys (MS §39); real money stays disabled outside approved production (D-013, MS §51).

---

## F1. Creator signup and onboarding (MS §11, §12)

```mermaid
flowchart TD
  A["Guest lands on / or /creators - P1"] --> B["/register/creator: name, email, country, optional phone, terms - P1"]
  B --> C["Email verification /verify-email - P1"]
  B -.-> G1["Google sign-in - P1, needs OAuth app"]
  G1 --> D
  C --> D["/onboarding step 2: display name, username, image, bio, niche, languages, experience - P2"]
  D --> E["Step 3: connect social accounts - P3; skippable before P3"]
  E --> F["Step 4: preferred categories and platforms - P2"]
  F --> H["Step 5: /creator dashboard with recommendations from preferences + real availability - P2"]
  H --> I{"Adult eligibility policy satisfied? - P2, policy decision needed"}
  I -- no --> J["Browse only; join blocked with explanation"]
  I -- yes --> K["Ready to join campaigns - F2"]
  C -.-> P["Optional phone OTP /verify-phone when provider configured - P1"]
```

| Step | Phase | REQ | Notes |
|---|---|---|---|
| Register, verify email, login, reset | 1 | 09.A01-A05, 11.04-11.07, 31.01-31.04 | Generic errors, rate-limited (REQ-31.09) |
| Profile, preferences, recommendations | 2 | 12.01-12.02, 12.04-12.05 | - |
| Social connect | 3 | 12.03, 18.* | Before P3 the step shows "coming soon" and is skippable |
| KYC / bank | 4 | 12.06, 26.02 | **Not** collected in onboarding; only when required for earnings/withdrawal |
| Adult eligibility | 2 | 12.07 | Policy: Not specified - decision needed (PRD Q4) |

## F2. Join an open campaign / apply / accept private invite (MS §10.4, §17)

```mermaid
flowchart TD
  A["Creator opens /discover or /creator/discover - P2"] --> B["Search, sort, filter; URL-persistent - P2"]
  B --> C["Campaign card -> /campaigns/slug or /creator/campaigns/id - P2"]
  C --> D{"Primary action from backend eligibility, membership, status - P2"}
  D -- "Open: Join" --> E["Backend validates: campaign status, creator status, platform connection, duplicate membership, geo, content eligibility, capacity, availability - P2; platform check real in P3"]
  E -- pass --> F["Membership created; campaign in /creator/campaigns - P2"]
  E -- fail --> X["Specific reason shown; no join"]
  D -- "Application-only: Apply" --> G["Form: message, portfolio, account, experience, custom questions - P2"]
  G --> H["Application PENDING - P2"]
  H --> I{"Brand decision - F8"}
  I -- ACCEPTED --> F
  I -- DECLINED --> Y["Notified with status"]
  H -- "creator withdraws" --> W["WITHDRAWN"]
  H -- "timeout" --> Z["EXPIRED"]
  D -- "Private: invite link" --> J["/invite/token: expiring link or assigned invite, backend check - P2"]
  J --> E
  D -- "Already member: Submit" --> S["F3 Submit content"]
  C --> K["Save / bookmark - P2"]
```

| Step | Phase | REQ |
|---|---|---|
| Discover, filters, card, details | 2 | 10.05-10.13 |
| Join validations | 2 (platform-connection check needs P3) | 17.01 - see PRD Q7 |
| Applications and states | 2 | 17.02-17.04, 36.01 |
| Private invites | 2 | 17.05 |
| Bookmarks | 2 | 32.02 |

## F3. Submit content (MS §19, §20)

```mermaid
flowchart TD
  A["Creator publishes video on own connected account - external"] --> B["/creator/submit: choose joined campaign, paste URL - P3"]
  B --> C["Server records submission time - P3"]
  C --> D["Validate request, membership, campaign status - P3"]
  D --> E["Domain allowlist; parse + normalise URL; resolve canonical content ID via adapter - P3"]
  E --> F{"Duplicate? URL, alt format, external ID, other account, media - P3"}
  F -- yes --> R1["Rejected as duplicate, reason shown"]
  F -- no --> G["Verify connected-account ownership - P3"]
  G --> H{"Official publish time available?"}
  H -- no --> VR["VERIFICATION_REQUIRED; manual evidence path, labelled - P3"]
  H -- yes --> I{"Submitted within window? default 30 min after publication, per-campaign - P3"}
  I -- no --> R2["Rejected: outside window"]
  I -- yes --> J["Check availability; store initial metric snapshot - P3"]
  VR --> J
  J --> K["Queue automated checks + fraud analysis - P3"]
  K --> L["PENDING_REVIEW; reviewers notified - P3"]
  L --> M["Brand review - F8"]
```

Content review states (MS §20): `SUBMITTED -> VERIFYING -> (VERIFICATION_REQUIRED) -> PENDING_REVIEW -> APPROVED | REJECTED`, plus `WITHDRAWN`, `INVALIDATED`. Separate from earnings and withdrawal states.

| Step | Phase | REQ |
|---|---|---|
| Submission pipeline, allowlist, window, duplicates | 3 | 19.01-19.06, 36.02 |
| Ownership, metadata via adapters (sandbox in dev) | 3 | 18.01-18.03, 18.10 |
| Drafts of unfinished submissions | 2 (tab), 3 (content) | DS.05, D-005 |

## F4. Track earnings (MS §20, §21, §22, §27)

```mermaid
flowchart LR
  A["APPROVED submission - P3"] --> B["TRACKING: scheduled metric snapshots, quota-aware - P3"]
  B --> C["Reward engine computes newly eligible amount in paise, versioned rules - P3"]
  C --> D["ACCRUED; ledger allocation entry - P3"]
  D --> E["PENDING_SETTLEMENT: settlement round, default 7-day period - P3"]
  E --> F{"Open fraud case, dispute or verification? - P3"}
  F -- yes --> G["ON_HOLD with explicit reason - P3; ops in P4"]
  F -- no --> H["Post-settlement hold, default 3 days - P3"]
  G -- resolved --> H
  G -- confirmed invalid --> RV["REVERSED; compensating ledger entry - P3"]
  H --> I["AVAILABLE for withdrawal - P3 accounting; withdrawable in P4"]
  B -.->|metric drop or outage| N["No negative payout; outage is not deletion - P3"]
```

What the creator sees: `/creator` and `/creator/earnings` show separate figures - lifetime, estimated, pending, held, available, withdrawal processing, withdrawn - never one merged balance (MS §13, REQ-13.01). Earnings states: `NOT_ELIGIBLE, TRACKING, ACCRUED, PENDING_SETTLEMENT, ON_HOLD, AVAILABLE, REVERSED`. Defaults are test-only (D-013).

| Step | Phase | REQ |
|---|---|---|
| Snapshots, tracking schedule | 3 | 21.01-21.05 |
| CPM / fixed / retainer / pool engines | 3 | 22.01-22.07 |
| Ledger entries, settlement rounds, holds | 3 | 24.*, 27.* |
| Creator dispute of hold/rejection | 4 | 28.05 |

## F5. Withdraw (MS §26)

```mermaid
flowchart TD
  A["/creator/wallet: distinct balances - P4"] --> B{"KYC / PAN verified and payout destination verified? - P4"}
  B -- no --> C["/creator/settings/verification and /creator/settings/payouts: bank or UPI, masked; cooling period after change - P4"]
  C --> B
  B -- yes --> D["Enter amount; backend quote: eligibility, available balance, fees, deductions - P4"]
  D --> E["Creator confirms; strong auth when required - P4"]
  E --> F["Funds transactionally reserved; Idempotency-Key - P4"]
  F --> G["REQUESTED -> UNDER_REVIEW: admin or automated policy - P4"]
  G -- rejected --> X["CANCELLED; reservation released"]
  G -- approved --> H["PROCESSING: submitted to payout provider - P4"]
  H --> I{"Provider event"}
  I -- success verified --> J["SUCCEEDED; ledger completed; receipt + notification - P4"]
  I -- definitive failure --> K["FAILED; reserved funds released - P4"]
  I -- timeout / ambiguous --> L["Query provider by existing reference; reconcile; never auto re-issue - P4"]
  L --> I
  J -.->|later provider reversal| M["REVERSED"]
```

Blocked: withdrawal during active hold, duplicate or concurrent withdrawals, unverified destinations (MS §26). Dev/staging never sends real payouts (REQ-51.02).

## F6. Brand signup and workspace (MS §11, §34)

```mermaid
flowchart TD
  A["Guest on /brands or /pricing - P1"] --> B["/register/brand - P1"]
  B --> C["Verify email - P1"]
  C --> D["Create organization + first brand - P1"]
  D --> E["/brand/team: invite members with roles owner/admin/moderator/analyst/member - P1"]
  E --> F["Invitee accepts /invite/token - P1"]
  D --> G["/brand dashboard - P2; financial metrics P3"]
  H["Existing creator"] --> I["Account menu: Switch to brand / create org - P1; no duplicate account"]
  I --> D
```

REQ: 09.A02, 11.02-11.03, 34.01-34.03 (P1); 14.* (P2/P3).

## F7. Create and fund a campaign (MS §15, §16, §25)

```mermaid
flowchart TD
  A["/brand/campaigns/new - P2"] --> S1["1 Basic info - P2"]
  S1 --> S2["2 Content type - P2"]
  S2 --> S3["3 Reward model: CPM, fixed per post, retainer, pool; incompatible settings rejected - P2"]
  S3 --> S4["4 Requirements - P2"]
  S4 --> S5["5 Budget: live estimate from backend pricing endpoint - P2"]
  S5 --> S6["6 Scheduling - P2"]
  S6 --> S7["7 Visibility: public, application-only, private - P2"]
  S7 --> S8["8 Review: rights, campaign policy, commercial terms - P2"]
  S1 -.->|autosave to backend, resume draft| DR["DRAFT - P2"]
  S8 --> PR["PENDING_REVIEW - P2"]
  PR --> AD{"Admin review - F10"}
  AD -- reject --> RJ["REJECTED"]
  AD -- approve --> AP["APPROVED -> FUNDING_REQUIRED - P2"]
  AP --> Q["Expiring quote: reward budget + platform fee + taxes via tax engine - P4"]
  Q --> O["Provider order; checkout - P4"]
  O --> W["Signed webhook verified, deduped; ledger posting - P4"]
  W --> SC["SCHEDULED; idempotent job activates at start - P2 job, P4 real funding"]
  SC --> AC["ACTIVE - P2"]
  AC <--> PA["PAUSED"]
  AC --> CL["SUBMISSIONS_CLOSED -> SETTLING -> COMPLETED -> ARCHIVED - P3"]
```

Rules: no unfunded publish; frontend payment success never trusted; immutable rule versions; cancellation honours creator obligations (MS §15, §16, §25).
**Gap - decision needed (PRD Q6):** campaigns cannot reach ACTIVE without confirmed funding, but real funding lands in P4. Options: sandbox payment adapter from P2 (REQ-51.03) or seed-only funded campaigns in dev.

## F8. Review submissions and applicants (MS §17, §20)

```mermaid
flowchart TD
  A["/brand/campaigns/id/submissions or /brand/submissions - P3"] --> B["Filter: review due; open submission card - P3"]
  B --> C["See: embed, original link, creator, account, metadata, submitted + published timestamps, snapshots, engagement, rules, auto checklist, risk, evidence, notes, history - P3"]
  C --> D{"Reviewer action; permission + expectedVersion checked - P3"}
  D -- Approve --> E["APPROVED -> earnings TRACKING - F4"]
  D -- "Reject, reason required" --> F["REJECTED; creator sees feedback; may appeal - P4"]
  D -- "Request clarification / correction" --> G["Creator responds"]
  G --> C
  D -- "Flag / escalate" --> H["Admin risk queue - F10"]
  I["/brand/campaigns/id/applications - P2"] --> J{"Accept / Decline - P2"}
```

Automated checks are shown as assistive, never infallible (REQ-20.03). A creator cannot approve own content; brands cannot review other brands' submissions (MS §11).

## F9. Agency (MS §34, §44)

```mermaid
flowchart TD
  A["Agency registers / creates agency org - P2"] --> B["Request agency verification - P2; verified fee tier gated until P3/P4"]
  A --> C["/agency/clients: invite client brand - P2"]
  C --> D["Client accepts /invite/token; agency gets scoped access - P2"]
  D --> E["/agency/campaigns: create/manage client campaigns via F7 - P2"]
  E --> F["/agency/analytics and /agency/reports: cross-campaign and client reports - P2; real metrics P3"]
  A --> G["/agency/team: team permissions - P2"]
  E --> H["/agency/billing - P4"]
```

Tenant isolation on every endpoint (REQ-34.06). Agency scope details (what a client must approve, who funds): Not specified - decision needed.

## F10. Admin moderation and operations (MS §28, §38, §43)

```mermaid
flowchart TD
  L["Admin login with mandatory 2FA - P1"] --> Q{"Queue"}
  Q --> C1["/admin/campaigns: approve / reject / suspend, reason recorded - P2"]
  Q --> U1["/admin/users: suspend / reactivate - P1"]
  Q --> F1["/admin/fraud: signals, score, evidence, related accounts - P3 signals, P4 workspace"]
  F1 --> F2{"Risk band 0-29 / 30-59 / 60-100, configurable"}
  F2 -- low --> F3["Normal review"]
  F2 -- medium --> F4["Warning / extra verification"]
  F2 -- high --> F5["Financial hold + investigation + recorded decision - P4"]
  F5 --> F6["/admin/payout-holds: release or resolve; disputes /admin/disputes - P4"]
  Q --> K1["/admin/kyc: approve / reject - P4"]
  Q --> W1["/admin/withdrawals: approve / reject / reconcile - P4"]
  Q --> R1["/admin/refunds - P4"]
  Q --> J1["/admin/ledger adjustment request"] --> J2["Second approver approves - maker-checker - P3/P4"]
  Q --> S1["/admin/settings, /admin/feature-flags: versioned config, prospective only - P1; impact preview P3"]
  C1 --> AU["All actions -> /admin/audit-logs - P1"]
  F6 --> AU
  J2 --> AU
```

Constraints (MS §11): support agent cannot reveal encrypted identity documents; finance operator cannot silently modify the ledger; moderator cannot transfer money; high-risk adjustments need independent approval (REQ-38.10).

## Open flow questions (decision needed)

| # | Question | Flow |
|---|---|---|
| UF-1 | Sandbox funding vs seeded campaigns before P4 | F7 |
| UF-2 | Join "platform connection" validation before P3 | F2 |
| UF-3 | Application expiry duration | F2 (not specified) |
| UF-4 | Withdrawal auto-approval policy thresholds | F5 (not specified) |
| UF-5 | Payout destination cooling period length | F5 (configurable; value not specified) |
| UF-6 | Agency-client approval model and who funds | F9 |
| UF-7 | Whether admin campaign review is required for every campaign or risk-based | F7 (MS §16 lists PENDING_REVIEW; policy not specified) |
