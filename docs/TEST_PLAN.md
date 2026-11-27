# CLIPX — Test Plan

**Status:** Phase 1 planning document. Applies to all phases.
**Sources:** MS §7 (breakpoints, browsers, WCAG 2.2 AA), §45, §47, §48, §49, §52, §55; EP §8.
**Requirements:** REQ-47.01–47.06, REQ-48.01–48.02, REQ-49.03, REQ-52.01–52.03, REQ-55.01–55.03, REQ-45.01, REQ-45.05, REQ-39.02.

Reporting rule (EP §8, MS §55): record what was actually run, what passed, what failed and what is blocked. Never invent results; never suppress a failing test to close a phase; coverage percentage alone is not evidence of correctness (MS §47).

---

## 1. Tooling (MS §47, REQ-47.01)
| Layer | Tool | Notes |
|---|---|---|
| Unit | Vitest (MS §47 "Vitest or Jest") | Pure packages: money, reward-engine, fraud-engine, contracts, auth helpers |
| API integration | Supertest + Vitest | Against real PostgreSQL |
| Real DB | PostgreSQL — CI: service container / Testcontainers; local: embedded-postgres (see DEPLOYMENT.md §5) | Not mocks for financial logic (MS §47) |
| Property-based | fast-check (PROPOSED library) | Financial invariants |
| E2E + visual | Playwright (screenshots, visual regression) | MS §52 |
| Accessibility | Playwright + axe-core (PROPOSED) + manual keyboard/screen-reader checks | Target WCAG 2.2 AA (MS §7) |
| Load | k6 (MS §47) | Phase 4 |
| Security | Dependency scanning, secret scanning, targeted security tests (MS §45) | |

Directories (ARCHITECTURE.md): `tests/{unit,integration,e2e,security,financial,load}/` plus package-local unit tests.

## 2. Test levels

### 2.1 Unit
Money utilities (paise, BigInt JSON strings, INR lakh/crore formatting — REQ-46.01), config/env validation, password hashing wrapper, permission evaluation, error-code mapping (MS §39), reward calculators, fee/rounding, largest-remainder, fraud scoring.

### 2.2 Integration (real PostgreSQL)
Migrations apply cleanly on an empty DB; constraints (FKs, unique keys, positive amounts, valid currency, delete restrictions — MS §29); idempotency framework (same key/same payload → same result; different payload → `IDEMPOTENCY_CONFLICT`); tenant isolation and object-level authorization; ledger immutability triggers; concurrency (parallel transactions racing for the same budget/balance).

### 2.3 End-to-end (Playwright)
User journeys per phase; MS §48 acceptance scenario (§6 below) in Phase 4; sandbox adapters only (MS §51).

### 2.4 Security (MS §45, REQ-45.01)
Per threat: SQLi, XSS, CSRF, broken access control/IDOR (cross-tenant requests return 403/404), mass assignment (unknown fields rejected by Zod), SSRF (URL allowlist), open redirect, credential stuffing/brute force (rate limits), OAuth callback (state/PKCE), session fixation, token theft (cookie flags), webhook replay (signature + event-ID dedupe), financial races, malicious uploads (MIME/signature/size), tenant leaks, API abuse. Log-redaction test: passwords, tokens, full bank/ID numbers never appear in logs (REQ-45.05).

### 2.5 Mandatory financial tests (MS §47, REQ-47.03)
| ID | Scenario | Expected | Phase |
|---|---|---|---|
| FT-01 | Same payment webhook arrives twice | Funding recorded once | 4 |
| FT-02 | Duplicate withdrawal request | One reservation | 4 |
| FT-03 | Same payout job executes twice | One payout instruction | 4 |
| FT-04 | Two withdrawals compete for insufficient funds | No overspending | 4 |
| FT-05 | Two submissions compete for final campaign funds | Valid deterministic allocation | 3 |
| FT-06 | Campaign budget exhausted | No additional commitments | 3 |
| FT-07 | CPM cap reached | No reward above cap | 3 |
| FT-08 | View count decreases | Correction workflow, no duplicate payout | 3 |
| FT-09 | Settlement round executes twice | No duplicate earnings | 3 |
| FT-10 | Provider response times out | Reconcile before retrying | 4 |
| FT-11 | Payout definitively fails | Reserved funds safely released | 4 |
| FT-12 | Duplicate payment refund | One valid refund | 4 |
| FT-13 | Pool produces fractional paise | Deterministic exact distribution | 3 |
| FT-14 | Campaign fee changes mid-cycle | Existing rule version preserved | 3 |
| FT-15 | Brand payment is disputed | Risk workflow and financial reconciliation | 4 |
| FT-16 | Manual ledger adjustment | Authorized balanced compensating journal | 3 |

All run against real PostgreSQL with concurrent workers where the scenario involves races.

### 2.6 Property-based financial tests (MS §47, REQ-47.05) — Phase 3
P1 every posted journal balances · P2 no allocation exceeds available budget · P3 caps never exceeded · P4 retries do not duplicate financial effects · P5 increasing valid cumulative views never reduce cumulative entitlement before authorized corrections · P6 pool distributions conserve money · P7 withdrawal reservations cannot exceed available earnings · P8 financial totals reconcile after reversals · P9 fee calculations preserve approved rule versions. Generators include invalid scenarios (negative, overflow-sized, out-of-order events).

### 2.7 Additional functional tests (MS §47, REQ-47.04)
| Test | Phase | Test | Phase |
|---|---|---|---|
| Signup and login | 1 | Campaign pause and resume | 2 |
| Email verification | 1 | Public / private / application-only campaigns | 2 |
| Password recovery | 1 | Creator eligibility | 2 |
| Session revocation | 1 | Duplicate joining | 2 |
| Account suspension | 1 | Duplicate submission | 3 |
| Workspace switching | 1 | Submission deadline boundaries | 3 |
| Tenant isolation | 1 | Invalid video ownership | 3 |
| OAuth token expiration | 3 (Google sign-in parts 1) | Content deletion | 3 |
| Social ownership verification | 3 | Conflicting submission reviews | 3 |
| Campaign creation | 2 | Notification deduplication | 2 |
| Draft recovery | 2 | Refund eligibility | 4 |
| Invalid campaign settings | 2 | Fraud appeals | 4 |
| Campaign scheduling | 2 | Mobile navigation | 1 |
| Keyboard accessibility | 1 | Error and empty states | 1 |
| Browser compatibility | 1 | | |

"Phase 1" for auth items means foundations only, to the extent implemented (EP §4).

### 2.8 Visual / responsive (MS §7, §52, D-006)
- Mandatory viewports: **320, 375, 390, 480, 768, 1024, 1280, 1440, 1920** px widths. Viewport heights: **Not specified — decision needed** (PROPOSED: 800 for ≤480, 1024 for 768, 900 for ≥1024).
- Per page and viewport: Playwright screenshot baseline + diff; assert no horizontal overflow (`scrollWidth ≤ clientWidth`); no overlapping interactive elements; light and dark themes (D-007).
- Browsers (MS §7): Chromium, Firefox, WebKit in Playwright; Edge = Chromium channel; real Android/iOS checks are manual (record as such).
- MS §52 per-page checklist and prohibited-defects list (14 items) run as a review checklist plus automated checks where possible (broken links crawler, duplicate-submit guard, placeholder-text scan, destructive actions need confirmation).
- Visual diff threshold: **Not specified — decision needed**.

### 2.9 Accessibility (MS §7)
WCAG 2.2 AA target: axe scan per page (zero serious/critical violations), keyboard-only navigation of every flow, visible focus, accessible dialogs, screen-reader labels, contrast in both themes, reduced-motion respected, 44px touch targets (DS). Manual screen-reader pass recorded per release.

### 2.10 Performance / load (MS §49) — Phase 4
Lighthouse/Web Vitals on public pages: LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 (p75 mobile). k6: API reads p95 < 300 ms under a **documented representative load** (load profile **Not specified — decision needed**). Measured, never invented.

## 3. Coverage targets
"Very high coverage" for financial engine, reward engine and authorization (MS §47). Numeric threshold: **Not specified — decision needed** (PROPOSED CI gate: ≥ 95 % line + branch for `financial-engine`, `reward-engine`, auth/permission modules; no global threshold).

## 4. Phase 1 test scope
| Area | Tests |
|---|---|
| Repo tooling | lint, type-check, build for all workspaces |
| Money/format utils | unit (paise ↔ string, INR formatting) |
| Config | env schema rejects missing/invalid vars; live provider credentials rejected outside production |
| DB foundation | migrations apply on real Postgres (embedded locally, container in CI); constraints on Phase 1 tables |
| Auth foundation | hashing, session/refresh rotation, revocation, CSRF, rate limit, suspension (as implemented) |
| Authorization | RBAC + org scoping, tenant isolation, workspace switching |
| Idempotency/outbox/audit | framework unit + integration (REQ-39.02) |
| Health | `/health/live`, `/health/ready` (REQ-50.03) |
| Public site + shells | Playwright smoke, navigation, 9 viewports visual baselines, axe, keyboard nav, mobile nav, error/empty states |
| Not in Phase 1 | financial tests FT-*, property tests, payment/payout/social integrations, load tests |

## 5. Environments for tests
Isolated DB per test run (schema or database per worker). Sandbox adapters with deterministic seeds; simulated data visibly labelled (MS §51). No test may reach real provider endpoints with live credentials.

## 6. End-to-end acceptance scenario (MS §48, REQ-48.01) — Phase 4
Configuration: reward budget ₹50,000 (5,000,000 paise) · brand fee 10 % · creator fee 5 % · CPM ₹100 / 1,000 eligible views · per-video cap ₹10,000 · **simulated tax configuration explicitly designated for testing**.

- [ ] Create a brand account
- [ ] Verify email
- [ ] Create organization
- [ ] Create CPM campaign
- [ ] Generate pricing quote (reward 5,000,000 + brand fee 500,000 + simulated tax)
- [ ] Create sandbox payment order
- [ ] Simulate valid signed provider confirmation
- [ ] Verify payment and ledger (E1 posted once; unallocated = 5,000,000)
- [ ] Publish campaign
- [ ] Create creator account
- [ ] Connect sandbox or test social account
- [ ] Discover campaign
- [ ] Join campaign
- [ ] Submit valid content
- [ ] Verify content ownership
- [ ] Review and approve
- [ ] Ingest an eligible metric snapshot of 125,000 views
- [ ] Calculate capped gross reward of ₹10,000 (1,000,000 paise)
- [ ] Calculate creator fee of ₹500 (50,000 paise)
- [ ] Calculate creator earnings of ₹9,500 (950,000 paise) before additional deductions
- [ ] Close settlement round
- [ ] Apply configured hold
- [ ] Release hold when eligible
- [ ] Confirm available balance (950,000 paise, given zero simulated deductions — see note)
- [ ] Request ₹5,000 withdrawal (500,000 paise)
- [ ] Approve withdrawal where required
- [ ] Simulate verified successful payout
- [ ] Confirm remaining available balance of ₹4,500 (450,000 paise)
- [ ] Confirm remaining campaign reward capacity of ₹40,000 (4,000,000 paise)
- [ ] Run full ledger reconciliation (no differences)
- [ ] Replay all relevant payment and payout events
- [ ] Confirm balances and financial records remain unchanged

Pass condition: frontend displays, API responses, database records and ledger agree (MS §48). Repeat equivalent scenarios for fixed post, retainer and pool (REQ-48.02).

**Note (gap):** ₹9,500 − ₹5,000 = ₹4,500 holds only if the simulated tax profile withholds nothing and the withdrawal carries no fee/deduction. MS §48 is silent; the test profile must be defined accordingly — decision needed.

## 7. Definition of done (MS §55, EP §8)
A feature is done only if: UI implemented · API implemented · DB persistence · business logic correct per documented rules · authorization enforced · input validation · error handling · loading states · empty states · audit logging where required · relevant tests pass · works across supported screen sizes · documentation updated · external dependencies identified (and, per EP §8, accessibility checked and limitations recorded).

Production payment features additionally: verified provider integration · approved commercial use · reconciliation · idempotency · appropriate transaction boundaries · concurrent-operation safety · failure recovery · auditability · approved financial and regulatory arrangements.

Never claim zero bugs or full security without evidence (REQ-55.03).

## 8. Open decisions
| ID | Question |
|---|---|
| D-T1 | Viewport heights and visual-diff threshold |
| D-T2 | Numeric coverage gates |
| D-T3 | Load profile ("documented representative load") |
| D-T4 | Simulated tax/withdrawal-fee profile for MS §48 (must yield ₹4,500) |
| D-T5 | Testcontainers locally impossible (no Docker) — accept embedded-postgres locally + containers in CI |
