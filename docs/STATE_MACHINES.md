# CLIPX — State Machines

> **Status (2026-11-27): PLANNING DOCUMENT. NOTHING IMPLEMENTED.** Source: `docs/MASTER_SPECIFICATION.md` (`MS §N`); requirements `REQ-xx.yy`; rules `BR-xxx` (`BUSINESS_RULES.md`); tables (`DATABASE_SCHEMA.md`). Covers REQ-03.11, REQ-16.01–16.02, REQ-17.03, REQ-20.04–20.07, REQ-25.04.
>
> State names in §1–§7 are **exactly the spec's**. Machines/states marked **(proposed)** are not defined by the spec and need approval. Transitions not in the spec's explicit sequence are marked `P` (proposed) in the "Src" column; `S` = stated or directly implied by the spec.

## 0. Conventions (all machines)

| Topic | Rule | Source |
|---|---|---|
| Enforcement | One server-side `transition(entity, to, ctx)` per machine. It loads the row `FOR UPDATE` (or checks `version`), checks the allowed-transition table below, evaluates the guard, then writes state + side effects **in one DB transaction**. A DB trigger re-checks allowed `(from,to)` pairs for financial/lifecycle machines. **Phase 2 status (D-038, P-7 resolved):** triggers exist for `campaigns` (§1, incl. C18 reinstate to `status_before_suspension`), `campaign_applications` (§2) and `campaign_invitations` (§7a) (migration `20261128104940_state_transition_triggers`; a refused pair raises SQLSTATE 23514, mapped to 409). Membership, support tickets, organization invitations, agency relationships and user accounts are application-enforced; later-phase machines get triggers with their tables | MS §16, §29 "Valid state transitions" |
| Illegal transition | 409 with domain code (`INVALID_SUBMISSION_TRANSITION` from MS §39; for other machines `INVALID_<ENTITY>_TRANSITION` — proposed) | MS §39 |
| Concurrency | Client actions send `expectedVersion`; mismatch → 409 (`CAMPAIGN_VERSION_CONFLICT` for campaigns) | MS §16, §36 |
| Audit | Every transition writes `audit_logs` (actor, from, to, reason, request id). Submissions also write `submission_status_history` | MS §16, §20 |
| Outbox | Every transition writes an `outbox_events` row `<entity>.<to_state_lowercase>` (e.g. `campaign.active`); notifications/emails/provider calls are driven from the outbox, never inside the tx | MS §39 |
| Ledger | Ledger postings named below use MS §24 event types and are posted in the same transaction; external provider calls happen after commit | MS §24, §39 |
| Idempotency | Repeating a transition already applied with the same operation id is a no-op that returns the current state | MS §27, §40 |
| Separation | Content review, earnings, withdrawal and payment are separate machines; never collapse them into one status | MS §20 |

Roles (MS §11): **BO** brand owner, **BA** brand admin, **BM** brand moderator, **CR** creator, **PA** platform admin, **SA** super admin, **FA** finance admin, **RR** risk reviewer, **SUP** support agent, **SYS** system/worker, **PRV** provider webhook. Exact role→permission grants live in PERMISSIONS_MATRIX.md (not yet written); roles below are proposals.

---

## 1. Campaign — MS §16 · REQ-16.01–16.08 · BR-201–BR-219

States (spec): `DRAFT, PENDING_REVIEW, APPROVED, FUNDING_REQUIRED, SCHEDULED, ACTIVE, PAUSED, SUBMISSIONS_CLOSED, SETTLING, COMPLETED, ARCHIVED` + `REJECTED, CANCELLED, SUSPENDED`.
Terminal: `ARCHIVED`. Effectively final (only → ARCHIVED): `COMPLETED`, `CANCELLED`, `REJECTED` (P: REJECTED may return to DRAFT, SM-C5).

| # | From | To | Trigger | Actor | Guard | Side effects | Src |
|---|---|---|---|---|---|---|---|
| C1 | DRAFT | PENDING_REVIEW | `POST /campaigns/:id/submit-for-review` | BO, BA | All builder steps valid; single reward model (BR-202); budget ≥ min (BR-205); rights/policy/terms acceptances recorded (BR-207) | audit; outbox `campaign.pending_review` → notify admins | S |
| C2 | PENDING_REVIEW | APPROVED | `POST /admin/campaigns/:id/approve` | PA | Reviewer not a member of the campaign's org (P) | audit with reason; outbox | S |
| C3 | PENDING_REVIEW | REJECTED | `POST /admin/campaigns/:id/reject` | PA | Reason required (MS §38) | audit; outbox → notify brand | S |
| C4 | APPROVED | FUNDING_REQUIRED | automatic after C2 when confirmed funding < required reward budget | SYS | Funding not confirmed | outbox → notify brand to fund; audited as SYS (`actorUserId` null) with `metadata.initiatedByUserId` = the approving reviewer and `causedByAction` `campaign.approved` (D-037 P-6) | S |
| C5 | APPROVED | SCHEDULED | `POST /campaigns/:id/publish` or `/schedule` | BO, BA | Funding already confirmed (skip FUNDING_REQUIRED) | as C6 | P (SM-C1) |
| C6 | FUNDING_REQUIRED | SCHEDULED | `publish`/`schedule` after `CAMPAIGN_FUNDING_CONFIRMED` posted | BO, BA | Confirmed funding ≥ reward budget; approval still valid; `starts_at` set | **Create immutable `campaign_rule_versions` row, set `active_rule_version_id`** (BR-208); audit; outbox | S |
| C7 | SCHEDULED | ACTIVE | `campaign-scheduling` job when `starts_at ≤ now` | SYS | Funded + approved; not suspended; idempotent (BR-211) | outbox `campaign.active` → public discovery (if PUBLIC); pending, unexpired ASSIGNED invitations not yet announced are notified once, in the same transaction (D-039 F2) | S |
| C8 | ACTIVE | PAUSED | `POST /campaigns/:id/pause` | BO, BA | — | new submissions rejected unless rules allow (BR-212); notify members "Campaign paused" | S |
| C9 | PAUSED | ACTIVE | `POST /campaigns/:id/resume` | BO, BA | `ends_at` not passed; budget not exhausted (P) | outbox; invitation notices as C7 (D-039 F2) | S |
| C10 | ACTIVE | SUBMISSIONS_CLOSED | `POST /campaigns/:id/close-submissions` **or** `campaign-expiration` job at submission deadline / `ends_at` | BO, BA, SYS | — | No new submissions/joins; existing obligations kept (BR-214); notify "Campaign ending" to ACTIVE members, also when the job closes (D-037 R-8; dedupe `campaign_ending:<id>:v<version>`) | S |
| C11 | PAUSED | SUBMISSIONS_CLOSED | close-submissions or deadline passes while paused | BO, BA, SYS | — | as C10 | P |
| C12 | SUBMISSIONS_CLOSED | SETTLING | `POST /campaigns/:id/end` or job when every tracking window has ended | BO, BA, SYS | No submission still in its tracking window, or brand ends early per rules (SM-C2) | Final tracking reads queued; final settlement rounds scheduled | P (trigger) |
| C13 | SETTLING | COMPLETED | job after final round + holds | SYS | `reserved = 0`; every earning record AVAILABLE/REVERSED/NOT_ELIGIBLE; no open holds, disputes, fraud cases (BR-214) | `CAMPAIGN_UNALLOCATED` remainder becomes refundable → `refund-processing` (P4); outbox → notify "Campaign completed" | S |
| C14 | COMPLETED | ARCHIVED | `POST /campaigns/:id/archive` | BO, BA, PA | — | Hidden from default lists; records preserved | S |
| C15 | DRAFT, PENDING_REVIEW, APPROVED, FUNDING_REQUIRED, SCHEDULED | CANCELLED | `POST /campaigns/:id/cancel` | BO, BA | No obligations exist (pre-active) | If funded: full reward budget refundable; fee refund per BR-725; audit; outbox | S |
| C16 | ACTIVE, PAUSED, SUBMISSIONS_CLOSED | CANCELLED | `POST /campaigns/:id/cancel` | BO, BA (+ PA approval P) | Obligations accounted (BR-215) | Submissions closed; existing reserved/allocated rewards keep settling; **refundable = unallocated only** (BR-215); audit | S (P: settle-after-cancel, SM-C3) |
| C17 | PENDING_REVIEW…SETTLING (any non-terminal except DRAFT) | SUSPENDED | `POST /admin/campaigns/:id/suspend` | PA, RR (P) | Reason required | Joins/submissions/new commitments blocked; settlements paused (P); financial records preserved (BR-216) | S |
| C18 | SUSPENDED | previous state | admin reinstate | PA | Investigation resolved | outbox; invitation notices as C7 when the previous state is ACTIVE (D-039 F2) | P (SM-C4; no endpoint in MS §38) |
| C19 | SUSPENDED | CANCELLED | admin decision | PA (+FA for refunds) | as C16 | as C16 | P |
| C20 | REJECTED | DRAFT | brand edits to resubmit: a builder save, or adding/removing a campaign file (D-037 R-4); an unedited REJECTED campaign cannot be submitted | BO, BA | — | audit `campaign.returned_to_draft`, outbox `campaign.draft` | P (SM-C5) |
| C21 | CANCELLED, REJECTED | ARCHIVED | archive | BO, BA, PA | No open obligations | — | P |
| C22 | APPROVED, FUNDING_REQUIRED, SCHEDULED | PENDING_REVIEW | side effect of `POST /campaigns/:id/assets` or `DELETE /campaigns/:id/assets/:assetId` (not a brand action) | BO, BA, agency owner/manager (`campaign:update`) | A material asset change after approval (F5, D-033). Assets are locked (409 `ASSETS_LOCKED`) in PENDING_REVIEW and every live or final state | audit `campaign.approval_invalidated` (from, to, reason, requestId); outbox `campaign.pending_review`; review fields cleared | S (2026-11-28) |
| — | DRAFT | (soft deleted) | `DELETE /campaigns/:id` | BO, BA | Never funded (BR-210) | `deleted_at` set | S (not a state) |

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> PENDING_REVIEW : submit-for-review
    PENDING_REVIEW --> APPROVED : admin approve
    PENDING_REVIEW --> REJECTED : admin reject
    REJECTED --> DRAFT : edit (proposed)
    APPROVED --> PENDING_REVIEW : asset change (C22)
    FUNDING_REQUIRED --> PENDING_REVIEW : asset change (C22)
    SCHEDULED --> PENDING_REVIEW : asset change (C22)
    APPROVED --> FUNDING_REQUIRED : not funded
    APPROVED --> SCHEDULED : publish, already funded (proposed)
    FUNDING_REQUIRED --> SCHEDULED : funding confirmed + publish
    SCHEDULED --> ACTIVE : scheduling job
    ACTIVE --> PAUSED : pause
    PAUSED --> ACTIVE : resume
    ACTIVE --> SUBMISSIONS_CLOSED : close / deadline
    PAUSED --> SUBMISSIONS_CLOSED : close / deadline (proposed)
    SUBMISSIONS_CLOSED --> SETTLING : end / tracking over
    SETTLING --> COMPLETED : all obligations resolved
    COMPLETED --> ARCHIVED : archive
    DRAFT --> CANCELLED
    PENDING_REVIEW --> CANCELLED
    APPROVED --> CANCELLED
    FUNDING_REQUIRED --> CANCELLED
    SCHEDULED --> CANCELLED
    ACTIVE --> CANCELLED : obligations kept
    PAUSED --> CANCELLED : obligations kept
    SUBMISSIONS_CLOSED --> CANCELLED : obligations kept
    ACTIVE --> SUSPENDED : admin
    PAUSED --> SUSPENDED : admin
    SCHEDULED --> SUSPENDED : admin
    SETTLING --> SUSPENDED : admin
    SUSPENDED --> ACTIVE : reinstate (proposed)
    SUSPENDED --> CANCELLED : (proposed)
    CANCELLED --> ARCHIVED
    REJECTED --> ARCHIVED
    ARCHIVED --> [*]
```
(Diagram shows SUSPENDED from the main active states; per C17 it may be entered from any non-terminal state except DRAFT, and C18 returns to the prior state.)

---

## 2. Campaign application — MS §17 · REQ-17.03, REQ-36.01 · BR-303–BR-305

States (spec): `PENDING, ACCEPTED, DECLINED, WITHDRAWN, EXPIRED`. Terminal: all except `PENDING`.

| # | From | To | Trigger | Actor | Guard | Side effects | Src |
|---|---|---|---|---|---|---|---|
| A1 | (none) | PENDING | `POST /campaigns/:id/applications` | CR | Campaign `APPLICATION_ONLY` and accepting (ACTIVE or SCHEDULED — P); creator eligible (BR-301); no other PENDING (BR-304) | outbox → notify brand "Campaign application received" | S |
| A2 | PENDING | ACCEPTED | `POST /applications/:id/accept` | BO, BA, BM (P) | Campaign still accepting; capacity available; `expectedVersion` | **Insert `campaign_members`** (`joined_via=APPLICATION`, accepted rule version); notify "Application accepted" | S |
| A3 | PENDING | DECLINED | `POST /applications/:id/decline` | BO, BA, BM (P) | Reason optional (not specified) | notify "Application declined" | S |
| A4 | PENDING | WITHDRAWN | `POST /applications/:id/withdraw` | CR (owner) | — | notify brand (P) | S |
| A5 | PENDING | EXPIRED | job at `expires_at`, or campaign leaves accepting states (P) | SYS | Expiry period: Not specified — decision needed | notify creator (P) | S (trigger P) |

```mermaid
stateDiagram-v2
    [*] --> PENDING : apply
    PENDING --> ACCEPTED : brand accepts (creates membership)
    PENDING --> DECLINED : brand declines
    PENDING --> WITHDRAWN : creator withdraws
    PENDING --> EXPIRED : expiry job
    ACCEPTED --> [*]
    DECLINED --> [*]
    WITHDRAWN --> [*]
    EXPIRED --> [*]
```
Re-applying after DECLINED/WITHDRAWN/EXPIRED creates a new application (P; SM-A1).

---

## 3. Submission content review — MS §19, §20 · REQ-19.01–19.04, REQ-20.02–20.04, REQ-36.03 · BR-401–BR-417

States (spec): `SUBMITTED, VERIFYING, VERIFICATION_REQUIRED, PENDING_REVIEW, APPROVED, REJECTED, WITHDRAWN, INVALIDATED`.
Terminal: `WITHDRAWN`, `INVALIDATED`; `REJECTED` is terminal unless an appeal is upheld (S3-14).

Synchronous checks at `POST /campaigns/:id/submissions` (membership, campaign status, allowlisted domain, URL parse, duplicate, window on server time) fail the request with 4xx and **create no row** (P). Checks needing provider calls happen asynchronously in `VERIFYING`.

| # | From | To | Trigger | Actor | Guard | Side effects | Src |
|---|---|---|---|---|---|---|---|
| S1 | (none) | SUBMITTED | `POST /campaigns/:id/submissions` | CR | Sync checks pass; `submitted_at` = server time (BR-406); DB uniqueness (BR-408/409) | Insert submission, status history; 202 response | S |
| S2 | SUBMITTED | VERIFYING | same tx, enqueue | SYS | — | outbox → `submission-verification` job | S (API example returns VERIFYING) |
| S3 | VERIFYING | PENDING_REVIEW | verification job success | SYS | Ownership verified; official `published_at` within window; content available; canonical id unique | Initial metric snapshot stored; `fraud-assessment` queued; reviewers notified "Submission received" (BR-410) | S |
| S4 | VERIFYING | VERIFICATION_REQUIRED | publish time unavailable (BR-407) / ownership not auto-verifiable / provider unavailable after retries (P) | SYS | — | Creator asked for manual evidence; ops visible | S |
| S5 | VERIFYING | REJECTED | definitive failure: window expired on official timestamp, ownership mismatch, duplicate found async | SYS | `reason_code` required | notify "Submission rejected" | P (system rejection) |
| S6 | VERIFICATION_REQUIRED | PENDING_REVIEW | manual evidence reviewed and accepted, or re-verification succeeds | RR, SUP (P), SYS | Evidence labeled manual + reviewed (BR-416) | as S3 | S |
| S7 | VERIFICATION_REQUIRED | REJECTED | evidence insufficient / not provided in time (deadline: decision) | RR, SYS | reason required | notify | P |
| S8 | PENDING_REVIEW | APPROVED | `POST /submissions/:id/approve` | BO, BA, BM | `expectedVersion`; reviewer ≠ creator (BR-104); same brand (BR-105); for FIXED_PER_POST budget reserved or reservable (BR-622/623); not under blocking fraud hold (P: approval allowed while earnings held, BR-415) | `submission_reviews` row; earning record → TRACKING (CPM/pool) or allocation (fixed post); retainer deliverable counted; notify "Submission approved" | S |
| S9 | PENDING_REVIEW | REJECTED | `POST /submissions/:id/reject` | BO, BA, BM | `expectedVersion`; `reasonCode` + reason (BR-412) | Release fixed-post reservation (`REWARD_RESERVATION_RELEASE`); notify "Submission rejected" | S |
| S10 | PENDING_REVIEW | PENDING_REVIEW | `request-clarification` / request correction | BO, BA, BM | — | `awaiting_creator=true` flag (P); notify "Clarification requested" | P (SM-S1: no spec state) |
| S11 | SUBMITTED, VERIFYING, VERIFICATION_REQUIRED, PENDING_REVIEW | WITHDRAWN | `POST /submissions/:id/withdraw` | CR (owner) | Not yet APPROVED (P) | Release reservation if any | S (from-states P) |
| S12 | APPROVED | INVALIDATED | fraud confirmed / content deleted or edited in breach of rules (BR-505) / rights violation | RR, PA | Recorded decision + reason (MS §28) | Earning records → REVERSED (compensating ledger) or ON_HOLD pending decision; notify | S (triggers P) |
| S13 | PENDING_REVIEW | (flag) | `POST /submissions/:id/report` / flag for investigation / escalate | BO, BA, BM | — | `fraud_cases` row or support escalation; state unchanged (P) | P |
| S14 | REJECTED | PENDING_REVIEW | dispute/appeal upheld (`POST /submissions/:id/appeals` → §17) | RR, PA | Appeal resolved UPHELD | Re-review by a different reviewer (P) | P |

```mermaid
stateDiagram-v2
    [*] --> SUBMITTED : creator submits
    SUBMITTED --> VERIFYING : enqueue checks
    VERIFYING --> PENDING_REVIEW : verified
    VERIFYING --> VERIFICATION_REQUIRED : no official timestamp / manual needed
    VERIFYING --> REJECTED : definitive failure (proposed)
    VERIFICATION_REQUIRED --> PENDING_REVIEW : evidence accepted
    VERIFICATION_REQUIRED --> REJECTED : evidence insufficient (proposed)
    PENDING_REVIEW --> APPROVED : brand approves
    PENDING_REVIEW --> REJECTED : brand rejects with reason
    PENDING_REVIEW --> PENDING_REVIEW : clarification requested (proposed)
    SUBMITTED --> WITHDRAWN : creator
    VERIFYING --> WITHDRAWN : creator
    VERIFICATION_REQUIRED --> WITHDRAWN : creator
    PENDING_REVIEW --> WITHDRAWN : creator
    APPROVED --> INVALIDATED : fraud / rule breach
    REJECTED --> PENDING_REVIEW : appeal upheld (proposed)
    WITHDRAWN --> [*]
    INVALIDATED --> [*]
    REJECTED --> [*]
    APPROVED --> [*]
```

### 3a. Submission verification_status **(proposed)** — REQ-19.01
`PENDING → VERIFIED | MANUAL_REQUIRED | FAILED`; `MANUAL_REQUIRED → VERIFIED | FAILED`. Mirrors S3–S7; stored in `submissions.verification_status` (MS §29 column; values from MS §36 example `PENDING`, §33 `VERIFIED`; rest proposed).

---

## 4. Earnings — MS §20, §22, §27 · REQ-20.05, REQ-27.01–27.04 · BR-601–BR-646, BR-801–BR-807

States (spec): `NOT_ELIGIBLE, TRACKING, ACCRUED, PENDING_SETTLEMENT, ON_HOLD, AVAILABLE, REVERSED`.
Entity: `earning_records`, **one per submission per settlement round** (proposed, DECISION-DB-19).
Terminal: `NOT_ELIGIBLE`, `REVERSED`; `AVAILABLE` is final for the record (spending happens via withdrawal reservations at the account level).
Semantics (proposed interpretation of spec order, SM-E1): ACCRUED = allocated in an open round; PENDING_SETTLEMENT = round period ended, awaiting round close; ON_HOLD = closed and held (post-settlement hold or risk hold); AVAILABLE = withdrawable.

| # | From | To | Trigger | Actor | Guard | Side effects (ledger per MS §24) | Src |
|---|---|---|---|---|---|---|---|
| E1 | (none) | TRACKING | submission APPROVED (S8) and round open; or new round opens for a tracked submission | SYS | Within tracking window (BR-507) | Row created | S (P trigger) |
| E2 | (none)/TRACKING | NOT_ELIGIBLE | submission not approved by cutoff; below minimum eligible views at cutoff; outside window | SYS | — | none (zero amount) | S (P trigger) |
| E3 | TRACKING | ACCRUED | `reward-calculation` job produces `new_allocation > 0` (BR-602–605) | SYS | Budget lock held; per-creator allowance; idempotency key | `reward_allocations` insert; **REWARD_ALLOCATION**: Dr campaign reserved/unallocated → Cr creator pending earnings; budget projection updated | S |
| E4 | ACCRUED | ACCRUED | further allocations in the same round | SYS | as E3 | as E3 (cumulative minus prior, BR-004) | S |
| E5 | TRACKING, ACCRUED | PENDING_SETTLEMENT | round `metric_cutoff_at` reached (`settlement-round-close` start) | SYS | — | Final calculation for the round | P |
| E6 | PENDING_SETTLEMENT | ON_HOLD | round CLOSED (§11) | SYS | Idempotent close (BR-803) | **CREATOR_SERVICE_FEE_RECOGNITION** (Dr creator pending → Cr fee revenue/deferred, P), **APPLICABLE_TAX_WITHHOLDING** if tax profile says so (simulated in test), **REWARD_HOLD** (Dr creator pending → Cr creator held); `payout_holds` row `POST_SETTLEMENT_HOLD`, `release_at = closed_at + hold days` (TEST-ONLY 3d); notify "Settlement completed" | S |
| E7 | ACCRUED, PENDING_SETTLEMENT | ON_HOLD | High-risk assessment / open dispute / verification required (BR-1204) | SYS, RR | Hold reason required (BR-805) | `payout_holds` row; REWARD_HOLD for the held amount; notify "Fraud hold" (wording per BR-1205) | S |
| E8 | ON_HOLD | AVAILABLE | `reward-hold-release` job | SYS | `release_at ≤ now` **and no ACTIVE blocking hold** (fraud/dispute/verification) (BR-804) | **REWARD_HOLD_RELEASE**: Dr creator held → Cr creator available; notify "Earnings available" | S |
| E9 | ON_HOLD | AVAILABLE | `POST /admin/payout-holds/:id/release` | RR, FA | Last blocking hold resolved; post-settlement timer elapsed | as E8; notify "Hold resolved" | S |
| E10 | TRACKING, ACCRUED, PENDING_SETTLEMENT, ON_HOLD | REVERSED | submission INVALIDATED / fraud confirmed / hold resolved as forfeited | RR, PA (maker-checker for amounts, P) | Reason recorded | Compensating transaction linked to originals, funds return to campaign unallocated (P; SM-E2); notify | S (P detail) |
| E11 | AVAILABLE | REVERSED | post-availability clawback | RR + FA (maker-checker) | Only the amount not reserved/withdrawn; never makes available balance negative (BR-743) | Compensating ledger tx | P (SM-E3) |

```mermaid
stateDiagram-v2
    [*] --> TRACKING : submission approved
    [*] --> NOT_ELIGIBLE
    TRACKING --> NOT_ELIGIBLE : nothing eligible at cutoff
    TRACKING --> ACCRUED : allocation posted
    ACCRUED --> ACCRUED : further allocation
    TRACKING --> PENDING_SETTLEMENT : round cutoff (proposed)
    ACCRUED --> PENDING_SETTLEMENT : round cutoff
    PENDING_SETTLEMENT --> ON_HOLD : round closed, post-settlement hold
    ACCRUED --> ON_HOLD : risk/dispute hold
    PENDING_SETTLEMENT --> ON_HOLD : risk/dispute hold
    ON_HOLD --> AVAILABLE : timer elapsed and no blocking hold
    TRACKING --> REVERSED : invalidated
    ACCRUED --> REVERSED : invalidated
    PENDING_SETTLEMENT --> REVERSED : invalidated
    ON_HOLD --> REVERSED : forfeited
    AVAILABLE --> REVERSED : clawback (proposed)
    NOT_ELIGIBLE --> [*]
    REVERSED --> [*]
    AVAILABLE --> [*]
```

---

## 5. Withdrawal — MS §20, §26, §37 · REQ-20.06, REQ-26.03–26.06, REQ-37.03 · BR-901–BR-914

States (spec): `REQUESTED, UNDER_REVIEW, PROCESSING, SUCCEEDED, FAILED, REVERSED, CANCELLED`.
Terminal: `FAILED`, `CANCELLED`, `REVERSED`; `SUCCEEDED` (only → REVERSED).

| # | From | To | Trigger | Actor | Guard | Side effects | Src |
|---|---|---|---|---|---|---|---|
| W1 | (none) | REQUESTED | `POST /withdrawals` + `Idempotency-Key` | CR | Valid quote; amount ≥ min (BR-903); ≤ available; KYC if required; payout account version VERIFIED and outside cooling period; no active hold (BR-806); strong auth if required | **CREATOR_WITHDRAWAL_RESERVATION**: Dr creator available → Cr creator withdrawals payable, **same tx** (BR-904); idempotency record; notify "Withdrawal requested" | S |
| W2 | REQUESTED | UNDER_REVIEW | same tx (review policy applies) | SYS | — | API returns `UNDER_REVIEW` (MS §37 example) | S |
| W3 | REQUESTED | PROCESSING | automated policy approves (criteria: decision) | SYS | Policy satisfied | outbox → `withdrawal-processing` | S (policy P) |
| W4 | UNDER_REVIEW | PROCESSING | `POST /admin/withdrawals/:id/approve` | FA | Approver ≠ requester; still no hold; destination still verified | audit; outbox → `withdrawal-processing` creates `payout_attempts` with unique `provider_reference` | S |
| W5 | UNDER_REVIEW | CANCELLED | `POST /admin/withdrawals/:id/reject` (reason) | FA, RR | — | **Release reservation**: Dr withdrawals payable → Cr creator available; notify | S (reject→CANCELLED is P, SM-W1) |
| W6 | REQUESTED, UNDER_REVIEW | CANCELLED | `POST /withdrawals/:id/cancel` | CR (owner) | Not yet PROCESSING | as W5 | S |
| W7 | PROCESSING | PROCESSING | provider timeout / ambiguous response | SYS | — | **No new payout**; `payout-reconciliation` queries provider by existing reference (BR-910); ops alert if stuck (MS §50) | S |
| W8 | PROCESSING | SUCCEEDED | verified provider success (signed webhook and/or status query) | PRV, SYS | Amount/currency/reference match | **PAYOUT_COMPLETION**: Dr withdrawals payable → Cr provider clearing; receipt; notify "Withdrawal completed" | S |
| W9 | PROCESSING | FAILED | definitive provider failure | PRV, SYS | Failure is definitive (not ambiguous) | **PAYOUT_FAILURE_RELEASE**: Dr withdrawals payable → Cr creator available; notify "Withdrawal failed" | S |
| W10 | SUCCEEDED | REVERSED | provider reports reversal/return after success | PRV, SYS | Verified event | Compensating ledger (target account: SM-W2); notify; ops review | S (P detail) |
| W11 | PROCESSING | PROCESSING | `POST /admin/withdrawals/:id/reconcile` | FA | — | Manual reconcile query; never re-submits blindly | S |

```mermaid
stateDiagram-v2
    [*] --> REQUESTED : creator requests (funds reserved)
    REQUESTED --> UNDER_REVIEW : review required
    REQUESTED --> PROCESSING : auto-approved policy
    REQUESTED --> CANCELLED : creator cancels
    UNDER_REVIEW --> PROCESSING : finance approves
    UNDER_REVIEW --> CANCELLED : rejected or creator cancels
    PROCESSING --> PROCESSING : ambiguous, reconcile
    PROCESSING --> SUCCEEDED : verified success
    PROCESSING --> FAILED : definitive failure (reservation released)
    SUCCEEDED --> REVERSED : provider reversal
    CANCELLED --> [*]
    FAILED --> [*]
    REVERSED --> [*]
    SUCCEEDED --> [*]
```

### 5a. Payout attempt **(proposed)**
`SUBMITTED → PENDING → SUCCEEDED | FAILED`; `SUBMITTED/PENDING → UNKNOWN` (timeout) `→ SUCCEEDED | FAILED` only via reconciliation. At most one in-flight attempt per withdrawal (DB partial unique). A new attempt is allowed only after the previous is definitively FAILED **and** the withdrawal policy permits retry (SM-W3); otherwise the withdrawal goes FAILED.

---

## 6. Payment (brand funding) — MS §25 · REQ-25.02–25.05 · BR-1001–BR-1007

States (spec): `CREATED, PENDING, AUTHORIZED, CAPTURED, FAILED, CANCELLED, PARTIALLY_REFUNDED, REFUNDED, DISPUTED`.
Terminal: `FAILED`, `CANCELLED`, `REFUNDED`. Entity: `payment_orders` (+ `payment_transactions`).
Out-of-order webhooks: every event is stored (dedup on provider event id); a transition is applied only if allowed from the current state; an event implying an earlier state is recorded and ignored (P).

| # | From | To | Trigger | Actor | Guard | Side effects | Src |
|---|---|---|---|---|---|---|---|
| P1 | (none) | CREATED | `POST /campaigns/:id/funding/order` (or top-up) | BO, BA | Quote OPEN, unexpired, accepted; idempotency key | Provider order created **after commit** via outbox (P); `provider_order_id` stored | S |
| P2 | CREATED | PENDING | checkout started / provider payment attempt event | PRV | Signature valid | `webhook_events` row | S |
| P3 | PENDING | AUTHORIZED | provider `authorized` event | PRV | Amount = quote total, currency INR | — | S |
| P4 | AUTHORIZED, PENDING | CAPTURED | provider `captured` event + backend verification of provider evidence | PRV, SYS | Amount/currency match (`PAYMENT_AMOUNT_MISMATCH`); signature; not already processed | **CAMPAIGN_FUNDING_CONFIRMED** (or **CAMPAIGN_TOP_UP**): Dr provider clearing → Cr campaign unallocated reward funds, deferred platform fees, tax liability (split per quote; P); budget projection; campaign may proceed C6; `invoice-generation` queued; receipt | S (PENDING→CAPTURED direct is P for auto-capture) |
| P5 | CREATED, PENDING | CANCELLED | abandonment / quote expiry detected by `payment-reconciliation` | SYS | No capture at provider | — | S |
| P6 | AUTHORIZED | CANCELLED | authorization voided/expired | PRV, SYS | — | — | P |
| P7 | PENDING, AUTHORIZED | FAILED | provider failure event | PRV | — | notify brand | S |
| P8 | CAPTURED | PARTIALLY_REFUNDED | refund succeeded for part | SYS (refund §15) | Refund ≤ refundable (excludes reserved/allocated, BR-1006) | **REFUND** ledger tx | S |
| P9 | CAPTURED, PARTIALLY_REFUNDED | REFUNDED | refunds total = captured | SYS | as P8 | **REFUND** | S |
| P10 | CAPTURED, PARTIALLY_REFUNDED | DISPUTED | provider chargeback opened | PRV | — | **CHARGEBACK** posting/hold (P; BR-1007); fraud/ops alert | S |
| P11 | DISPUTED | CAPTURED / PARTIALLY_REFUNDED | dispute won | PRV | — | **REFUND_REVERSAL**/chargeback reversal (P) | P (SM-P1) |
| P12 | DISPUTED | REFUNDED | dispute lost (full) | PRV | — | as BR-1007 | P (SM-P1) |

```mermaid
stateDiagram-v2
    [*] --> CREATED : order created
    CREATED --> PENDING : checkout started
    PENDING --> AUTHORIZED : authorized
    PENDING --> CAPTURED : auto-capture (proposed)
    AUTHORIZED --> CAPTURED : captured and verified
    CREATED --> CANCELLED : abandoned / expired
    PENDING --> CANCELLED : abandoned / expired
    AUTHORIZED --> CANCELLED : auth voided (proposed)
    PENDING --> FAILED
    AUTHORIZED --> FAILED
    CAPTURED --> PARTIALLY_REFUNDED : partial refund
    PARTIALLY_REFUNDED --> REFUNDED : remaining refunded
    CAPTURED --> REFUNDED : full refund
    CAPTURED --> DISPUTED : chargeback
    PARTIALLY_REFUNDED --> DISPUTED : chargeback
    DISPUTED --> CAPTURED : won (proposed)
    DISPUTED --> REFUNDED : lost (proposed)
    FAILED --> [*]
    CANCELLED --> [*]
    REFUNDED --> [*]
```

---

## 7. Campaign membership **(proposed states)** — MS §17, §35 `join/leave`
`ACTIVE → LEFT` (`POST /campaigns/:id/leave`, CR) · `ACTIVE → REMOVED` (brand/admin, reason). Leaving does not cancel approved submissions' earnings (BR-212/214 analogue, P). Re-join reactivates the same row (unique membership, SM-A2).

---

## 7a. Campaign invitation (implemented in Phase 2) — MS §17 · REQ-17.05

Types: **LINK** (shared, multi-use; stays PENDING while uses remain) and **ASSIGNED** (one creator). Every transition writes an audit row (actor, before/after, from/to) and an outbox row `campaign_invitation.<state>` in the same transaction (D-037 R-7). System rows: actorType `system`, `actorUserId` null; when a person's action caused them, `metadata.initiatedByUserId` and `causedByAction`.

| From | To | Trigger | Actor | Audit action | Outbox topic |
|---|---|---|---|---|---|
| — | PENDING | `POST /campaigns/:id/invitations` | BO, BA, agency (delegated) | `campaign.invitation_created` | `campaign_invitation.pending` |
| PENDING (LINK) | PENDING (use count + 1) | join through the link | CR | `campaign.invitation_used` | `campaign_invitation.used` |
| PENDING (ASSIGNED) | ACCEPTED | join (`POST /campaigns/:id/join`) or accept | CR (invitee) | `campaign.invitation_used` | `campaign_invitation.accepted` |
| PENDING (ASSIGNED) | DECLINED | decline | CR (invitee) | `campaign.invitation_declined` | `campaign_invitation.declined` |
| PENDING | REVOKED | `DELETE /campaigns/:id/invitations/:invitationId`, or the campaign leaves PRIVATE (system, initiated by the editor) | BO, BA, SYS | `campaign.invitation_revoked` | `campaign_invitation.revoked` |
| PENDING | EXPIRED | `expires_at` passed: create-time sweep or the `campaign-invitation-expiry` job (row locks, `SKIP LOCKED`, idempotent) | SYS | `campaign.invitation_expired` | `campaign_invitation.expired` |

Declining a LINK invitation is not a transition (the row stays PENDING for other creators); it is audited but writes no outbox row. **Notification (D-039 F2):** an ASSIGNED invitee is notified only when the invitation is usable: at creation if the campaign is ACTIVE, otherwise in the transaction that makes it ACTIVE (C7, C9, C18), exactly once (dedupe `campaign_invitation:<invitationId>`), and never for a revoked, expired, declined or accepted invitation. Invitations are valid 1–30 days from creation, so one created long before launch can expire unannounced. ASSIGNED invitees find pending invitations at `GET /creators/me/invitations` and `/creator/invitations` (D-037 R-1).

## 8. User account **(proposed)** — MS §11, §38 · REQ-11.10, REQ-38.01

| From | To | Trigger | Actor | Side effects |
|---|---|---|---|---|
| (none) | PENDING_VERIFICATION | register | guest | send verification email (outbox → `email-delivery`) |
| PENDING_VERIFICATION | ACTIVE | email verified (or Google verified email) | user/SYS | notify "Welcome" |
| ACTIVE | SUSPENDED | `POST /admin/users/:id/suspend` (reason) | PA, SUP? (decision) | revoke all sessions; audit |
| SUSPENDED | ACTIVE | `POST /admin/users/:id/reactivate` | PA | audit |
| ACTIVE | DELETION_REQUESTED | data-deletion request (MS §45) | user | blocked while obligations/holds exist (P) |
| DELETION_REQUESTED | DEACTIVATED | retention job after checks | SYS | PII anonymised; financial records retained |

What an unverified user may do before ACTIVE: Not specified — decision needed (SM-U1).

```mermaid
stateDiagram-v2
    [*] --> PENDING_VERIFICATION
    PENDING_VERIFICATION --> ACTIVE : email verified
    ACTIVE --> SUSPENDED : admin suspend
    SUSPENDED --> ACTIVE : admin reactivate
    ACTIVE --> DELETION_REQUESTED : user request
    DELETION_REQUESTED --> ACTIVE : request cancelled
    DELETION_REQUESTED --> DEACTIVATED : retention checks pass
    DEACTIVATED --> [*]
```

## 9. Social account connection **(proposed)** — MS §12, §18, §33 · REQ-18.05–18.06

States: `CONNECTED, TOKEN_EXPIRED, PERMISSION_REVOKED, SYNC_ERROR, DISCONNECTED`; ownership tracked separately (`UNVERIFIED, VERIFIED, FAILED`).

| From | To | Trigger | Actor |
|---|---|---|---|
| (none) | CONNECTED | OAuth callback with valid state + PKCE | CR |
| CONNECTED | TOKEN_EXPIRED | refresh fails with expiry | SYS (`social-account-sync`) |
| CONNECTED | PERMISSION_REVOKED | provider reports revoked access / missing scopes | SYS |
| CONNECTED | SYNC_ERROR | repeated provider errors (threshold: decision) | SYS |
| TOKEN_EXPIRED, PERMISSION_REVOKED, SYNC_ERROR | CONNECTED | `POST /social-accounts/:id/reconnect` or successful sync | CR, SYS |
| any | DISCONNECTED | `DELETE /social-accounts/:id` | CR |

Side effects: credentials crypto-shredded on DISCONNECTED; "Social connection warnings" on dashboard (MS §13); active submissions on that account → tracking marked unavailable (never zero, BR-501).

```mermaid
stateDiagram-v2
    [*] --> CONNECTED : OAuth success
    CONNECTED --> TOKEN_EXPIRED
    CONNECTED --> PERMISSION_REVOKED
    CONNECTED --> SYNC_ERROR
    TOKEN_EXPIRED --> CONNECTED : reconnect
    PERMISSION_REVOKED --> CONNECTED : reconnect
    SYNC_ERROR --> CONNECTED : sync ok
    CONNECTED --> DISCONNECTED : creator disconnects
    TOKEN_EXPIRED --> DISCONNECTED
    PERMISSION_REVOKED --> DISCONNECTED
    SYNC_ERROR --> DISCONNECTED
    DISCONNECTED --> [*]
```

## 10. Organization invitation **(proposed)** — MS §34 · REQ-34.02
`PENDING → ACCEPTED` (`/invitations/:token/accept`, invitee; creates `organization_members`) · `PENDING → DECLINED` (`/decline`) · `PENDING → REVOKED` (BO/BA) · `PENDING → EXPIRED` (job; expiry: decision). Campaign invitations (MS §17) use the same machine (+ `max_uses` for LINK type).

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> ACCEPTED : accept (membership created)
    PENDING --> DECLINED : decline
    PENDING --> REVOKED : org admin revokes
    PENDING --> EXPIRED : expiry job
    ACCEPTED --> [*]
    DECLINED --> [*]
    REVOKED --> [*]
    EXPIRED --> [*]
```

## 11. Settlement round (`payout_rounds`) **(proposed)** — MS §27 · REQ-27.02–27.03

| From | To | Trigger | Guard | Side effects |
|---|---|---|---|---|
| (none) | OPEN | campaign ACTIVE / previous round closed | — | `period_start`, `period_end` (TEST-ONLY 7d), `metric_cutoff_at` |
| OPEN | CLOSING | `settlement-round-close` at `metric_cutoff_at` | — | earning records → PENDING_SETTLEMENT; final tracking reads |
| CLOSING | CLOSING | job retry after crash | `close_operation_id` same | No duplicate journals (BR-803) |
| CLOSING | CLOSED | totals computed and all E6 postings committed | Σ record amounts = round totals | `hold_release_at` set; outbox; notify "Settlement completed" |

Re-closing a CLOSED round is a no-op. Pool campaigns: a single final round (BR-645).

```mermaid
stateDiagram-v2
    [*] --> OPEN
    OPEN --> CLOSING : metric cutoff reached
    CLOSING --> CLOSING : retry (idempotent)
    CLOSING --> CLOSED : postings committed
    CLOSED --> [*]
```

## 12. Retainer agreement **(proposed)** — MS §22.3 · REQ-22.06
`PROPOSED → ACTIVE` (creator accepts **and** `REWARD_RESERVATION` posted; BR-636) · `PROPOSED → DECLINED` · `ACTIVE → CYCLE_EVALUATING → ACTIVE` (next cycle) or `→ COMPLETED` (last cycle) via `retainer-evaluation` · `ACTIVE → CANCELLED` (obligations for approved deliverables kept; unearned reservation released, `REWARD_RESERVATION_RELEASE`).

```mermaid
stateDiagram-v2
    [*] --> PROPOSED
    PROPOSED --> ACTIVE : accepted and reserved
    PROPOSED --> DECLINED
    ACTIVE --> CYCLE_EVALUATING : cycle end
    CYCLE_EVALUATING --> ACTIVE : next cycle
    CYCLE_EVALUATING --> COMPLETED : final cycle
    ACTIVE --> CANCELLED
    DECLINED --> [*]
    COMPLETED --> [*]
    CANCELLED --> [*]
```

## 13. Payout hold **(proposed)** — MS §27, §28, §38 · REQ-27.04, REQ-38.04
`ACTIVE → RELEASED` (timer job for `POST_SETTLEMENT_HOLD` only, or `POST /admin/payout-holds/:id/release` by RR/FA with reason) · `ACTIVE → RESOLVED` (`/resolve` — outcome `CLEARED` → funds released, or `FORFEITED` → earning REVERSED). Fraud/dispute/verification holds are **never** released by timer (BR-804).

```mermaid
stateDiagram-v2
    [*] --> ACTIVE
    ACTIVE --> RELEASED : timer (post-settlement only) or admin release
    ACTIVE --> RESOLVED : admin resolve (cleared or forfeited)
    RELEASED --> [*]
    RESOLVED --> [*]
```

## 14. Ledger adjustment request (maker-checker) **(proposed)** — MS §11, §38 · REQ-11.13, REQ-38.06
`PENDING_APPROVAL → APPROVED` (checker ≠ maker, FA/SA) `→ POSTED` (ledger tx `APPROVED_MANUAL_ADJUSTMENT`, balanced) · `PENDING_APPROVAL → REJECTED` · `PENDING_APPROVAL → WITHDRAWN` (maker).

```mermaid
stateDiagram-v2
    [*] --> PENDING_APPROVAL
    PENDING_APPROVAL --> APPROVED : independent approver
    PENDING_APPROVAL --> REJECTED
    PENDING_APPROVAL --> WITHDRAWN : maker withdraws
    APPROVED --> POSTED : balanced journal posted
    POSTED --> [*]
    REJECTED --> [*]
    WITHDRAWN --> [*]
```

## 15. Refund **(proposed)** — MS §25, §37, §38 · REQ-25.05, REQ-38.05
`REQUESTED` (`POST /payments/:id/refund-requests`, BO/BA) `→ APPROVED` (`/admin/refunds/:id/approve`, FA; amount ≤ refundable, BR-1006) `→ PROCESSING` (`refund-processing` job calls provider) `→ SUCCEEDED` (ledger **REFUND**; payment P8/P9) or `→ FAILED`. `REQUESTED → REJECTED` (FA, reason). Ambiguous provider result → stay PROCESSING and reconcile (BR-910 analogue).

```mermaid
stateDiagram-v2
    [*] --> REQUESTED
    REQUESTED --> APPROVED : finance approves
    REQUESTED --> REJECTED : finance rejects
    APPROVED --> PROCESSING : submitted to provider
    PROCESSING --> PROCESSING : ambiguous, reconcile
    PROCESSING --> SUCCEEDED
    PROCESSING --> FAILED
    SUCCEEDED --> [*]
    FAILED --> [*]
    REJECTED --> [*]
```

## 16. Fraud case **(proposed)** — MS §28, §38 · REQ-28.03–28.04
`OPEN` (created by High-risk assessment or report) `→ ASSIGNED` (`/admin/fraud-cases/:id/assign`, RR) `→ RESOLVED` (`/resolve`, RR; outcome `CLEARED | CONFIRMED | INCONCLUSIVE`, recorded decision). CONFIRMED → submission INVALIDATED (S12) and/or earnings REVERSED; CLEARED → related holds resolved CLEARED. `RESOLVED → OPEN` on upheld appeal (P).

```mermaid
stateDiagram-v2
    [*] --> OPEN
    OPEN --> ASSIGNED : assign reviewer
    ASSIGNED --> RESOLVED : recorded decision
    OPEN --> RESOLVED : auto-clear (proposed)
    RESOLVED --> OPEN : appeal upheld (proposed)
    RESOLVED --> [*]
```

## 17. Dispute / appeal **(proposed)** — MS §28, §36 appeals, §44 · REQ-28.05, REQ-36.05
`OPEN` (creator disputes a rejection, hold or withdrawal) `→ UNDER_REVIEW` (RR/SUP picks up) `→ UPHELD | DENIED`; `OPEN/UNDER_REVIEW → WITHDRAWN` (creator). While OPEN/UNDER_REVIEW an `EARNING_HOLD` subject keeps its hold (BR-804). UPHELD on `SUBMISSION_REJECTION` → S14.

```mermaid
stateDiagram-v2
    [*] --> OPEN
    OPEN --> UNDER_REVIEW
    OPEN --> WITHDRAWN
    UNDER_REVIEW --> WITHDRAWN
    UNDER_REVIEW --> UPHELD
    UNDER_REVIEW --> DENIED
    UPHELD --> [*]
    DENIED --> [*]
    WITHDRAWN --> [*]
```

## 18. KYC **(proposed)** — MS §26, §32, §38, §46 · REQ-46.03, REQ-38.03
`NOT_STARTED → PENDING` (`POST /creators/me/kyc`) `→ VERIFIED` (provider or `/admin/kyc/:id/approve`) · `PENDING → REJECTED` (`/admin/kyc/:id/reject`, reason) · `REJECTED → PENDING` (`/creators/me/kyc/resubmit`) · `VERIFIED → EXPIRED` (if provider/policy requires re-verification; decision) `→ PENDING`. Withdrawals requiring KYC are blocked unless VERIFIED (`KYC_REQUIRED`).

```mermaid
stateDiagram-v2
    [*] --> NOT_STARTED
    NOT_STARTED --> PENDING : submit
    PENDING --> VERIFIED : approved
    PENDING --> REJECTED : rejected
    REJECTED --> PENDING : resubmit
    VERIFIED --> EXPIRED : re-verification required (proposed)
    EXPIRED --> PENDING : resubmit
```

## 19. Infrastructure records **(proposed)**

| Entity | States | Transitions |
|---|---|---|
| `outbox_events` | `PENDING, DISPATCHED, FAILED, DEAD` | PENDING→DISPATCHED (relay success); PENDING→FAILED (error, `available_at` backed off); FAILED→DISPATCHED; FAILED→DEAD (max attempts: decision); DEAD→PENDING (authorized manual retry) |
| `idempotency_records` | `IN_PROGRESS, COMPLETED` | IN_PROGRESS→COMPLETED in the business tx; stale IN_PROGRESS past `locked_until` may be retaken |
| `webhook_events` | `RECEIVED, PROCESSED, IGNORED_DUPLICATE, FAILED, REJECTED_SIGNATURE` | RECEIVED→PROCESSED/FAILED; FAILED→PROCESSED via `/admin/webhooks/:id/reprocess` |
| `platform_settings` row | `DRAFT, PENDING_APPROVAL, PUBLISHED, SUPERSEDED, REJECTED` | DRAFT→PENDING_APPROVAL (financial keys)→PUBLISHED (approver ≠ author)→SUPERSEDED (newer published); DRAFT→PUBLISHED for non-financial keys |
| `reconciliation_runs` | `RUNNING, PASSED, FAILED, ERROR` | FAILED with material mismatch → money-moving workflows blocked (BR-1106) |

## 20. Decisions needed (state machines)

| ID | Question |
|---|---|
| SM-C1 | If funding is confirmed before admin approval, does APPROVED skip FUNDING_REQUIRED (C5)? Spec sequence approves first, MS §15 step 8 requires funding before publish. |
| SM-C2 | Trigger for SUBMISSIONS_CLOSED→SETTLING: brand `end` action, last tracking window end, or both. Can a brand end tracking early? |
| SM-C3 | After cancelling an ACTIVE campaign, do existing obligations keep tracking/settling under CANCELLED, or must the campaign pass through SETTLING? |
| SM-C4 | Exit from SUSPENDED (no reinstate endpoint in MS §38): back to prior state, PAUSED, or only CANCELLED? Do settlements/hold releases pause while suspended? |
| SM-C5 | Can a REJECTED campaign be edited and resubmitted (→ DRAFT) or must a new campaign be created? |
| SM-A1/A2 | Re-application after decline/withdraw/expiry; re-join after leaving. |
| SM-S1 | Spec has no state for "clarification requested" / "correction requested". Proposed: remain PENDING_REVIEW with an `awaiting_creator` flag. |
| SM-S2 | Can a creator withdraw an APPROVED submission? (Proposed: no.) |
| SM-S3 | Who reviews manual verification evidence — platform staff, brand reviewers, or both? Deadline for providing evidence. |
| SM-E1 | Interpretation of PENDING_SETTLEMENT vs ON_HOLD (proposed: cutoff-reached vs closed-and-held). |
| SM-E2 | Where reversed earnings return (campaign unallocated vs refund liability). |
| SM-E3 | Is clawback after AVAILABLE permitted at all? |
| SM-W1 | Admin "reject" maps to CANCELLED (proposed) since the spec has no REJECTED withdrawal state. |
| SM-W2 | Ledger treatment of a post-success payout reversal. |
| SM-W3 | Whether a failed payout attempt can be retried within the same withdrawal or always ends it FAILED. |
| SM-P1 | Payment state after a dispute is won/lost. |
| SM-U1 | Capabilities of an unverified (PENDING_VERIFICATION) account. |
