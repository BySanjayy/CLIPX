# CLIPX — Compliance Checklist (India-first)

**Status:** Phase 1 planning document. Every item is **OPEN**. This checklist records questions and required approvals; it contains **no legal conclusions**.
> MS §46: "Do not claim legal compliance merely because the software contains these features." "Real-money launch requires approved business registration, banking, provider onboarding and appropriate legal and accounting review."

**Sources:** MS §5 (payment infrastructure), §9 (legal pages), §15/§19 (disclosure requirements), §25, §26, §44, §45, §46, §51, §53 (Phase 8), §55; EP §9; D-013.
**Requirements:** REQ-46.01–46.06, REQ-25.06, REQ-45.04, REQ-55.02, REQ-05.10, REQ-DS.07.
Owner `business/legal` = requires qualified legal, tax or accounting professionals. Owner `engineering` = implementable once the decision is made.

---

## 1. Business structure and fund flow
| ID | Item | Source | Owner | Status |
|---|---|---|---|---|
| C-01 | Approved business registration of the operating entity (LIMAT / CLIPX) | MS §46 | business/legal | OPEN |
| C-02 | Business banking arrangement | MS §46 | business/legal | OPEN |
| C-03 | Confirm the marketplace arrangement and fund flow (who receives brand money, who pays creators, through which licensed provider) | MS §25 | business/legal | OPEN |
| C-04 | Confirm CLIPX does not operate an unlicensed money custody or deposit-taking system under the chosen flow | MS §25 | business/legal | OPEN |
| C-05 | Determine whether the arrangement implicates payment aggregator / payment system regulation (e.g. RBI requirements) and which party holds the licence — question only; spec does not name a regulator | MS §25, EP §9 | business/legal | OPEN |
| C-06 | Provider onboarding and written permission for marketplace collection, settlement (e.g. Route) and third-party payouts (RazorpayX) — API access alone is not authorization | MS §5, §25, EP §9 | business/legal | OPEN |
| C-07 | Wallet balances characterised as accounting records of earnings/obligations, not stored value; UI wording reviewed (no "escrow"/custody wording unless approved) | MS §25, REQ-DS.07 | business/legal + engineering | OPEN |

## 2. Tax (MS §46 "Determine")
| ID | Item | Owner | Status |
|---|---|---|---|
| C-10 | Who supplies the creator service (creator → brand directly, or via CLIPX) | business/legal | OPEN |
| C-11 | Who invoices whom (brand fee, creator service fee, creator rewards) | business/legal | OPEN |
| C-12 | Applicable marketplace tax obligations | business/legal | OPEN |
| C-13 | GST-compatible billing: GST applicability, rates, registration, invoice fields — not hardcoded | business/legal | OPEN |
| C-14 | Whether withholding (TDS) is required, on what, at what point, and reporting duties | business/legal | OPEN |
| C-15 | Fee tax treatment (brand platform fee, creator service fee, agency fee) | business/legal | OPEN |
| C-16 | Refund credit-note requirements | business/legal | OPEN |
| C-17 | Whether registration or reporting obligations apply | business/legal | OPEN |
| C-18 | Configurable tax engine with a labelled simulated test profile; production profile enabled only after C-10–C-17 approval | engineering (D-013) | OPEN |
| C-19 | Invoice-grade records (numbering, immutability, retention) | business/legal + engineering | OPEN |
| C-20 | Chart of accounts and accounting treatment reviewed by a qualified accountant | MS §24 — business/legal | OPEN |

## 3. Identity, KYC and payouts
| ID | Item | Source | Owner | Status |
|---|---|---|---|---|
| C-30 | Appropriate KYC: what is required, for whom, at which threshold/stage | MS §46 | business/legal | OPEN |
| C-31 | PAN verification "when required" — conditions | MS §46, §26 | business/legal | OPEN |
| C-32 | KYC/PAN verification provider selected and contracted | MS §26 | business/legal | OPEN |
| C-33 | Payout methods (Indian bank, UPI) approved by provider | MS §26 | business/legal | OPEN |
| C-34 | Sensitive data protection: encryption, masking, no full numbers in logs, private document storage | MS §26, §45 | engineering | OPEN |

## 4. Advertising, content and marketplace conduct
| ID | Item | Source | Owner | Status |
|---|---|---|---|---|
| C-40 | Indian advertising disclosures: which disclosure rules apply to sponsored creator content (applicability of any code, e.g. ASCI influencer guidelines, to be determined — spec names none) and how campaigns enforce them | MS §46, §15 step 4, §19 | business/legal | OPEN |
| C-41 | Campaign "disclosure requirements" field and creator-facing display | MS §15, §10 | engineering | OPEN |
| C-42 | Creator content rights: licence terms between creator, brand and CLIPX; rights acceptance at campaign publish | MS §46, §15 step 8 | business/legal | OPEN |
| C-43 | Copyright reporting process | MS §44 | business/legal + engineering | OPEN |
| C-44 | Referral rewards: eligibility, anti-abuse, payout rules, budget backing | MS §44 | business/legal | OPEN |
| C-45 | Paid features (premium placement, subscriptions) pricing/terms before activation | MS §44 | business/legal | OPEN |
| C-46 | Social platform terms: API usage, data retention, Meta app review | MS §18 | business/legal | OPEN |

## 5. Data protection
| ID | Item | Source | Owner | Status |
|---|---|---|---|---|
| C-50 | Determine applicable data protection requirements (e.g. India's DPDP Act — applicability and obligations to be confirmed; spec says "applicable data protection requirements") | MS §46 | business/legal | OPEN |
| C-51 | Data minimisation; privacy settings; data export; account deletion requests | MS §45 | engineering | OPEN |
| C-52 | Retention schedules, incl. protected financial record retention periods | MS §45 | business/legal | OPEN |
| C-53 | Consent and notice wording; cookie usage disclosure — Not specified — decision needed | — | business/legal | OPEN |
| C-54 | Grievance / complaint contact and escalation (MS §44 complaint escalation); any statutory grievance officer requirement to be determined | MS §44 | business/legal | OPEN |
| C-55 | Hosting region / cross-border transfer considerations | — (Not specified) | business/legal | OPEN |
| C-56 | No invasive tracking in fraud detection | MS §28 | engineering | OPEN |

## 6. Legal pages (MS §9)
All require professionally drafted content; placeholder text must not ship (MS §52).
| ID | Route | Owner | Status |
|---|---|---|---|
| C-60 | `/legal/terms` | business/legal | OPEN |
| C-61 | `/legal/privacy` | business/legal | OPEN |
| C-62 | `/legal/copyright` | business/legal | OPEN |
| C-63 | `/legal/refund-policy` | business/legal | OPEN |
| C-64 | `/legal/creator-agreement` | business/legal | OPEN |
| C-65 | `/legal/campaign-policy` | business/legal | OPEN |
| C-66 | `/legal/community-guidelines` | business/legal | OPEN |
| C-67 | Versioned acceptance records (which user accepted which version, when) | engineering | OPEN |

## 7. Commercial terms (MS §23, D-013)
| ID | Item | Owner | Status |
|---|---|---|---|
| C-70 | Approve production values: min campaign budget, min withdrawal, brand fee, creator fee, agency fee, submission window, tracking, settlement and hold periods (test defaults only today) | business/legal | OPEN |
| C-71 | Payment-charges policy (who bears provider fees) | business/legal | OPEN |
| C-72 | Refund rules incl. earned vs unearned fees | business/legal | OPEN |
| C-73 | Statement that fee revenue ≠ profit in reports | engineering | OPEN |

## 8. Launch readiness checklist (MS §53 Phase 8, §55, §50, §51)
| ID | Item | Owner | Status |
|---|---|---|---|
| L-01 | All sections 1–7 above closed with recorded approvals (who, when, document reference) | business/legal | OPEN |
| L-02 | End-to-end tests incl. MS §48 scenarios for all four reward models passed (recorded) | engineering | OPEN |
| L-03 | Financial property tests and concurrency tests passed | engineering | OPEN |
| L-04 | Load testing against documented representative load | engineering | OPEN |
| L-05 | Accessibility testing (WCAG 2.2 AA target) | engineering | OPEN |
| L-06 | Security assessment (MS §45 threat list) | engineering | OPEN |
| L-07 | Backup and restore tested | engineering | OPEN |
| L-08 | Production provider validation (payments, payouts, webhooks, reconciliation) | engineering + business/legal | OPEN |
| L-09 | Compliance review completed | business/legal | OPEN |
| L-10 | MS §55 payment DoD: verified provider integration, approved commercial use, reconciliation, idempotency, transaction boundaries, concurrency safety, failure recovery, auditability, approved financial/regulatory arrangements | engineering + business/legal | OPEN |
| L-11 | Monitoring and alerts live (MS §50); incident response documented | engineering | OPEN |
| L-12 | Environments isolated; staging cannot send real payouts (MS §51) | engineering | OPEN |
| L-13 | `payments.real_money` / `payouts.real_money` flags (D-029) plus `REAL_MONEY_ENABLED` enabled only via audited maker-checker action after L-01–L-12 | engineering + business/legal | OPEN |
| L-14 | Known limitations and unresolved dependency report published (MS §54) | engineering | OPEN |
