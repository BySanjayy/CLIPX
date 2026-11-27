# CLIPX — Business Rules

> **Status (2026-11-27): PLANNING DOCUMENT. NOTHING IMPLEMENTED.** Rules below are extracted from `docs/MASTER_SPECIFICATION.md` (`MS §N`) and traced to `docs/FEATURE_MATRIX.md` (`REQ-xx.yy`). Covers REQ-03.11.
>
> **Tags:** `SPEC` = stated by the spec · `PROPOSED` = design proposal filling a gap, needs approval · `TEST-ONLY` = commercial default for testing only, never a production value (D-013) · `DECISION` = "Not specified — decision needed" (collected in §15).
>
> Rule IDs are stable. Never renumber; retire a rule by marking it `RETIRED` with a reason.

## 0. Money and arithmetic (applies to every rule below)

| ID | Rule | Tag | Source | REQ |
|---|---|---|---|---|
| BR-001 | All INR amounts are integer **paise** (`BIGINT` / TS `bigint`). JSON carries them as decimal strings (`"5000000"` = ₹50,000). | SPEC | MS §22, §35; D-012 | REQ-22.01 |
| BR-002 | No floating point anywhere in a financial path (DB, API, worker, tests). Intermediate math uses integers (or exact decimals); percentages are integer basis points (bps). | SPEC (bps = PROPOSED representation) | MS §22 | REQ-22.01 |
| BR-003 | Calculations are deterministic, versioned (`calculation_version`), auditable and independently testable; the same inputs always produce the same paise. | SPEC | MS §22 | REQ-22.01 |
| BR-004 | Compute **cumulative entitlement minus prior allocations**, never per-round independent amounts, to avoid rounding drift and duplicates. | SPEC | MS §22.1, §22.3 | REQ-22.02, REQ-22.06 |
| BR-005 | Rounding: CPM uses `floor` (MS §22.1). Rounding for percentage fees, retainer proportional amounts and taxes is **not specified**. PROPOSED: `floor` on the cumulative amount, residual paise stay with the payer side; confirm with accountant. | SPEC + DECISION | MS §22 | REQ-22.03 |
| BR-006 | Frontend never computes payable amounts; it displays backend results (pricing endpoint, quotes, wallet). | SPEC | MS §6, §15, §56 | REQ-15.06 |
| BR-007 | Cached values (Redis, projections read outside the write tx) are never the authority for a financial write. | SPEC | MS §49 | REQ-49.02 |
| BR-008 | Currency is INR only at launch; currency must match on every entry of a transaction and on every provider event (mismatch → reject). | SPEC | MS §23, §25, §29 | REQ-25.05, REQ-29.09 |

## 1. Accounts, roles and authorization

| ID | Rule | Tag | Source | REQ |
|---|---|---|---|---|
| BR-101 | One user account per person; a creator becoming a brand customer reuses the same account (new membership, not new account). | SPEC | MS §11 | REQ-11.02 |
| BR-102 | A user may hold multiple roles and organization memberships; the active workspace is chosen by workspace switching and validated server-side on every request. | SPEC | MS §11 | REQ-11.02, REQ-11.03 |
| BR-103 | Authorization is enforced on the backend; UI hiding is never sufficient. Every object lookup checks ownership or organization membership. | SPEC | MS §11 | REQ-11.12, REQ-11.14 |
| BR-104 | A creator cannot approve their own submission. | SPEC | MS §11 | REQ-11.12 |
| BR-105 | A brand cannot review submissions of another brand. | SPEC | MS §11 | REQ-11.12 |
| BR-106 | An analyst cannot modify campaign budgets; a moderator cannot transfer money; a support agent cannot reveal encrypted identity documents; a finance operator cannot silently modify the ledger. | SPEC | MS §11 | REQ-11.12 |
| BR-107 | High-risk financial adjustments require maker-checker (requester ≠ approver). | SPEC | MS §11, §38 | REQ-11.13, REQ-38.10 |
| BR-108 | Privileged administrators must use stronger authentication (2FA). | SPEC | MS §11 | REQ-11.09 |
| BR-109 | Auth errors are generic (no account enumeration); login, reset and OTP endpoints are rate-limited (limits: DECISION). | SPEC + DECISION | MS §31 | REQ-31.09 |
| BR-110 | Refresh tokens rotate on every use; reuse of a rotated token revokes the whole session family. | SPEC | MS §31 | REQ-31.09 |
| BR-111 | Phone OTP is available only when an approved provider is configured (feature flag). | SPEC | MS §11 | REQ-11.06 |
| BR-112 | Suspended accounts cannot authenticate or act (`ACCOUNT_SUSPENDED`); their financial records are preserved. | SPEC (preserve = PROPOSED from MS §16/§29) | MS §11, §39 | REQ-11.10 |
| BR-113 | Browsing campaigns needs no identity/bank data; KYC and payout data are collected only when required for eligibility, earnings or withdrawal. | SPEC | MS §12 | REQ-12.06 |
| BR-114 | Adult eligibility follows approved platform policy (age threshold and verification method: DECISION). | SPEC + DECISION | MS §12 | REQ-12.07 |
| BR-115 | Every admin action records a reason and passes a permission check. | SPEC | MS §38 | REQ-38.10 |

## 2. Campaign creation, publication and budget

| ID | Rule | Tag | Source | REQ |
|---|---|---|---|---|
| BR-201 | The builder autosaves drafts to the backend; drafts are resumable and never publicly visible. | SPEC | MS §15, §16 | REQ-15.01, REQ-16.03 |
| BR-202 | Exactly one reward model per campaign: `CPM`, `FIXED_PER_POST`, `RETAINER`, `REWARD_POOL`. Fields of other models are rejected, never silently stored together. | SPEC | MS §15 | REQ-15.04 |
| BR-203 | Visibility is one of `PUBLIC`, `APPLICATION_ONLY`, `PRIVATE`. | SPEC | MS §15 | REQ-15.08 |
| BR-204 | A draft's proposed budget is **not** confirmed funding. | SPEC | MS §35 | REQ-35.07 |
| BR-205 | Minimum campaign reward budget = setting `campaign.min_reward_budget_minor`; **TEST-ONLY default ₹5,000 (500000 paise)**. | TEST-ONLY | MS §23 | REQ-23.02 |
| BR-206 | Step 5 shows a live estimate from the backend pricing endpoint: reward budget, rate, per-submission cap, per-creator cap, min eligible views, platform fee, taxes, pass-through processing charges, total payable. | SPEC | MS §15 | REQ-15.06 |
| BR-207 | Publishing requires: content-rights confirmation, campaign-policy acceptance, commercial-terms acceptance, confirmed funding, and required approval. An unfunded campaign is never published or activated. | SPEC | MS §15, §16 | REQ-15.09, REQ-16.03 |
| BR-208 | Publishing creates an **immutable campaign rule version**. Later edits create a new version; existing members/submissions stay on their accepted version unless a lawful, explicitly agreed adjustment is made. | SPEC | MS §15 | REQ-15.10 |
| BR-209 | Accepted commercial terms are never changed retroactively; setting changes apply prospectively only. | SPEC | MS §23, §43 | REQ-23.03, REQ-43.03 |
| BR-210 | Delete is allowed only for eligible drafts; funded campaign records are preserved forever. | SPEC | MS §35 | REQ-35.01, REQ-35.07 |
| BR-211 | Scheduled campaigns activate through an idempotent background job. | SPEC | MS §16 | REQ-16.04 |
| BR-212 | Paused campaigns reject new submissions unless their rules explicitly permit; previously approved content keeps earning under its accepted rules. | SPEC | MS §16 | REQ-16.05 |
| BR-213 | Exhausted budget prevents new reward commitments. Whether exhaustion auto-closes submissions: DECISION. | SPEC + DECISION | MS §16 | REQ-16.06 |
| BR-214 | Closing submissions does not cancel existing obligations. Completion requires every known obligation settled, released or resolved. | SPEC | MS §16 | REQ-16.06 |
| BR-215 | Cancellation must account for existing creator obligations; refundable amount excludes reserved and committed creator rewards. | SPEC | MS §16 | REQ-16.07 |
| BR-216 | Suspended campaigns keep all financial records. | SPEC | MS §16 | REQ-16.07 |
| BR-217 | Every lifecycle transition is audited and protected by optimistic concurrency or row locking. | SPEC | MS §16 | REQ-16.08 |
| BR-218 | Private campaigns and their assets never appear in public search or public APIs. | SPEC | MS §17 | REQ-17.05 |
| BR-219 | Effective CPM shown to brands states whether it includes platform fees and processing charges; zero denominator → null/unavailable. | SPEC | MS §42 | REQ-42.01 |

## 3. Joining and applications

| ID | Rule | Tag | Source | REQ |
|---|---|---|---|---|
| BR-301 | Open (public) campaigns: eligible creators join instantly after validating campaign status, creator status, platform connection, no duplicate membership, geographic eligibility, content eligibility, creator capacity and campaign availability. | SPEC | MS §17 | REQ-17.01 |
| BR-302 | A creator has at most one membership per campaign (DB unique). Duplicate join → `ALREADY_JOINED`. | SPEC | MS §17, §29, §39 | REQ-17.01, REQ-29.09 |
| BR-303 | Application-only campaigns require an application (`APPLICATION_REQUIRED` otherwise) containing intro message, portfolio, relevant account, experience, campaign-specific answers. | SPEC | MS §17, §39 | REQ-17.02 |
| BR-304 | Application states: `PENDING, ACCEPTED, DECLINED, WITHDRAWN, EXPIRED`. Accepting creates the membership. At most one `PENDING` application per creator per campaign (PROPOSED). | SPEC + PROPOSED | MS §17 | REQ-17.03 |
| BR-305 | Application expiry period: DECISION. | DECISION | MS §17 | REQ-17.03 |
| BR-306 | Private campaigns: access only via secure expiring links or individually assigned invitations; eligibility enforced on backend. Link lifetime / max uses: DECISION. | SPEC + DECISION | MS §17 | REQ-17.05 |
| BR-307 | Membership records the rule version the creator accepted at join time (PROPOSED, from BR-208). | PROPOSED | MS §15 | REQ-15.10 |
| BR-308 | Minimum followers / account eligibility are campaign-configurable checks applied at join and at submission. | SPEC | MS §15 | REQ-15.05 |

## 4. Submissions

| ID | Rule | Tag | Source | REQ |
|---|---|---|---|---|
| BR-401 | Creator identity comes from authentication, never from the request body. | SPEC | MS §36 | REQ-36.06 |
| BR-402 | Only joined members of the campaign may submit; campaign must accept submissions (`CAMPAIGN_NOT_ACTIVE` otherwise). | SPEC | MS §19 | REQ-19.01 |
| BR-403 | Only allowlisted platform domains are accepted; the server never fetches arbitrary creator-supplied URLs (resolution goes through platform adapters). | SPEC | MS §19 | REQ-19.02 |
| BR-404 | URL is normalized and resolved to a canonical platform content ID; ownership is verified against the creator's connected account (`SOCIAL_OWNERSHIP_MISMATCH`). | SPEC | MS §19 | REQ-19.01 |
| BR-405 | **Submission window**: content must be submitted within `submissionWindowMinutes` after publication. **TEST-ONLY default 30 minutes**, configurable per campaign. Late → `SUBMISSION_WINDOW_EXPIRED`. | SPEC + TEST-ONLY | MS §19, §23 | REQ-19.03 |
| BR-406 | Timeliness uses the **server-recorded submission time**, not later processing time. | SPEC | MS §19 | REQ-19.03 |
| BR-407 | No official publication timestamp → submission goes to `VERIFICATION_REQUIRED`. | SPEC | MS §19 | REQ-19.04 |
| BR-408 | Duplicates detected: identical URL, alternate URL formats, repeated external IDs, cross-account duplicates, potential duplicate media. Enforced by DB uniqueness, not only UI. | SPEC | MS §19 | REQ-19.05, REQ-19.06 |
| BR-409 | By default the same content cannot earn in more than one campaign unless an explicit stacking policy allows it. | SPEC | MS §19 | REQ-19.06 |
| BR-410 | Each submission stores an initial metric snapshot, queues automated checks and fraud analysis, then moves to human review and notifies reviewers. | SPEC | MS §19 | REQ-19.01 |
| BR-411 | Max submissions per creator and submission frequency are campaign rules enforced at submit time. | SPEC | MS §15 | REQ-15.05 |
| BR-412 | Rejection requires a meaningful reason (reason code + text). | SPEC | MS §20, §36 | REQ-20.02 |
| BR-413 | Reviews use `expectedVersion`; a stale version → 409 conflict. | SPEC | MS §36 | REQ-36.03 |
| BR-414 | Automated checks assist reviewers and are never presented as infallible. | SPEC | MS §20 | REQ-20.03 |
| BR-415 | Content approval, earnings settlement and withdrawal are separate processes; approval may stand while earnings are under investigation. | SPEC | MS §20 | REQ-20.07 |
| BR-416 | Manual verification evidence is clearly labeled and must be reviewed before the submission becomes eligible. | SPEC | MS §18 | REQ-18.08 |
| BR-417 | Review deadline for brands (`review_deadline_at`) exists in scheduling; consequence when missed (auto-approve / escalate / nothing): DECISION. | SPEC + DECISION | MS §15 | REQ-15.07 |

## 5. View tracking

| ID | Rule | Tag | Source | REQ |
|---|---|---|---|---|
| BR-501 | Metrics are never fabricated; unavailable data is stored as unavailable (NULL), distinct from a legitimate zero. | SPEC | MS §18, §21 | REQ-18.07, REQ-21.05 |
| BR-502 | A repeated snapshot cannot create duplicate earnings. | SPEC | MS §21 | REQ-21.05 |
| BR-503 | A lower view count never produces a negative automatic payout (newly eligible reward is `max(0, …)`). | SPEC | MS §21, §22.1 | REQ-21.05 |
| BR-504 | Temporary provider failure ≠ deleted content. Delayed data enters reconciliation. API failures are visible to operations. | SPEC | MS §21 | REQ-21.05 |
| BR-505 | Deleted or edited content is evaluated against the accepted campaign rules (exact consequence per rule version: DECISION). | SPEC + DECISION | MS §21 | REQ-21.05 |
| BR-506 | Views are classified: raw observed, eligible, previously rewarded, newly rewardable, unverified, reversed/invalidated. Platform view definitions are not assumed equivalent (`metric_definition_version`). | SPEC | MS §21 | REQ-21.04 |
| BR-507 | **CPM tracking period: TEST-ONLY default 30 days** (`trackingPeriodDays`). Start anchor (publication vs approval vs submission): DECISION. | TEST-ONLY + DECISION | MS §23, §35 | REQ-23.02 |
| BR-508 | Polling frequency follows real provider quotas, uses batching where supported; denser near settlement deadlines, final read at end of eligibility. Exact intervals: DECISION. | SPEC + DECISION | MS §21 | REQ-21.03 |

## 6. Reward models (integer math)

### 6.1 CPM — MS §22.1

| ID | Rule | Tag | REQ |
|---|---|---|---|
| BR-601 | CPM = gross creator reward per 1,000 **eligible** views, before creator fees and deductions. Rate stored as `ratePerThousandViewsMinor` (paise). | SPEC | REQ-22.02 |
| BR-602 | `eligible_cumulative_reward = floor(eligible_cumulative_views × rate_minor / 1000)` (integer division of the product; product computed in BIGINT/`bigint`, overflow-checked). | SPEC | REQ-22.02 |
| BR-603 | `capped_cumulative_reward = min(eligible_cumulative_reward, per_content_cap_minor)` — cap is **cumulative**, not per round. | SPEC | REQ-22.02, REQ-22.03 |
| BR-604 | `newly_eligible = max(0, capped_cumulative_reward − previous_net_gross_allocations)`. | SPEC | REQ-22.02 |
| BR-605 | `new_allocation = min(newly_eligible, remaining_per_creator_allowance, available_campaign_reward_budget)`; executed inside one DB transaction holding the campaign-budget lock. | SPEC | REQ-22.02 |
| BR-606 | Pre-campaign views are not rewarded unless explicitly allowed; the initial eligible-view baseline must be defined. PROPOSED baseline: views at the first verified snapshot are counted only if publication ≥ campaign start; DECISION. | SPEC + DECISION | REQ-22.03 |
| BR-607 | `minimumEligibleViews`: below threshold no reward. Whether views below the threshold count once it is crossed: DECISION. | SPEC + DECISION | REQ-15.06 |
| BR-608 | Excluded view counts and reasons are recorded (`reward_calculations.exclusion_reasons`). | SPEC | REQ-22.03 |
| BR-609 | View corrections never alter settled transactions; they produce new compensating allocations. | SPEC | REQ-22.03 |
| BR-610 | When funds are limited, allocation order is deterministic. PROPOSED order: earliest `approved_at`, then `submission.id`; DECISION. | SPEC + DECISION | REQ-22.03 |
| BR-611 | No overspend under concurrent workers (row lock on campaign budget + DB CHECK ≥ 0). | SPEC | REQ-22.03 |
| BR-612 | Worked example (must pass as a test): rate ₹100/1,000 (10000 paise), 125,000 eligible views → `floor(125000×10000/1000)` = 1,250,000 paise (₹12,500); cap ₹10,000 → 1,000,000; creator fee 5% (TEST-ONLY) → 50,000; creator earnings before tax deductions 950,000 paise (₹9,500). | SPEC | REQ-22.04 |
| BR-613 | Creator fee on CPM computed cumulatively: `fee_cum = round_rule(gross_cum × fee_bps / 10000)`, `fee_new = fee_cum − fees_already_charged` (PROPOSED to keep BR-004). | PROPOSED | REQ-22.03 |

### 6.2 Fixed payment per approved post — MS §22.2

| ID | Rule | Tag | REQ |
|---|---|---|---|
| BR-621 | `gross = agreed_payment_per_approved_post` per approved post. Example: ₹500 × 10 = ₹5,000. | SPEC | REQ-22.05 |
| BR-622 | Budget is reserved before a guaranteed payable deliverable is promised. Reservation point (on join / on submit / on approval): DECISION (PROPOSED: on submission entering review, released on rejection). | SPEC + DECISION | REQ-22.05 |
| BR-623 | Approval cannot silently fail after a creator fulfilled an unconditional, funded commitment. | SPEC | REQ-22.05 |
| BR-624 | Whether fixed-post rewards also require minimum views or a tracking period before settlement: DECISION. | DECISION | REQ-22.05 |

### 6.3 Retainer — MS §22.3

| ID | Rule | Tag | REQ |
|---|---|---|---|
| BR-631 | Supports fixed amount per cycle, required deliverables, optional milestones, partial-completion policy, or all-or-nothing when explicitly agreed. | SPEC | REQ-22.06 |
| BR-632 | Proportional: `gross = floor(retainer_minor × approved_deliverables / required_deliverables)` (floor PROPOSED). Example ₹10,000 × 15/20 = ₹7,500. | SPEC + PROPOSED rounding | REQ-22.06 |
| BR-633 | Cycle reward is capped at the agreed retainer amount (approved > required pays the cap). | SPEC | REQ-22.06 |
| BR-634 | All-or-nothing: gross = retainer only if approved ≥ required, else 0. | SPEC | REQ-22.06 |
| BR-635 | Cumulative calculation per cycle; previous allocations subtracted. | SPEC | REQ-22.06 |
| BR-636 | The retainer obligation is reserved before the agreement activates. | SPEC | REQ-22.06 |
| BR-637 | Cycle length, milestone weighting: DECISION. | DECISION | REQ-22.06 |

### 6.4 Reward pool — MS §22.4

| ID | Rule | Tag | REQ |
|---|---|---|---|
| BR-641 | `share_i = eligible_views_i / total_eligible_views`; `gross_i = pool × share_i`. | SPEC | REQ-22.07 |
| BR-642 | Integer allocation: `base_i = floor(pool_minor × views_i / total_views)`; residual `R = pool_minor − Σ base_i` is distributed 1 paisa each to the largest remainders (`pool_minor × views_i mod total_views`). Σ allocations = distributable pool exactly. | SPEC (largest remainder) | REQ-22.07 |
| BR-643 | Tie-break for equal remainders and tied results: deterministic, PROPOSED `earliest submitted_at, then submission id`; DECISION. | SPEC + DECISION | REQ-22.07 |
| BR-644 | Example: pool ₹50,000; A 50% → ₹25,000, B 30% → ₹15,000, C 20% → ₹10,000. | SPEC | REQ-22.07 |
| BR-645 | No fixed pool payout is promised before the final eligible denominator is known (pool settles once at final cutoff). | SPEC | REQ-22.07 |
| BR-646 | Must be defined per campaign (all DECISION): minimum eligibility, final metric cutoff, zero-eligible-views handling, per-creator caps if permitted, unallocated pool handling (e.g. refund vs rollover), fraud-hold resolution before distribution. | DECISION | REQ-22.07 |

## 7. Commercial defaults, fees and budget invariants

### 7.1 Launch defaults — **TEST-ONLY** (MS §23; D-013; REQ-23.02)

All values are seeded as versioned `platform_settings` rows with `is_test_only=true`. Production values require business + legal approval (Phase 4). They are never hardcoded.

| ID | Setting key | TEST-ONLY default | Paise / unit |
|---|---|---|---|
| BR-701 | `currency` | INR | — |
| BR-702 | `campaign.min_reward_budget_minor` | ₹5,000 | 500000 |
| BR-703 | `withdrawal.min_amount_minor` | ₹100 | 10000 |
| BR-704 | `fee.brand_platform_bps` | 10% | 1000 bps |
| BR-705 | `fee.creator_service_bps` | 5% | 500 bps |
| BR-706 | `fee.verified_agency_bps` | 8% | 800 bps |
| BR-707 | `submission.window_minutes` | 30 minutes | 30 |
| BR-708 | `cpm.tracking_period_days` | 30 days | 30 |
| BR-709 | `settlement.earning_period_days` | 7 days | 7 |
| BR-710 | `settlement.post_hold_days` | 3 days | 3 |

### 7.2 Fees and buckets

| ID | Rule | Tag | Source | REQ |
|---|---|---|---|---|
| BR-721 | Keep separate: creator reward budget, brand platform fee, creator service fee, payment-processing costs, applicable taxes, refundable funds, platform revenue. | SPEC | MS §23 | REQ-23.01 |
| BR-722 | Brand platform fee is charged **on top of** the reward budget with an explicit breakdown. Example (TEST-ONLY 10%): budget ₹50,000 + fee ₹5,000 = subtotal ₹55,000; taxes calculated separately; payment charges per approved policy. | SPEC | MS §23 | REQ-23.04 |
| BR-723 | Creator service fee is deducted from creator gross reward. Example: gross ₹50,000, fee 5% → ₹2,500, creator earnings before deductions ₹47,500. | SPEC | MS §23 | REQ-23.01 |
| BR-724 | Fee revenue (e.g. ₹5,000 + ₹2,500 = ₹7,500) is revenue before costs and tax, not profit; GMV ≠ revenue ≠ profit. | SPEC | MS §23, §42 | REQ-42.03 |
| BR-725 | Earned vs unearned (deferred) fee recognition and refund rules are supported. Recognition trigger for brand fee (on funding, pro-rata to consumption, on completion) and whether unused-budget refunds return the fee: DECISION (accountant). | SPEC + DECISION | MS §23, §24 | REQ-23.05 |
| BR-726 | Agency fee (TEST-ONLY 8%): payer, base and interaction with brand fee are not specified: DECISION. Gated until P3 (D-003). | TEST-ONLY + DECISION | MS §23, §44 | REQ-44.02 |
| BR-727 | Who bears payment-processing charges ("where passed through"): DECISION. | DECISION | MS §15, §23 | REQ-15.06 |
| BR-728 | Fee waivers are an admin-configurable setting (MS §43); waiver rules: DECISION. | SPEC + DECISION | MS §43 | REQ-43.02 |

### 7.3 Budget invariants (MS §23)

| ID | Rule | Tag | REQ |
|---|---|---|---|
| BR-741 | `confirmed_net_reward_funding = unallocated + reserved_commitments + allocated_obligations`; the three buckets are mutually exclusive. | SPEC | REQ-23.06 |
| BR-742 | Paid rewards are not counted again as a current liability. | SPEC | REQ-23.06 |
| BR-743 | Never: negative spendable budget; negative creator available balance from ordinary withdrawals; duplicate allocation; duplicate settlement; spending unconfirmed funds; unauthorized adjustments; refunding funds owed to creators. | SPEC | REQ-23.07 |
| BR-744 | Every budget change reconciles with the ledger (budget projection == ledger balances of campaign accounts). | SPEC | REQ-23.08 |
| BR-745 | Top-ups follow the funding flow and add to unallocated funds after confirmation (MS §24, §35). | SPEC | REQ-35.05 |

## 8. Settlement and holds

| ID | Rule | Tag | Source | REQ |
|---|---|---|---|---|
| BR-801 | Default CPM schedule: tracking → **7-day settlement period (TEST-ONLY)** → **3-day post-settlement hold (TEST-ONLY)** → available. Illustrative and configurable per campaign (`settlement interval`, `hold duration`). | SPEC + TEST-ONLY | MS §15, §27 | REQ-27.01 |
| BR-802 | Each settlement round records: campaign, start, end, metric cutoff, rule version, eligible submission records, gross, creator fees, deductions, net, hold release timestamp, status. | SPEC | MS §27 | REQ-27.02 |
| BR-803 | Settlement is idempotent, transactional, recoverable, auditable, retry-safe; closing a round twice changes nothing and posts no duplicate journal. | SPEC | MS §27 | REQ-27.03 |
| BR-804 | Held earnings are **not** released just because the timer expired if a fraud investigation, dispute or required verification is open. | SPEC | MS §27 | REQ-27.04 |
| BR-805 | Every hold has an explicit reason code and a review process. | SPEC | MS §27 | REQ-27.04 |
| BR-806 | Withdrawal is blocked while an active financial hold covers the funds (`PAYOUT_ON_HOLD`). | SPEC | MS §26, §39 | REQ-26.05 |
| BR-807 | Settlement cadence for fixed-post, retainer and pool models: DECISION (pool = once at final cutoff per BR-645). | DECISION | MS §27 | REQ-27.01 |

## 9. Wallet and withdrawals

| ID | Rule | Tag | Source | REQ |
|---|---|---|---|---|
| BR-901 | Wallet shows distinct balances (estimated, pending review, pending settlement, held, available, withdrawal processing, withdrawn, reversed/adjusted); never one misleading spendable number. | SPEC | MS §13, §26 | REQ-13.01, REQ-26.01 |
| BR-902 | Wallet balances are accounting records of earnings/obligations, not stored value; derived from the ledger. | SPEC | MS §24, §25 | REQ-24.06, REQ-25.06 |
| BR-903 | Minimum withdrawal = `withdrawal.min_amount_minor` (**TEST-ONLY ₹100**). Maximum per request / per day: DECISION. | TEST-ONLY + DECISION | MS §23 | REQ-23.02 |
| BR-904 | Withdrawal amount ≤ available earnings at reservation time (`INSUFFICIENT_AVAILABLE_BALANCE`); funds are reserved in the same transaction before a success response. | SPEC | MS §26, §37 | REQ-26.03, REQ-37.03 |
| BR-905 | Requires: verified identity/KYC when required (`KYC_REQUIRED`), verified payout destination (`PAYOUT_ACCOUNT_UNVERIFIED`), strong authentication when required. KYC trigger threshold: DECISION. | SPEC + DECISION | MS §26 | REQ-26.03 |
| BR-906 | Methods: provider-approved Indian bank account (beneficiary, account number, IFSC) or UPI ID; PAN when required. Sensitive values masked on display. | SPEC | MS §26 | REQ-26.02 |
| BR-907 | Withdrawal fees/deductions are calculated by the backend and confirmed by the creator. Fee amounts: DECISION (none specified). | SPEC + DECISION | MS §26 | REQ-26.03 |
| BR-908 | Payout destination changes require additional verification and a configurable cooling period (duration: DECISION). | SPEC + DECISION | MS §26 | REQ-26.06 |
| BR-909 | `Idempotency-Key` is mandatory on withdrawal creation; duplicates return the original result. | SPEC | MS §37 | REQ-37.03 |
| BR-910 | Provider timeout/ambiguous response → never auto-issue another payout; query provider by the existing unique reference and reconcile first. | SPEC | MS §26, §40 | REQ-26.04, REQ-40.04 |
| BR-911 | Only verified success completes the ledger entry; definitive failure releases the reservation. | SPEC | MS §26 | REQ-26.03 |
| BR-912 | Prevent: duplicate withdrawals, concurrent overspending, withdrawal to unverified destinations, unauthorized destination changes, repeated attempts after ambiguous response. | SPEC | MS §26 | REQ-26.05 |
| BR-913 | Review: admin or automated policy reviews each request (auto-approval criteria: DECISION). | SPEC + DECISION | MS §26 | REQ-26.03 |
| BR-914 | E2E check: available ₹9,500 − withdrawal ₹5,000 = ₹4,500 remaining; campaign capacity ₹50,000 − ₹10,000 = ₹40,000 remaining (assumes zero withdrawal fee and simulated tax). | SPEC | MS §48 | REQ-48.01 |

## 10. Payments (brand funding)

| ID | Rule | Tag | Source | REQ |
|---|---|---|---|---|
| BR-1001 | Funding flow: backend stores an **expiring quote** → brand accepts → provider order → checkout → backend verifies provider evidence + signed webhook → event stored and deduplicated → ledger post → campaign eligible to publish → receipt/invoice. Quote validity period: DECISION. | SPEC + DECISION | MS §25 | REQ-25.02 |
| BR-1002 | Frontend "payment success" is never proof of funds. | SPEC | MS §25 | REQ-25.03 |
| BR-1003 | Handle duplicate and out-of-order webhooks, incorrect amounts (`PAYMENT_AMOUNT_MISMATCH`), currency mismatch, invalid signatures (`INVALID_WEBHOOK_SIGNATURE`), abandonment, delayed confirmation, retries, refunds, partial refunds, chargebacks. | SPEC | MS §25 | REQ-25.05 |
| BR-1004 | Provider event IDs are unique (DB); replaying events leaves balances unchanged. | SPEC | MS §29, §48 | REQ-29.09, REQ-48.01 |
| BR-1005 | No unlicensed custody/deposit-taking; production money movement is blocked (feature flag) until fund flow, tax treatment and provider permissions are confirmed. | SPEC | MS §25, §53 | REQ-25.06, REQ-53.02 |
| BR-1006 | Refunds never include funds owed to creators (reserved or allocated). | SPEC | MS §16, §23 | REQ-16.07, REQ-23.07 |
| BR-1007 | Chargeback handling (which bucket absorbs a lost dispute when rewards are already allocated): DECISION. | DECISION | MS §24, §25 | REQ-25.05 |

## 11. Ledger

| ID | Rule | Tag | Source | REQ |
|---|---|---|---|---|
| BR-1101 | Immutable double-entry ledger; money is never moved by editing a balance column. | SPEC | MS §24 | REQ-24.01 |
| BR-1102 | Each journal: Σdebits = Σcredits, validated before posting; entry amounts strictly positive. | SPEC | MS §24, §29 | REQ-24.04 |
| BR-1103 | Posted entries are never edited or deleted; corrections are compensating transactions linked to the original. | SPEC | MS §24 | REQ-24.04 |
| BR-1104 | Each transaction carries: id, entries, currency, amount, reference type/id, idempotency key, created + effective timestamps, actor/service, calculation version, audit metadata. | SPEC | MS §24 | REQ-24.03 |
| BR-1105 | Balance projections are derived only; the ledger is authoritative. | SPEC | MS §24 | REQ-24.06 |
| BR-1106 | A material inconsistency (failed reconciliation / ledger invariant) blocks affected money-moving workflows until investigated. | SPEC | MS §50 | REQ-50.05 |
| BR-1107 | Chart of accounts and treatment must be adapted with a qualified accountant before production. | SPEC | MS §24 | REQ-24.02 |

## 12. Fraud and risk

| ID | Rule | Tag | Source | REQ |
|---|---|---|---|---|
| BR-1201 | Risk is explainable from signals (abnormal growth, spikes, engagement anomalies, account history, repeated content, ownership mismatch, geo mismatch, removed views, suspicious campaign behavior, shared payout destinations, repeated invalid submissions, historical confirmed fraud). No single signal proves fraud. | SPEC | MS §28 | REQ-28.01 |
| BR-1202 | Initial levels (configurable initial rules, setting `fraud.thresholds`): **0–29 Low, 30–59 Medium, 60–100 High**. | SPEC (configurable) | MS §28 | REQ-28.02 |
| BR-1203 | Store separate confidence and evidence-availability; never label the score a fraud probability until validated. | SPEC | MS §28 | REQ-28.02 |
| BR-1204 | Low → normal review. Medium → warning + additional verification if required. High → financial hold + manual investigation + recorded decision. | SPEC | MS §28 | REQ-28.03 |
| BR-1205 | Creators can dispute a rejection or hold; reasons are meaningful without exposing detection rules. | SPEC | MS §28 | REQ-28.05 |
| BR-1206 | No invasive tracking; no unrelated personal data collection. | SPEC | MS §28 | REQ-28.06 |
| BR-1207 | Dispute/appeal filing window and limit on repeated appeals: DECISION. | DECISION | MS §28, §36 | REQ-36.05 |

## 13. India-specific

| ID | Rule | Tag | Source | REQ |
|---|---|---|---|---|
| BR-1301 | Currency INR; Indian number formatting (lakh/crore grouping); India-standard phone numbers; default display timezone Asia/Kolkata (storage UTC). | SPEC | MS §29, §46 | REQ-46.01, REQ-29.10 |
| BR-1302 | Payouts via UPI and Indian bank transfer through a licensed, contractually approved provider. | SPEC | MS §25, §26, §46 | REQ-46.01 |
| BR-1303 | GST and TDS are **never hardcoded**; a configurable tax engine is used. Non-production uses an explicitly labeled **simulated tax profile** (TEST-ONLY). | SPEC + TEST-ONLY | MS §46, §48; D-013 | REQ-46.02 |
| BR-1304 | PAN verification and KYC when required. | SPEC | MS §46 | REQ-46.03 |
| BR-1305 | Invoice-grade records; refunds may need credit notes (to be confirmed). | SPEC | MS §46 | REQ-46.02 |
| BR-1306 | Open legal questions documented before real money: who supplies the creator service, who invoices whom, marketplace tax obligations, withholding requirement, fee tax treatment, credit notes, registration/reporting. | SPEC | MS §46 | REQ-46.05 |
| BR-1307 | Indian advertising disclosure requirements and creator content rights are part of campaign requirements. | SPEC | MS §15, §46 | REQ-46.04 |
| BR-1308 | TikTok is not enabled for the India launch without verified regional availability. | SPEC | MS §18 | REQ-18.04 |
| BR-1309 | Software features do not imply legal compliance; real-money launch requires business registration, banking, provider onboarding, legal and accounting review. | SPEC | MS §46 | REQ-46.05, REQ-53.02 |

## 14. Configuration, notifications, idempotency

| ID | Rule | Tag | Source | REQ |
|---|---|---|---|---|
| BR-1401 | Financial configuration is versioned; changes apply prospectively unless an explicitly approved adjustment is required; fee changes show a financial-impact preview before publishing. | SPEC | MS §43 | REQ-43.03 |
| BR-1402 | Admin-configurable: campaign minimum budgets, withdrawal minimums, brand/creator/agency commission, fee waivers, supported platforms, reward models, submission window defaults, settlement schedules, hold durations, fraud thresholds, categories, maintenance mode, feature flags. | SPEC | MS §43 | REQ-43.02 |
| BR-1403 | Sensitive mutations: same idempotency key + same payload → previous result; same key + different payload → `IDEMPOTENCY_CONFLICT`. | SPEC | MS §39 | REQ-39.02 |
| BR-1404 | No DB transaction is held open across slow external calls; external side effects go through the transactional outbox with idempotent consumers. | SPEC | MS §39 | REQ-39.03 |
| BR-1405 | Notifications are deduplicated; private financial information is not sent to inappropriate channels; DB is source of truth for notifications. | SPEC | MS §41 | REQ-41.04 |
| BR-1406 | Referral rewards require defined eligibility, anti-abuse controls, payout rules and budget backing before activation (FEATURE_GATED). | SPEC | MS §44 | REQ-44.06 |
| BR-1407 | Hypothetical earnings estimates are labeled as such and never shown as allocated or guaranteed. | SPEC | MS §33 | REQ-33.03 |

## 15. Decisions needed (business)

| # | Topic | Rule(s) |
|---|---|---|
| 1 | Rounding for percentage fees, retainer proportional, taxes; who keeps residual paise | BR-005, BR-613, BR-632 |
| 2 | Rate-limit thresholds for login/reset/OTP | BR-109 |
| 3 | Adult eligibility age + verification method | BR-114 |
| 4 | Budget exhaustion → auto-close submissions? | BR-213 |
| 5 | Application expiry; private invitation link lifetime / max uses | BR-305, BR-306 |
| 6 | Missed brand review deadline consequence | BR-417 |
| 7 | Deleted/edited content consequence | BR-505 |
| 8 | CPM tracking-period start anchor; polling intervals | BR-507, BR-508 |
| 9 | Initial eligible-view baseline; min-eligible-views threshold semantics | BR-606, BR-607 |
| 10 | Deterministic allocation order under limited funds; pool tie-breaks | BR-610, BR-643 |
| 11 | Fixed-post reservation point; min views/tracking for fixed-post | BR-622, BR-624 |
| 12 | Retainer cycle length, milestone weighting | BR-637 |
| 13 | Pool: min eligibility, cutoff, zero views, caps, unallocated handling, fraud-hold resolution | BR-646 |
| 14 | Brand-fee recognition timing; fee refund on unused budget | BR-725 |
| 15 | Agency fee payer/base; processing-charge bearer; fee waiver rules | BR-726, BR-727, BR-728 |
| 16 | Settlement cadence for non-CPM models | BR-807 |
| 17 | Withdrawal max limits, withdrawal fees, KYC threshold, cooling period, auto-approval policy | BR-903, BR-905, BR-907, BR-908, BR-913 |
| 18 | Funding quote validity period; chargeback absorption | BR-1001, BR-1007 |
| 19 | Dispute filing window / repeat-appeal limits | BR-1207 |
| 20 | Production values for every TEST-ONLY default (business + legal) | BR-701–BR-710 |
