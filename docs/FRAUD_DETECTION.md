# CLIPX — Fraud Detection and Trust Engine

**Status:** Phase 1 planning document.
**Phase mapping (D-003):** foundations (signals, assessments, scoring, automatic holds) in **EP Phase 3**; operations (admin fraud workspace, review queues, disputes/appeals, hold release/resolve, admin approvals) in **EP Phase 4**.
**Sources:** MS §11 (risk reviewer role, maker-checker), §19, §20, §21, §26, §27, §28, §29, §38, §40, §41, §43, §44, §45, §47.
**Requirements:** REQ-28.01–28.06, REQ-27.04, REQ-09.D04, REQ-26.05, REQ-21.05, REQ-47.03, REQ-47.04 ("Fraud appeals").

---

## 1. Principles (MS §28)
- Explainable risk assessment: every score lists the signals, evidence sources and weights that produced it.
- No single unusual signal proves fraud.
- The score is **not** a fraud probability until validated against appropriate data; UI and API must not label it as such.
- Store a separate **confidence** and **evidence-availability** assessment (e.g. metrics unavailable ≠ low risk; MS §21 "missing data cannot become invented data").
- Do not build invasive tracking or collect unrelated personal data (REQ-28.06, MS §45 data minimisation).
- Creators get meaningful reasons for rejections/holds without exposing detection rules that would enable abuse.
- Automated checks assist reviewers and are never presented as infallible (MS §20).

## 2. Signals (MS §28, REQ-28.01)

| # | Signal (MS §28) | Data source | Earliest phase |
|---|---|---|---|
| S1 | Abnormal view growth | `submission_metric_snapshots` time series | 3 |
| S2 | Sudden view spikes | snapshots (velocity) | 3 |
| S3 | Unexpected engagement patterns (views vs likes/comments/shares) | snapshots | 3 |
| S4 | Account history | `social_accounts`, `social_sync_history`, prior submissions | 3 |
| S5 | Repeated content submissions | canonical content ID uniqueness, `submission_validation_results` | 3 |
| S6 | Content ownership mismatch | ownership verification (MS §19) | 3 |
| S7 | Geographic eligibility mismatch | only from authorized platform analytics where available | 3 |
| S8 | Removed views | snapshot decreases / platform-invalidated views (MS §21) | 3 |
| S9 | Suspicious campaign behavior | campaign/brand activity (e.g. self-dealing patterns) | 3 |
| S10 | Multiple accounts sharing payout destinations | `payout_accounts` (hashed comparison) | 4 (payout accounts exist then) |
| S11 | Repeated invalid submissions | `submission_status_history` | 3 |
| S12 | Historical confirmed fraud | resolved `fraud_cases` | 3 (data from 4) |

Exact detection thresholds per signal (what counts as "abnormal" or a "spike"): **Not specified — decision needed**; must be configurable and versioned (MS §43 "fraud thresholds").

## 3. Scoring model (PROPOSED structure, MS-defined bands)

```text
fraud_signals:     (subject, signal_code, value, evidence_ref, points, rule_version, observed_at)
fraud_assessments: (subject, score 0–100, level, confidence, evidence_availability, signal_ids[], rule_version, assessed_at)
score = clamp(Σ points of active signals, 0, 100)          -- weights per signal: Not specified — decision needed
```

Risk levels (MS §28, configurable initial rules):

| Score | Level | Action (MS §28) |
|---|---|---|
| 0–29 | Low | Normal review |
| 30–59 | Medium | Warning; additional verification if required |
| 60–100 | High | Financial hold; manual investigation; recorded decision |

- Assessments are immutable records; re-assessment creates a new row (keeps audit trail).
- Rule versions are pinned on every assessment so decisions remain explainable after threshold changes (MS §43 "version financial configurations").
- Computed by queue `fraud-assessment` (MS §40), triggered on submission (MS §19 "queue fraud analysis"), on new metric snapshots, and before settlement close / hold release.
- Subjects: submission (primary, `submissions.risk_assessment_id`), creator, campaign, payout account.

## 4. Holds (MS §27, §26, §38)

- High risk → automatic `payout_holds` row with explicit reason code and ledger E6 move to `CREATOR_HELD` (FINANCIAL_LEDGER.md §4).
- Hold reasons (PROPOSED codes): `POST_SETTLEMENT_HOLD`, `FRAUD_REVIEW`, `DISPUTE_OPEN`, `VERIFICATION_REQUIRED`, `KYC_REQUIRED`, `BRAND_PAYMENT_DISPUTED`, `MANUAL_ADMIN`.
- A hold is **not** released because a timer expired while a fraud investigation, dispute or required verification remains unresolved (MS §27, REQ-27.04).
- Withdrawals blocked during an active financial hold → `PAYOUT_ON_HOLD` (MS §26, §39).
- Admin: `GET /admin/payout-holds`, `POST /admin/payout-holds/:id/release`, `/resolve` with recorded reason and permission checks (MS §38). Independent approval for configured high-risk financial operations (MS §38, §11 maker-checker).
- Content approval and earnings are separate: a submission may be approved while its earnings remain under investigation (MS §20).
- Notifications: "Fraud hold", "Hold resolved" (MS §41).

## 5. Review queues and cases

| Queue / object | Contents | API (MS §38) |
|---|---|---|
| `fraud_cases` | Opened for high-risk assessments or manual flags ("Flag for investigation", MS §20) | `GET /admin/fraud-cases`, `GET /:id`, `POST /:id/assign`, `POST /:id/resolve` |
| `fraud_reviews` | Reviewer notes and decisions per case | (within case) |
| Payout holds | Holds awaiting release/resolve | `/admin/payout-holds…` |
| Disputes | Creator disputes of rejection or hold | `/admin/disputes` (REQ-09.D04) |

Admin fraud workspace displays (MS §28, REQ-28.04): submission details, metric history, risk signals, risk score, evidence sources, related accounts, previous investigations, review notes, hold reason, resolution actions, appeal history.

Resolution outcomes (PROPOSED): `CLEARED` (release hold → E7), `CONFIRMED_FRAUD` (invalidate submission, compensating reversal of unpaid earnings via authorized correction), `PARTIAL` (reverse invalid portion only), `NEEDS_MORE_INFO`. Every outcome records reviewer, reason, evidence, timestamp (audit log). Reviewer role: "Risk reviewer" (MS §11); a moderator cannot transfer money (MS §11).

SLA / case priority rules: **Not specified — decision needed**.

## 6. Disputes and appeals (MS §28, §36, §44)
- Creators can dispute a rejection or hold (MS §28): `POST /submissions/:id/appeals`, `GET /submissions/:id/appeals` (MS §36); stored in `disputes`.
- Creator-facing response gives a meaningful reason category, not detection-rule details.
- Appeal history is shown in the fraud workspace. Support system dispute management and complaint escalation (MS §44) link to the same records.
- Brand payment disputes (chargebacks) → risk workflow and financial reconciliation (MS §47; PAYMENT_FLOWS.md §9).
- Appeal limits, deadlines and second-level review: **Not specified — decision needed**.

## 7. Phase mapping
| Phase | Delivers |
|---|---|
| 1 | This document; `audit_logs`, `feature_flags`, `platform_settings` (fraud threshold settings versioned) foundations; permission for "Risk reviewer" role. |
| 3 | `fraud_signals`, `fraud_assessments`; signals S1–S9, S11, S12; scoring + levels; automatic hold creation on high risk; settlement/hold-release checks; unit + property tests (determinism, explainability). |
| 4 | Fraud workspace UI, `fraud_cases`/`fraud_reviews`, assignment, resolution, disputes/appeals, S10 payout-destination sharing, admin approvals, fraud-loss reporting (MS §42). |

## 8. Tests
- Unit: each signal deterministic for fixed inputs; score = sum of signals, clamped; band boundaries 29/30, 59/60.
- Integration: high-risk submission → hold posted once (idempotent); hold not released on timer while case open; release after resolution posts E7 once.
- E2E (Phase 4): creator appeal → admin resolves → creator notified (MS §47 "Fraud appeals").
- Privacy: no fields beyond those listed are collected for scoring (review checklist).

## 9. Open decisions
| ID | Question |
|---|---|
| D-F1 | Per-signal thresholds and point weights |
| D-F2 | Whether medium risk triggers any automatic hold |
| D-F3 | Case SLA, priority, assignment rules |
| D-F4 | Appeal deadlines, limits, escalation |
| D-F5 | Sources allowed for geographic eligibility (S7) given platform data availability |
