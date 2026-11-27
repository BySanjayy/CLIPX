# CLIPX — Payment, Wallet and Payout Flows

**Status:** Phase 1 planning document. **Implemented in:** EP Phase 4 (D-003). Ledger postings referenced as E1–E17 are defined in `FINANCIAL_LEDGER.md` §4.
**Sources:** MS §5 (payment infrastructure), §25, §26, §37, §38, §39, §40, §45, §46, §51; EP §9; D-012, D-013.
**Requirements:** REQ-05.10, REQ-25.01–25.06, REQ-26.01–26.06, REQ-37.01–37.05, REQ-39.01–39.03, REQ-40.04, REQ-46.02–46.03, REQ-51.02–51.03, REQ-55.02, REQ-09.C09, REQ-09.C17, REQ-09.C18, REQ-09.B06, REQ-09.B11, REQ-09.D05, REQ-09.D06.

---

## 0. Regulatory and safety boundary (read first)

> **Payment API access does not authorize marketplace fund custody, escrow, or third-party disbursement.** (EP §9; MS §5 "Do not assume that access to a payout API authorizes holding third-party funds.")

- CLIPX must not operate an unlicensed money custody or deposit-taking system (MS §25).
- Creator wallet balances are **accounting records of earnings and obligations**, not a stored-value product (MS §25).
- Real-money flows are designed around an appropriately licensed, contractually approved provider (MS §25).
- Production money movement is **blocked** until the marketplace arrangement, fund flow, tax treatment and provider permissions are confirmed (MS §25, §46, D-013).
- UI wording must not imply CLIPX holds funds in custody (e.g. DS §9 "escrow held" label — REQ-DS.07 — needs legal-approved wording).

### Feature flags and environment guards (PROPOSED names)
| Flag / guard | Default | Effect |
|---|---|---|
| `payments.real_money` (D-029; plus env `REAL_MONEY_ENABLED`) | `false` in every environment | When false, only sandbox adapter or provider **test** credentials may be used. |
| `payouts.real_money` (D-029) | `false` in every environment | When false, payout submission goes to sandbox/test only. |
| `tax.engine_profile` | `SIMULATED_TEST` | Production profile selectable only after approval record exists (MS §46). |
| Environment guard | — | Dev/staging refuse to boot with live provider credentials (MS §51 "never allow staging or development to accidentally send real payouts"). |
| Approval record | — | Turning a live flag on requires an audit-logged, maker-checker admin action referencing recorded provider/legal/accounting approvals (COMPLIANCE_CHECKLIST.md). |
| Kill switch | — | Reconciliation/invariant failure automatically blocks money-moving workflows (MS §50). |

No silent fallback to mocks when a production integration fails (MS §51).

## 1. Provider abstraction (MS §25, REQ-25.01)

`packages/integrations` exposes interfaces; adapters: `sandbox` (deterministic, labelled simulated — MS §51), `razorpay` (Payments), `razorpayx` (Payouts). Razorpay Route is named by MS §5 as an option for marketplace settlement "where applicable"; whether it is used: **Not specified — decision needed** (depends on approved fund flow).

```text
PaymentProvider:  createOrder(quote) · fetchPayment(id) · fetchOrder(id) · verifyCheckoutSignature(evidence)
                  verifyWebhookSignature(rawBody, header) · createRefund(paymentId, amount, key) · fetchRefund(id)
PayoutProvider:   createPayout(withdrawal, idempotencyRef) · fetchPayoutByReference(ref) · verifyWebhookSignature(...)
KycProvider:      verifyPan(...) · verifyBankAccount(...) · verifyUpi(...)     -- provider not specified, decision needed
```

Provider-specific details (signature algorithms, header names, event names, idempotency headers, test-key formats) must be confirmed against the provider's current documentation when Phase 4 starts; they are not restated as fact here.

## 2. Payment states (MS §25, REQ-25.04)

```mermaid
stateDiagram-v2
  [*] --> CREATED
  CREATED --> PENDING
  PENDING --> AUTHORIZED
  PENDING --> FAILED
  PENDING --> CANCELLED
  AUTHORIZED --> CAPTURED
  AUTHORIZED --> FAILED
  CAPTURED --> PARTIALLY_REFUNDED
  CAPTURED --> REFUNDED
  PARTIALLY_REFUNDED --> REFUNDED
  CAPTURED --> DISPUTED
  PARTIALLY_REFUNDED --> DISPUTED
```
Transition set beyond the listed states is PROPOSED. Transitions are monotonic: an older/out-of-order event never moves a payment backwards.

## 3. Brand funding flow (MS §25)

Steps (MS §25): select budget → backend stores **expiring quote** → brand accepts → backend creates provider order → frontend opens approved checkout → brand pays → backend verifies provider evidence → signed webhook received → stored + deduplicated → confirmed payment posted to ledger (E1) → campaign eligible for publication → receipt and applicable invoice generated.

Quote (MS §23): reward budget + brand platform fee (+ taxes calculated separately via tax engine; payment charges per approved policy). Quote stores rule/settings version and expiry; expiry duration **Not specified — decision needed**. Minimum reward budget ₹5,000 (500,000 paise) is a test default (D-013).

```mermaid
sequenceDiagram
  autonumber
  actor Brand
  participant Web as apps/web
  participant API as apps/api
  participant DB as PostgreSQL
  participant PSP as Payment provider (sandbox/test)
  Brand->>Web: Choose reward budget
  Web->>API: POST /campaigns/:id/funding/quote
  API->>DB: Insert payment_quotes (amounts in paise, rule version, expires_at)
  API-->>Web: Quote breakdown (reward, brand fee, tax, total)
  Brand->>Web: Accept quote
  Web->>API: POST /campaigns/:id/funding/order (Idempotency-Key)
  API->>DB: Validate quote not expired, lock; insert payment_orders CREATED
  Note over API,PSP: No DB transaction open during the provider call (MS §39)
  API->>PSP: createOrder(amount, currency INR, receipt = payment_order_id)
  PSP-->>API: provider order id
  API->>DB: payment_orders.provider_order_id, status PENDING
  API-->>Web: checkout parameters
  Web->>PSP: Open approved checkout
  Brand->>PSP: Pay
  PSP-->>Web: client-side success + evidence
  Web->>API: POST /payments/:id/confirm (evidence)
  API->>API: Verify evidence signature; fetch payment from provider
  Note over API: Frontend success alone is never proof of funds (MS §25)
  API-->>Web: "Confirming payment…" (status from DB)
  PSP->>API: Signed webhook (see §4)
  API->>DB: Funding posted once (E1) → campaign funding confirmed
  API->>DB: outbox: receipt, invoice-generation, notification
```

Handled cases (MS §25, REQ-25.05): duplicate webhooks, out-of-order webhooks, incorrect amount (`PAYMENT_AMOUNT_MISMATCH` → no posting, case for ops), currency mismatch, invalid signature (`INVALID_WEBHOOK_SIGNATURE`), checkout abandonment (order expires/cancelled; no ledger effect), delayed confirmation (UI shows pending; `payment-reconciliation` polls provider), payment retries (same order, idempotent), refunds, partial refunds, chargebacks.

Top-up (E2) follows the same flow via `POST /campaigns/:id/topups/quote` and `/topups/order` (MS §35).

## 4. Webhook processing (MS §25, §37, §39, §40, §45)

Endpoints: `POST /webhooks/razorpay/payments`, `POST /webhooks/razorpay/payouts` (MS §37).

```mermaid
sequenceDiagram
  autonumber
  participant PSP as Provider
  participant API as Webhook endpoint
  participant DB as PostgreSQL
  participant Q as Worker (payment-reconciliation / outbox-dispatch)
  PSP->>API: POST raw body + signature header
  API->>API: Verify HMAC over RAW body with webhook secret (constant-time compare)
  alt invalid signature
    API-->>PSP: 4xx; security audit log; no processing
  else valid
    API->>DB: INSERT webhook_events (provider_event_id UNIQUE, payload, received_at) ON CONFLICT DO NOTHING
    API-->>PSP: 2xx quickly (duplicates also 2xx)
    API->>Q: enqueue process(webhook_event_id)
  end
  Q->>PSP: Fetch authoritative object state (outside DB tx)
  Q->>DB: BEGIN; lock payment_order; check amount + currency; apply monotonic state transition
  Q->>DB: Post ledger journal with idempotency key funding:{payment_order_id}
  Q->>DB: Insert outbox_events; mark webhook_event processed; COMMIT
```

Rules:
- Signature verified on the unmodified raw body; webhook secrets distinct per environment (MS §51).
- Replay protection: unique provider event ID (MS §29) + idempotent ledger keys (MS §45 "webhook replay").
- Admin can reprocess a stored event (`POST /admin/webhooks/:id/reprocess`, MS §38); reprocessing is idempotent.
- `webhook_delivery_attempts` records processing attempts; failures visible in `/admin/webhooks` (REQ-09.D10).
- Outbox: external side effects (emails, invoice PDF, provider calls) are written as `outbox_events` in the same transaction and dispatched by `outbox-dispatch`; consumers are idempotent (MS §39).

## 5. Creator wallet (MS §26, REQ-26.01)

Balances displayed: estimated, pending review, pending settlement, held, available, withdrawal processing, successfully withdrawn, reversed/adjusted — derived from ledger (`FINANCIAL_LEDGER.md` §7). API: `GET /wallet`, `/wallet/transactions`, `/wallet/earnings`, `/wallet/holds`, `/wallet/summary` (MS §37). Values are labelled when estimated or simulated.

## 6. KYC and payout destinations (MS §26, §46)

- Collect where applicable: beneficiary name, bank account, IFSC, UPI ID, PAN, KYC information (MS §26). Only necessary data (MS §45).
- Storage: encrypted at rest; masked display; never logged in full (MS §45). Identity documents in private S3 with presigned access (MS §45).
- Flow: `POST /creators/me/kyc` → provider or manual verification → `/admin/kyc` approve/reject with reason (MS §32, §38). `KYC_REQUIRED` returned when missing (MS §39).
- Payout account changes: additional verification + configurable cooling period (MS §26, REQ-26.06); `payout_account_version_id` pinned on each withdrawal (MS §29).
- KYC provider, verification method for bank/UPI, KYC thresholds, and whether KYC is required before first withdrawal: **Not specified — decision needed** (business/legal).

## 7. Withdrawals and payouts (MS §26, §37)

States (MS §20): `REQUESTED → UNDER_REVIEW → PROCESSING → SUCCEEDED | FAILED | REVERSED | CANCELLED`.

```mermaid
sequenceDiagram
  autonumber
  actor Creator
  participant API as apps/api
  participant DB as PostgreSQL
  participant W as Worker (withdrawal-processing)
  participant PX as Payout provider (sandbox/test)
  Creator->>API: POST /withdrawals/quote (amount)
  API-->>Creator: fees, deductions, net (rule version)
  Creator->>API: POST /withdrawals (Idempotency-Key, quoteId, payoutAccountId)
  API->>API: Strong auth when required (e.g. 2FA)
  API->>DB: BEGIN; lock creator balance; check KYC, hold, verified destination, available ≥ amount
  API->>DB: Post E11 (available → withdrawals payable); withdrawal UNDER_REVIEW; COMMIT
  API-->>Creator: 201 reserved (availableBalanceAfterReservationMinor)
  Note over API,DB: Reserve before returning success (MS §37)
  API->>API: Admin or automated policy review (/admin/withdrawals/:id/approve)
  W->>DB: Mark PROCESSING; create payout_attempt with unique reference
  W->>PX: createPayout(reference)  -- outside DB tx
  alt provider confirms success (webhook + fetch)
    W->>DB: Post E12; SUCCEEDED; receipt + notification via outbox
  else definitive failure
    W->>DB: Post E13 release; FAILED; notify
  else timeout / ambiguous
    W->>PX: fetchPayoutByReference(reference)
    Note over W,PX: Never auto-issue another payout (MS §26)
    W->>DB: Apply reconciled status, or keep PROCESSING + alert "payout stuck" (MS §50)
  end
```

Prevented (MS §26, REQ-26.05): duplicate withdrawals (idempotency key + unique constraint), concurrent overspending (row lock, I5), withdrawal during an active hold (`PAYOUT_ON_HOLD`), unverified destination (`PAYOUT_ACCOUNT_UNVERIFIED`), unauthorized destination change (cooling period), repeat attempts after ambiguous response (reconcile first). `POST /admin/withdrawals/:id/reconcile` for manual reconciliation (MS §38).

Minimum withdrawal ₹100 (10,000 paise) is a test default (D-013). Withdrawal fees and deductions: **Not specified — decision needed**. Auto-approval policy thresholds: **Not specified — decision needed**.

## 8. Refunds (MS §25, §23)

- Brand requests: `POST /payments/:id/refund-requests`; admin approves/rejects with reason (`/admin/refunds`, MS §38); high-risk ones need independent approval (maker-checker, MS §38).
- Refundable amount = funds not reserved/allocated + unearned fees per approved refund rules; **never** funds owed to creators (MS §23). Refund eligibility policy and `/legal/refund-policy` content: **Not specified — decision needed** (business/legal).
- Ledger: approval journal (→ `REFUND_LIABILITY`), then completion journal on verified provider refund event (E14). Duplicate refund requests produce one valid refund (MS §47). Partial refunds → `PARTIALLY_REFUNDED`.
- Refund credit-note requirements: open legal question (MS §46).

```mermaid
sequenceDiagram
  autonumber
  actor Brand
  actor Admin
  participant API
  participant DB
  participant PSP
  Brand->>API: POST /payments/:id/refund-requests (Idempotency-Key)
  API->>DB: Compute refundable (lock campaign budget); store request
  Admin->>API: POST /admin/refunds/:id/approve (reason)
  API->>DB: Post refund-approval journal; outbox refund-processing
  DB-->>PSP: (worker) createRefund(paymentId, amount, key)
  PSP->>API: Signed refund webhook
  API->>DB: Post refund-completion journal once; payment → PARTIALLY_REFUNDED/REFUNDED
```

## 9. Chargebacks / disputes on brand payments
Payment → `DISPUTED`; recorded in `payment_disputes`; triggers risk workflow and financial reconciliation (MS §47). Ledger treatment: **Not specified — decision needed** (FINANCIAL_LEDGER D-L8). Campaign may need pausing; rule **Not specified**.

## 10. Receipts and invoices (MS §25, §46)
Receipts generated for confirmed payments and completed payouts (MS §25, §26). Invoices: "invoice-grade records" (MS §46) via `invoice-generation` queue; GST-compatible billing. **Blocked** on legal determination of who supplies the creator service, who invoices whom, and fee tax treatment (MS §46). Until then, only clearly labelled test/sample documents in non-production.

## 11. Testing (see TEST_PLAN.md)
Mandatory MS §47 scenarios covered here: duplicate webhook, duplicate withdrawal, payout job twice, competing withdrawals, provider timeout, definitive payout failure, duplicate refund, disputed payment. Sandbox adapter provides deterministic scripted outcomes (success, failure, timeout, duplicate, out-of-order, wrong amount, bad signature).

## 12. Open decisions
| ID | Question |
|---|---|
| D-P1 | Approved fund-flow structure (direct, Route-style split, nodal/escrow arrangement via licensed provider) — business/legal + provider |
| D-P2 | Quote expiry duration |
| D-P3 | KYC provider, verification method, thresholds |
| D-P4 | Withdrawal fees/deductions; auto-approval policy |
| D-P5 | Refund eligibility policy; who bears payment charges |
| D-P6 | Chargeback handling (accounting + campaign effect) |
| D-P7 | Invoice issuer and tax treatment |
| D-P8 | Strong-authentication trigger conditions for withdrawals ("when required", MS §26) |
