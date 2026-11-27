# CLIPX — Financial Ledger and Reward Accounting

**Status:** Phase 1 planning document. **Implemented in:** EP Phase 3 (ledger, reward engines, budget, settlement, reconciliation — D-003). Payment-provider events (funding, payout, refund, chargeback) are wired in EP Phase 4.
**Sources:** MS §22, §23, §24, §27, §29, §39, §40, §47, §49, §50; D-012, D-013.
**Requirements:** REQ-22.01–22.07, REQ-23.01–23.08, REQ-24.01–24.06, REQ-27.01–27.04, REQ-29.06, REQ-29.08–29.10, REQ-39.01–39.03, REQ-40.04, REQ-47.03, REQ-47.05, REQ-49.02, REQ-50.05.

> MS §24: "Adapt the chart of accounts and accounting treatment with a qualified accountant."
> Everything marked **PROPOSED** below is an engineering proposal pending accountant review. Items marked **Not specified — decision needed** are listed in §12.

---

## 1. Non-negotiable rules

| # | Rule | Source |
|---|---|---|
| R1 | Immutable double-entry ledger. No payment or earning is implemented by modifying a balance column. | MS §24 |
| R2 | For every posted journal, total debits = total credits; validated before posting. | MS §24 |
| R3 | Posted entries are never edited or deleted. Corrections are new compensating transactions linked to the originals. | MS §24 |
| R4 | Money is integer paise (`BIGINT` / TS `bigint`), JSON as decimal strings. No floating point anywhere in financial paths. | MS §22, D-012 |
| R5 | Balance projections are derived data only; the ledger is authoritative. Cached values (Redis or projections) never authorize a financial write. | MS §24, §49 |
| R6 | All allocations occur inside a database transaction, with explicit row locks where needed. | MS §5, §22.1 |
| R7 | No DB transaction is held open across slow external API calls; external side effects go through the transactional outbox. | MS §39 |
| R8 | No cascading delete on financial records; delete restrictions enforced. | MS §29 |
| R9 | All budget changes reconcile with the ledger. | MS §23 |
| R10 | Commercial terms are versioned and never changed retroactively. | MS §23, §43 |
| R11 | When a material financial inconsistency is detected, affected money-moving workflows are blocked until investigated. | MS §50 |

## 2. Chart of accounts

The 14 categories are mandated by MS §24. Type, normal balance and dimensions are **PROPOSED**.

| Code (proposed) | MS §24 category | Type (proposed) | Normal | Dimension (one account per…) | Meaning / use |
|---|---|---|---|---|---|
| `PROVIDER_CLEARING` | Payment provider clearing | Asset | Debit | provider × environment | Funds confirmed by the provider but not yet reconciled to bank settlement; also the source for payouts and refunds. Whether this is a single account or split into collection / payout clearing depends on the approved fund flow (§12). |
| `BRAND_FUNDING_LIABILITY` | Brand funding liability | Liability | Credit | organization | Brand money received and not (yet) applied to a specific campaign budget, e.g. overpayment or residue awaiting refund. Exact scope: **Not specified — decision needed.** |
| `CAMPAIGN_UNALLOCATED` | Campaign unallocated reward funds | Liability | Credit | campaign | Confirmed reward budget not reserved or allocated. Spendable budget. Must never go negative. |
| `CAMPAIGN_RESERVED` | Campaign reserved commitments | Liability | Credit | campaign | Budget reserved for fixed-post, retainer and other guaranteed obligations (MS §22.2, §22.3). |
| `CREATOR_PENDING` | Creator pending earnings | Liability | Credit | creator | Allocated gross rewards in earnings states `ACCRUED` / `PENDING_SETTLEMENT` (MS §20). |
| `CREATOR_HELD` | Creator held earnings | Liability | Credit | creator | Earnings in `ON_HOLD` (post-settlement hold, fraud hold, dispute, verification). Every hold has an explicit reason (MS §27). |
| `CREATOR_AVAILABLE` | Creator available earnings | Liability | Credit | creator | Withdrawable. Must never go negative through ordinary withdrawals (MS §23). |
| `CREATOR_WITHDRAWALS_PAYABLE` | Creator withdrawals payable | Liability | Credit | creator | Amounts reserved by a withdrawal request until payout success or definitive failure. |
| `DEFERRED_PLATFORM_FEES` | Deferred platform fees | Liability | Credit | campaign | Brand platform fee collected but not yet earned (unearned-fee accounting, MS §23). |
| `PLATFORM_FEE_REVENUE` | Platform fee revenue | Revenue | Credit | fee type (brand / creator / agency) | Earned brand platform fees and creator service fees. Fee revenue, not profit (MS §23, §42). |
| `PAYMENT_PROCESSING_EXPENSE` | Payment processing expenses | Expense | Debit | provider | Provider charges, per the approved charge policy (MS §23 "according to approved policy"). |
| `TAX_LIABILITY` | Applicable tax liabilities | Liability | Credit | tax type × jurisdiction | Taxes collected or withheld. Production values only from the approved tax engine; tests use a labelled simulated profile (D-013, MS §46, §48). |
| `REFUND_LIABILITY` | Refund liabilities | Liability | Credit | organization | Approved refunds awaiting provider completion. |
| `RECONCILIATION_ADJUSTMENT` | Reconciliation adjustments | Equity/Suspense (proposed) | Either | environment | Counterpart for authorized, maker-checker-approved corrections and reconciliation differences. Must be explained and reviewed; a non-zero balance raises an alert. |

Account identity (PROPOSED): unique `(category, owner_type, owner_id, currency)`. Currency is `INR` only at launch (MS §46); multi-currency is **Not specified**, so the schema accepts a currency column with a check constraint allowing only `INR`.

## 3. Data structures (MS §24, §29)

### 3.1 `ledger_transactions` (journal header — one per financial event)
| Field | Notes |
|---|---|
| `id` | Transaction ID (MS §24). |
| `event_type` | One of §4 event types. |
| `currency` | `INR`. Single currency per journal (PROPOSED). |
| `reference_type`, `reference_id` | e.g. `payment_order`, `reward_allocation`, `withdrawal`, `settlement_round`, `refund`, `adjustment_request`. |
| `idempotency_key` | Unique within its scope (MS §29). |
| `created_at` | Server time of posting (UTC). |
| `effective_at` | Business effective time (UTC); may precede `created_at` (e.g. webhook delayed). |
| `actor_type`, `actor_id` | User or automated service (MS §24). |
| `calculation_version` | Reward/fee/tax engine version used. |
| `rule_version_id` | Campaign rule version / platform settings version applied (MS §23, §43). |
| `reverses_transaction_id` | Set on compensating transactions; links to original (MS §24). |
| `audit_metadata` | JSONB: correlation ID, approval IDs (maker-checker), reason. No secrets or full bank/ID numbers (MS §45). |

### 3.2 `ledger_entries` (lines)
MS §29 key fields: `id, transaction_id, account_id, entry_direction (DEBIT|CREDIT), amount_minor, currency, created_at`.
Constraints: `amount_minor > 0` (MS §29 "positive journal entry amounts"); FK to transaction and account with `ON DELETE RESTRICT`; currency equals transaction currency.

### 3.3 Supporting tables (MS §29)
`ledger_accounts`, `balance_projections` (derived), `reward_calculations`, `reward_allocations`, `payout_rounds` (settlement rounds), `earning_records`, `campaign_budget_events`, `reconciliation_runs`, `reconciliation_items`, `idempotency_records`, `outbox_events`, `audit_logs`.

Reward allocation key fields (MS §29): `id, submission_id, campaign_id, payout_round_id, rule_version_id, calculation_version, eligible_views, gross_amount_minor, creator_fee_minor, deductions_minor, net_amount_minor, currency, status, ledger_transaction_id, idempotency_key, created_at`.

## 4. Event types and journal templates

Event types are mandated by MS §24 (REQ-24.05). Debit/credit legs are **PROPOSED** and subject to accountant review. Amounts in paise.

| # | Event (MS §24) | Debit | Credit | Phase |
|---|---|---|---|---|
| E1 | Campaign funding confirmed | `PROVIDER_CLEARING` (total captured) | `CAMPAIGN_UNALLOCATED` (reward budget); `DEFERRED_PLATFORM_FEES` (brand fee); `TAX_LIABILITY` (tax, if any) | 4 (template built 3) |
| E2 | Campaign top-up | same as E1 | same as E1 | 4 |
| E3 | Reward reservation | `CAMPAIGN_UNALLOCATED` | `CAMPAIGN_RESERVED` | 3 |
| E4 | Reward reservation release | `CAMPAIGN_RESERVED` | `CAMPAIGN_UNALLOCATED` | 3 |
| E5 | Reward allocation (gross) | `CAMPAIGN_UNALLOCATED` or `CAMPAIGN_RESERVED` | `CREATOR_PENDING` | 3 |
| E6 | Reward hold (incl. post-settlement hold) | `CREATOR_PENDING` (or `CREATOR_AVAILABLE` for a later fraud hold) | `CREATOR_HELD` | 3 |
| E7 | Reward hold release | `CREATOR_HELD` | `CREATOR_AVAILABLE` | 3 |
| E8 | Creator service fee recognition | `CREATOR_PENDING` (or the creator account currently holding the gross) | `PLATFORM_FEE_REVENUE` (creator) | 3 |
| E9 | Brand platform fee recognition | `DEFERRED_PLATFORM_FEES` | `PLATFORM_FEE_REVENUE` (brand) | 3 |
| E10 | Applicable tax withholding | creator earnings account | `TAX_LIABILITY` | 4 (simulated in 3) |
| E11 | Creator withdrawal reservation | `CREATOR_AVAILABLE` | `CREATOR_WITHDRAWALS_PAYABLE` | 4 |
| E12 | Payout completion | `CREATOR_WITHDRAWALS_PAYABLE` | `PROVIDER_CLEARING` | 4 |
| E13 | Payout failure release (definitive failure only) | `CREATOR_WITHDRAWALS_PAYABLE` | `CREATOR_AVAILABLE` | 4 |
| E14 | Refund (approval → completion, two journals) | `CAMPAIGN_UNALLOCATED` / `DEFERRED_PLATFORM_FEES` / `BRAND_FUNDING_LIABILITY` → `REFUND_LIABILITY`; then `REFUND_LIABILITY` → `PROVIDER_CLEARING` | | 4 |
| E15 | Refund reversal | exact mirror of the E14 journal being reversed (`reverses_transaction_id` set) | | 4 |
| E16 | Chargeback | Not specified — decision needed (see §12 D-L8) | | 4 |
| E17 | Approved manual adjustment | any accounts, balanced, maker-checker approved, counterpart usually `RECONCILIATION_ADJUSTMENT` | | 3 |
| — | Payment processing expense (not a named MS §24 event; needed if provider charges are recorded) | `PAYMENT_PROCESSING_EXPENSE` | `PROVIDER_CLEARING` | 4 |

Rules on templates:
- Refunds may only debit `CAMPAIGN_UNALLOCATED` / reversed reservations / unearned fees — never creator earnings accounts ("never refund funds already owed to creators", MS §23).
- Reversal of an allocation (authorized view correction, invalidation) is a compensating journal (`reverses_transaction_id` set) and only from the creator account that currently holds the amount; it must never drive `CREATOR_AVAILABLE` negative — if the funds have already been withdrawn, the case goes to manual review (**Not specified — decision needed**, D-L9).

## 5. Invariants (enforced and tested)

| ID | Invariant | Enforcement | Test (MS §47) |
|---|---|---|---|
| I1 | Per journal: Σ debit = Σ credit, ≥ 2 entries, all `amount_minor > 0`, single currency | App validation before insert **and** DB deferred constraint trigger at commit (PROPOSED) | Property: "every posted journal balances" |
| I2 | No `UPDATE`/`DELETE` on `ledger_transactions` / `ledger_entries` | DB trigger raising error + app DB role without UPDATE/DELETE grants (PROPOSED) | Integration test attempts update/delete → fails |
| I3 | Global trial balance: Σ all debits = Σ all credits | Reconciliation run | Reconciliation test |
| I4 | Budget invariant per campaign: confirmed net reward funding = unallocated + reserved + allocated (mutually exclusive buckets). Allocated = obligations still in creator accounts + amounts already paid out; paid amounts are not double-counted as current liability | Reconciliation check per campaign | Property: "no allocation exceeds available budget" |
| I5 | `CAMPAIGN_UNALLOCATED`, `CAMPAIGN_RESERVED`, `CREATOR_AVAILABLE`, `CREATOR_HELD`, `CREATOR_PENDING`, `CREATOR_WITHDRAWALS_PAYABLE` never negative | Check under row lock inside the posting transaction | "Two withdrawals compete…", "Campaign budget exhausted" |
| I6 | Cumulative allocations per submission ≤ per-content cap; per creator ≤ per-creator allowance | Reward engine + check in transaction | "CPM cap reached", property "caps never exceeded" |
| I7 | Same idempotency key → exactly one journal | Unique index on `(scope, idempotency_key)` | "Same payment webhook arrives twice", "Settlement round executes twice" |
| I8 | Projections equal recomputation from entries | Reconciliation; projections rebuilt on mismatch, alert raised | Reconciliation test |
| I9 | Allocations reference the rule version in force when accrued | FK to `campaign_rule_versions` | "Campaign fee changes mid-cycle" |
| I10 | Pool distributions conserve money exactly | Largest-remainder algorithm + assertion | "Pool produces fractional paise" |

Invariant failure → alert (MS §50) and block of affected money-moving workflows (R11).

## 6. Idempotency and concurrency

- **Mutation pipeline (MS §39):** authenticate → validate schema → authorize → check idempotency key + request fingerprint → `BEGIN` → lock rows → validate state → domain operation → post ledger → audit + outbox → store idempotency result → `COMMIT` → respond.
- Same key + same payload returns the stored result; same key + different payload → `IDEMPOTENCY_CONFLICT` (REQ-39.02).
- **Derived keys for system events (PROPOSED format):** `funding:{payment_order_id}`, `alloc:{submission_id}:{payout_round_id}`, `settle:{payout_round_id}:{creator_id}`, `hold:{hold_id}`, `release:{hold_id}`, `wd-reserve:{withdrawal_id}`, `payout-ok:{withdrawal_id}`, `payout-fail:{withdrawal_id}:{attempt_id}`, `refund:{refund_id}:{stage}`. Queue jobs are at-least-once (MS §40); these keys make duplicate delivery harmless.
- **Locking (PROPOSED):** `SELECT … FOR UPDATE` on the campaign budget row for allocations/reservations, on the creator balance projection row for withdrawals/holds. Lock in a fixed global order (campaign before creator; ascending IDs) to avoid deadlocks. Concurrency tests run on real PostgreSQL (MS §47).
- Financial jobs are never retried blindly after an ambiguous external result; reconcile first (MS §26, §40).

## 7. Balance derivation

- Balance of an account = Σ credits − Σ debits (credit-normal) or Σ debits − Σ credits (debit-normal), over all entries up to a point in time.
- `balance_projections` hold per-account running balances updated in the same transaction as the journal (PROPOSED) and are rebuildable from entries at any time.
- Creator wallet views (MS §26) map to ledger + state data:

| Wallet balance (MS §26) | Source |
|---|---|
| Estimated earnings | Reward engine estimate on un-allocated metrics — not a ledger balance; labelled as estimate |
| Pending review earnings | Earnings in review states (not yet allocated) — non-ledger, from `earning_records` |
| Pending settlement | `CREATOR_PENDING` |
| Held earnings | `CREATOR_HELD` (with hold reasons) |
| Available for withdrawal | `CREATOR_AVAILABLE` |
| Withdrawal processing | `CREATOR_WITHDRAWALS_PAYABLE` |
| Successfully withdrawn | Σ E12 journals for the creator |
| Reversed or adjusted | Σ compensating / adjustment journals for the creator |

How "Pending review" and "Estimated" are displayed relative to gross vs net of fees: **Not specified — decision needed** (D-L5).

## 8. Reward math (MS §22) — integer paise

### 8.1 CPM: cumulative entitlement minus prior allocation (MS §22.1)
Rate is stored as **paise per 1,000 eligible views** (`rate_minor_per_1000`). For each submission, at each calculation:

```text
eligible_cum_reward  = floor(eligible_cum_views × rate_minor_per_1000 / 1000)      -- BigInt integer division
capped_cum_reward    = min(eligible_cum_reward, per_content_cap_minor)
newly_eligible       = max(0, capped_cum_reward − prior_net_gross_allocations)
new_allocation       = min(newly_eligible, remaining_per_creator_allowance, available_campaign_reward_budget)
```

`prior_net_gross_allocations` = Σ gross allocations for the submission minus Σ authorized reversals. Computed and posted inside one transaction holding the campaign budget lock.

**Example A — spec example (MS §22.1, §48)**
```text
rate = ₹100 / 1,000 views = 10,000 paise per 1,000
eligible_cum_views = 125,000
eligible_cum_reward = floor(125,000 × 10,000 / 1,000) = 1,250,000 paise (₹12,500)
cap = 1,000,000 paise (₹10,000) → capped = 1,000,000
prior = 0 → newly_eligible = 1,000,000 → allocation = 1,000,000 (budget 5,000,000 available)
creator fee 5% = 1,000,000 × 500 / 10,000 = 50,000 paise (₹500)
creator earnings before tax deductions = 950,000 paise (₹9,500)
campaign unallocated after = 5,000,000 − 1,000,000 = 4,000,000 (₹40,000)
```

**Example B — why cumulative (no rounding drift)**
```text
rate = 3,700 paise per 1,000 views (₹37 CPM, illustrative only)
Round 1: cum views 1,234 → floor(1,234 × 3,700 / 1,000) = floor(4,565.8) = 4,565 → allocate 4,565
Round 2: cum views 2,469 → floor(2,469 × 3,700 / 1,000) = floor(9,135.3) = 9,135 → allocate 9,135 − 4,565 = 4,570
Total = 9,135 ✔
Wrong (per-round delta): Round 2 delta 1,235 views → floor(4,569.5) = 4,569 → total 9,134 (1 paisa lost) ✘
```
Fractional paise are never discarded cumulatively; they are carried implicitly by recomputing from cumulative views (MS §22.1 "do not discard legitimate fractional-paise accruals").

**Example C — cap across rounds**
```text
cap 1,000,000; prior allocations 900,000 (90,000 views); now 125,000 views
eligible 1,250,000 → capped 1,000,000 → newly 100,000 → allocate 100,000. Further views → 0.
```

**Example D — view count decreases (MS §21, §47)**
```text
prior allocations 500,000 (50,000 views); new snapshot 45,000 views
eligible 450,000 → newly = max(0, 450,000 − 500,000) = 0 → no allocation, no automatic negative payout.
Any reduction of 50,000 requires the authorized correction workflow (compensating journal), never a silent edit.
```

**Example E — budget-limited**
```text
newly_eligible 100,000; available campaign budget 60,000 → allocation 60,000.
Next run: newly_eligible = capped − 60,000 = 40,000 → allocated only if budget becomes available.
```
Whether the 40,000 shortfall is an obligation, how competing submissions are ordered for the last funds, and whether a later top-up may satisfy it: **Not specified — decision needed** (D-L3). MS §22.1 requires a deterministic order; candidate (PROPOSED): ascending `(metric observed_at of the triggering snapshot, submission_id)`.

### 8.2 Fixed per post (MS §22.2)
`gross = agreed_payment_minor` per approved post. Budget reserved (E3) before a guaranteed deliverable is promised; approval converts the reservation into an allocation (E5 from `CAMPAIGN_RESERVED`). Example: 10 × 50,000 = 500,000 paise (₹5,000).

### 8.3 Retainer (MS §22.3)
Proportional: `gross_cum = floor(retainer_minor × approved / required)`, capped at `retainer_minor`; allocate `gross_cum − prior`. Example: floor(1,000,000 × 15 / 20) = 750,000 paise (₹7,500). Reservation (E3) at agreement activation. All-or-nothing policy only when explicitly agreed.

### 8.4 Reward pool (MS §22.4) — largest remainder
```text
quota_i = pool_minor × views_i / total_views           -- exact rational
base_i  = floor(quota_i); remainder_i = (pool_minor × views_i) mod total_views
residual = pool_minor − Σ base_i  → give +1 paisa to the `residual` participants with largest remainder_i
```
Example (spec): pool 5,000,000; A 50 % / B 30 % / C 20 % → 2,500,000 / 1,500,000 / 1,000,000 (no residual).
Example (fractional): pool 10,000; views A 5, B 3, C 3 (total 11):
A = 50,000/11 → 4,545 r 5; B = 30,000/11 → 2,727 r 3; C → 2,727 r 3. Σ base = 9,999, residual 1 → A (largest remainder) → 4,546 / 2,727 / 2,727 = 10,000 ✔.
Tie-break between equal remainders: **Not specified — decision needed** (D-L4); candidate (PROPOSED): ascending `submission_id`. Minimum eligibility, cutoff, zero-views handling, per-creator caps and unallocated pool handling are all listed by MS §22.4 as "Define" — decision needed.

### 8.5 Fees and rounding
- Percentages stored as integer **basis points** in versioned settings (5 % = 500 bps, 10 % = 1,000 bps) — D-013 test defaults from MS §23.
- To avoid drift, fees use the same cumulative method: `fee_cum = round_rule(gross_cum × bps / 10,000)`; post `fee_cum − prior_fees`.
- Rounding direction for fees and taxes (floor / half-up / banker's): **Not specified — decision needed** (D-L2). Reward entitlements use `floor` (MS §22.1 formula).
- Brand fee example (MS §23): reward 5,000,000 → fee 500,000 → subtotal 5,500,000; taxes calculated separately; payment charges per approved policy.

## 9. Settlement engine (MS §27)

Default CPM schedule (illustrative, configurable): tracking → 7-day settlement period → 3-day hold → available.

Round record (MS §27, table `payout_rounds`): campaign ID, start, end, metric cutoff, rule version, eligible submission records, gross reward, creator fees, applicable deductions, net creator reward, hold release timestamp, settlement status.

Round status values: **Not specified — decision needed**; PROPOSED `OPEN → CLOSING → CLOSED (holds applied) → RELEASED_PARTIAL | RELEASED`, plus `FAILED_RECOVERABLE`.

Close procedure (PROPOSED, one job `settlement-round-close`, MS §40):
1. Lock round row; if already `CLOSED`, return stored result (no new journals).
2. Freeze metric cutoff; compute allocations per §8 using the round's rule version.
3. Post E5 (if not yet allocated), E8 creator fee, E10 deductions (simulated in tests), E6 post-settlement hold — each with derived idempotency keys.
4. Record `hold_release_at`; mark `CLOSED`; outbox notification ("Settlement completed").
Release job `reward-hold-release`: posts E7 only if no open fraud case, dispute or required verification exists for the earnings; otherwise hold stays with explicit reason (MS §27, REQ-27.04).

Guarantees: idempotent, transactional, recoverable, auditable, retry-safe; re-closing never changes earnings or duplicates journals (REQ-27.03).

## 10. Reconciliation

| Run | Checks | Frequency |
|---|---|---|
| Internal ledger | I1, I3, I5, I8; orphan entries; journals without reference | Scheduled + on demand (`POST /admin/reconciliation/run`) — schedule **Not specified** |
| Budget | I4 per campaign; `campaign_budget_events` vs ledger | Same |
| Rewards | Σ `reward_allocations` = Σ E5 − reversals per campaign/creator | Same |
| Payments (Phase 4) | Provider payments/captures/refunds vs `payment_transactions` vs `PROVIDER_CLEARING` | `payment-reconciliation` queue |
| Payouts (Phase 4) | Provider payout status vs `withdrawals`/`payout_attempts` vs `CREATOR_WITHDRAWALS_PAYABLE` | `payout-reconciliation` queue |

Each run writes `reconciliation_runs` + `reconciliation_items` (expected, actual, difference, status). Differences are resolved only via approved compensating journals (E17, maker-checker, MS §11, §38). Failure → alert (MS §50) and block of affected money movement.

## 11. Phase mapping
| Phase | Deliverable |
|---|---|
| 1 | This document; `platform_settings` with versioned test defaults (REQ-23.02); `idempotency_records`, `outbox_events`, `audit_logs` foundations (REQ-29.07, REQ-39.01–03); money utilities (paise, BigInt JSON). |
| 3 | Ledger tables + triggers, posting service, reward engines (§8), budget buckets, settlement, internal reconciliation, admin ledger views (REQ-09.D07), property + concurrency tests. |
| 4 | Provider-driven events (E1, E2, E10–E16), payment/payout reconciliation, production tax engine (after approval). |

## 12. Open decisions (all need user / accountant decision)
| ID | Question | Source |
|---|---|---|
| D-L1 | Final chart of accounts, account types, and whether `BRAND_FUNDING_LIABILITY` is separate from campaign buckets | MS §24 |
| D-L2 | Rounding rule for fees, taxes, deductions | MS §22 silent |
| D-L3 | Allocation order and shortfall treatment when campaign funds are limited | MS §22.1 "Specify" |
| D-L4 | Pool tie-break, minimum eligibility, cutoff, zero views, caps, unallocated pool | MS §22.4 "Define" |
| D-L5 | Whether wallet "estimated"/"pending review" are shown gross or net | MS §26 silent |
| D-L6 | Timing of creator-fee recognition (allocation vs settlement close) and brand-fee earning basis (earned-fee recognition) | MS §23 |
| D-L7 | Who bears payment-processing charges | MS §23 "approved policy" |
| D-L8 | Chargeback accounting when funds were already allocated to creators | MS §24, §47 |
| D-L9 | Reversal of earnings already withdrawn (creator receivable vs platform loss) | MS §21, §22.1 |
| D-L10 | Initial eligible view baseline and pre-campaign views | MS §22.1 "Define" |
| D-L11 | Settlement round statuses and reconciliation schedule | MS §27, §50 silent |
