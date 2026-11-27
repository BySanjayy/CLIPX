# CLIPX - Product Requirements Document (PRD)

**Status:** Phase 1 planning document (REQ-03.03). Nothing described here is implemented yet.
**Date:** 2026-11-27
**Sources:** `docs/MASTER_SPECIFICATION.md` (cited `MS §N`), embedded design spec (cited `DS §N`, PDF numbering per D-002), `docs/DECISIONS.md` (`D-0xx`), `docs/MASTER_EXECUTION_PROMPT.md` (`EP §N`), requirement IDs from `docs/FEATURE_MATRIX.md` (`REQ-xx.yy`).
**Rule:** this PRD summarises the spec; it adds no facts, numbers, customers or statistics. Where the spec is silent the text says "Not specified - decision needed".

---

## 1. Vision

CLIPX (parent company LIMAT, primary market India, currency INR) is a performance-based content marketplace (MS header, MS §4). Brands fund campaigns and set content requirements; creators discover campaigns, publish content through their own social accounts and submit links; CLIPX verifies ownership, checks eligibility, tracks performance, calculates rewards and facilitates approved payouts (MS §4).

Core loop every component must support (MS §4, REQ-04.02):

```text
Brand creates campaign -> Brand funds campaign -> Creator discovers campaign -> Creator joins
-> Creator creates content -> Creator publishes -> Creator submits link -> Content verified
-> Brand reviews -> Performance tracked -> Rewards accrue -> Rewards settle -> Creator withdraws
```

It must be a real, functional marketplace (persistent DB, backend, auth, workers, accounting, real integrations), not a prototype (MS §1, REQ-01.01), with an original premium fintech identity (MS §7, REQ-07.01).

## 2. Personas

Persona descriptions are limited to what the spec states. Demographics, sizes and volumes are **Not specified - decision needed**.

| Persona | Spec basis | Primary goals (from spec) | Main surfaces | Roles (MS §11) |
|---|---|---|---|---|
| Brand | MS §4, §14, §15 | Fund campaigns, define requirements, review submissions, see budget/fee/effective-CPM reporting, protection from fraudulent engagement | `/brand/*` | Brand owner, administrator, moderator, analyst, member |
| Agency | MS §4, §44, §34 | Manage campaigns for multiple clients, client invitations, cross-campaign analytics, client reports, team permissions, verified-agency fee | `/agency/*` | Agency owner, agency manager |
| Clipper / editor | MS §4, §15 step 2 (Clipping) | Find clipping campaigns, submit clips from own accounts, earn on verified views | `/creator/*` | Creator |
| Influencer / UGC creator | MS §4, §15 step 2 (UGC, sponsored original, sound, logo) | Join or apply to campaigns, publish original/UGC content, track earnings, withdraw to bank/UPI | `/creator/*` | Creator |
| Marketing professional | MS §4 (listed participant type) | Not specified beyond being a participant type - decision needed (treat as brand/agency member?) | `/brand/*` or `/agency/*` | Brand or agency roles |
| Admin / operations (LIMAT) | MS §11, §28, §43 | Moderate campaigns and submissions, run fraud/KYC/withdrawal/refund reviews, reconcile ledger, configure fees and flags, keep audit trail | `/admin/*` | Support agent, finance administrator, risk reviewer, platform administrator, super administrator |
| Guest | MS §11 | Browse public site and Discover without an account | Public routes | Guest |

One user may hold several roles and memberships; a creator who becomes a brand customer keeps one account and switches workspace (MS §11, REQ-11.02, REQ-11.03).

## 3. Product objectives (MS §4, REQ-04.03)

| # | Objective | Measurable target in spec? |
|---|---|---|
| O1 | Make campaign creation effortless | No - decision needed |
| O2 | Make earning opportunities transparent | No - decision needed |
| O3 | Reduce barriers for new creators (no KYC/bank to browse, MS §12) | No - decision needed |
| O4 | Protect brands from fraudulent engagement | No - decision needed |
| O5 | Make financial accounting auditable | Qualitative invariants only (MS §23, §24) |
| O6 | Reduce manual administrative workload | No - decision needed |
| O7 | Provide reliable performance analytics | Formulas defined (MS §42); no target |
| O8 | Support long-term scalability | Scalability plan required for 1k/10k/100k/1M creators (MS §49); no claim without load test |
| O9 | Premium experience for Indian and eventually international customers | Performance targets (MS §49) |

Priority order when goals conflict (MS §56, REQ-56.03): financial correctness > security > reliable business logic > complete functionality > UX > performance > scalability > maintainability.

## 4. Scope per execution phase (D-003, EP §4)

| Phase | Scope (summary) | Key REQ ranges | Gate |
|---|---|---|---|
| **1 - Foundation** | Planning docs (this set); monorepo; DB foundation + reviewed migrations; auth + authz foundations; users/orgs/roles; shared contracts; design system + Storybook; public marketing website; application shells (creator/brand/agency/admin) with placeholders and feature-gated routes; responsive nav/layouts; CI; safe seed | REQ-03.*, 05.01-05.08, 05.13, 06.*, 07.*, 08.* (most), 09.P (marketing), 09.A01-A05/A07, 10.01-10.04, 11.01-11.12, 29.01-29.02, 30.*, 31.*, 34.01-34.03, 38.01, 38.09, 39.*, 40.01, 40.03, 43.02, 46.01, 46.05-46.06, 47.01, 50.01, 50.03, 51.01, 51.04, 52.02, 54.02, DS.01-03, DS.09-10 | EP §4 Phase 1 criteria + user approval (EP §5) |
| **2 - Marketplace** | Discover, campaign details, campaign builder, campaign state machine, joining, applications, private invites, bookmarks, creator + brand dashboards (non-financial values), onboarding, profiles, notifications, agencies, referrals, leaderboards, premium placements, support (money-moving parts FEATURE_GATED per D-003) | REQ-09.P02/P03/P11/P15, 09.A06, 09.C01-C04, C11-C15, 09.B01-B02, B05, B08, B13, 09.G01-G02, G04, 09.D03, D11, 10.05-10.13, 12.*, 13.03-13.04, 14.02-14.04, 15.*, 16.01-16.04, 16.08, 17.*, 32.01-32.03, 34.04-34.05, 35.*, 36.01, 41.*, 44.01, 44.04-44.08, 44.10 | EP §4 Phase 2 criteria + approval |
| **3 - Integrations / tracking / rewards / ledger** | Social adapters (YouTube; Instagram where approved; sandbox adapter), submission pipeline, ownership verification, review workspace, metric snapshots, workers, CPM / fixed-post / retainer / pool engines, budgets, double-entry ledger, settlement rounds, reconciliation, fraud signal foundations, analytics on real data | REQ-09.C05-C08, C10, 09.B03-B04, B07, B09, 09.D07, D10, 12.03, 13.01-13.02, 14.01, 16.05-16.06, 18.*, 19.*, 20.01-20.05, 20.07, 21.*, 22.*, 23.*, 24.*, 27.*, 28.01-28.03, 33.*, 36.02-36.04, 36.06, 37.04, 42.01-42.02, 43.03, 47.02-47.06 | EP §4 Phase 3 criteria + approval |
| **4 - Payments / production** | Funding + sandbox checkout + verified webhooks, wallet, KYC, payouts (bank/UPI), refunds, receipts/invoices, fraud ops, holds, disputes, maker-checker admin approvals, revenue dashboard, monitoring/alerting, hardening, load/security/a11y testing, deployment, backup/restore, final audit | REQ-05.06, 05.09-05.12, 09.C09, C17-C18, 09.B06, B10-B11, 09.G03, 09.D01, D04-D06, D08, D13, 09.P19, 11.13, 16.07, 20.06, 25.*, 26.*, 28.04-28.05, 32.04-32.05, 35.05, 36.05, 37.*, 38.03-38.07, 42.03, 43.01, 44.09, 45.04, 46.02-46.04, 48.*, 49.03-49.04, 50.02, 50.04-50.05, 53.02, 54.01, 55.02 | EP §4 Phase 4 criteria; production real money stays disabled until provider, legal, accounting approvals (D-013, MS §25, §46) |
| Cross-cutting (X) | Applies every phase: DoD, security, authz on every lookup, a11y, no fake data, no dummy buttons | REQ-01.*, 03.18, 04.*, 07.09-07.10, 08.17, 09.X01, 10.03, 11.14, 12.06, 13.05, 18.09, 28.06, 29.09-29.10, 30.02, 34.06, 38.10, 45.01-45.02, 49.01, 51.02, 52.01, 52.03, 53.01, 55.01, 55.03, 56.* | - |

Phase 1 explicitly does **not** deliver working marketplace, submission, reward or payment features; their routes exist only as shells that are hidden or explicitly feature-gated (MS §9, REQ-09.X01). See `SITEMAP.md`.

## 5. Functional requirement summary by area

Each row summarises the spec; full rows live in `FEATURE_MATRIX.md`.

### 5.1 Identity, auth, permissions (MS §11, §31) - Phase 1 foundation
- Roles: guest, creator, 5 brand roles, 2 agency roles, support, finance admin, risk reviewer, platform admin, super admin (REQ-11.01). Multi-role users, workspace switching (REQ-11.02, 11.03).
- Email+password with verification, Google sign-in, phone OTP when provider configured, reset/recovery, refresh rotation, session/device management, 2FA, stronger auth for privileged admins, suspension (REQ-11.04-11.10, 31.01-31.09).
- Argon2id, short-lived access tokens, HttpOnly/Secure/SameSite cookies, CSRF protection (REQ-11.11). Backend-enforced authorization and ownership on every object lookup (REQ-11.12, 11.14). Maker-checker for high-risk finance (REQ-11.13, Phase 4).

### 5.2 Organizations and agencies (MS §34, §44)
- Organizations, members, invitations, brands under an organization (REQ-34.01-34.03, Phase 1). Org dashboards/activity, agency clients and reports (REQ-34.04-34.05, Phase 2). Tenant isolation (REQ-34.06).
- Agency tools: multi-client workspaces, client invites, verification, team permissions (REQ-44.01), fee tiers (REQ-44.02, gated until ledger), cross-campaign analytics, directory (REQ-44.03).

### 5.3 Public website (MS §9, §10)
- 27 public routes (REQ-09.P01-P20). Homepage sections per MS §10.1 (REQ-10.01, 10.02); suggested hero copy "Turn content into income." with CTAs "Explore campaigns" / "Launch a campaign".
- No invented logos, payout statistics, testimonials, partnerships or earnings; demonstration data must be labelled (REQ-10.03).

### 5.4 Discover and campaign details (MS §10.2-10.4, §35)
- Search, 8 sorts, 16 admin-configurable categories, filters (category, platform, content type, payout model, min/max budget, joining eligibility), URL-persistent filters, count, pagination or accessible infinite load, skeletons, no-results, reset, mobile drawer (REQ-10.05-10.08).
- Campaign card fields per MS §10.3 computed by backend; never invented (REQ-10.10). Details page fields per MS §10.4, sticky summary, dynamic Join/Apply/Submit action (REQ-10.11-10.13).

### 5.5 Creator onboarding and dashboard (MS §12, §13)
- 5-step onboarding: account, profile, social connect, preferences, dashboard with recommendations (REQ-12.01-12.05). No KYC/bank to browse (REQ-12.06). Adult eligibility per approved policy (REQ-12.07).
- Dashboard: 7 separate financial figures never merged into one spendable balance (REQ-13.01), performance overview (REQ-13.02), sections and date filters (REQ-13.03, 13.04), all from authenticated APIs (REQ-13.05).

### 5.6 Brand dashboard and campaign builder (MS §14-§16)
- Brand metrics and charts, workspace switching, CSV export and printable reports (REQ-14.01-14.04).
- 8-step builder with backend autosave and resume (REQ-15.01-15.09): basic info, content type (7 types), reward model (CPM, fixed per post, retainer, pool), requirements, budget with backend live estimate, scheduling, visibility (public / application-only / private), review and funding. No unfunded publish; immutable rule versions (REQ-15.10).
- Campaign states DRAFT -> PENDING_REVIEW -> APPROVED -> FUNDING_REQUIRED -> SCHEDULED -> ACTIVE <-> PAUSED -> SUBMISSIONS_CLOSED -> SETTLING -> COMPLETED -> ARCHIVED, plus REJECTED, CANCELLED, SUSPENDED; server-enforced, audited (REQ-16.01-16.08).

### 5.7 Joining and applications (MS §17, §36)
- Instant join with 8 validations (REQ-17.01); applications with message/portfolio/account/experience/questions and states PENDING/ACCEPTED/DECLINED/WITHDRAWN/EXPIRED (REQ-17.02, 17.03); brand applicant review (REQ-17.04); private campaigns via expiring links, never exposed publicly (REQ-17.05).

### 5.8 Social integrations, submission, review, tracking (MS §18-§21) - Phase 3
- Adapter interface; YouTube (Google OAuth, Data/Analytics APIs); Instagram via official Meta APIs; TikTok/Facebook/X disabled; TikTok not enabled for India without verification (REQ-18.01-18.04). Never fabricate metrics; unavailable is not zero (REQ-18.07). Controlled manual verification path (REQ-18.08). No scraping (REQ-18.09).
- Submission pipeline with domain allowlist, default 30-minute window after publication (configurable), duplicate detection, DB uniqueness (REQ-19.01-19.06).
- Review workspace and actions; separate content-review, earnings and withdrawal state machines (REQ-20.01-20.07).
- Durable metric snapshots with defined fields and quota-aware scheduling (REQ-21.01-21.05).

### 5.9 Rewards, budget, ledger, settlement (MS §22-§24, §27) - Phase 3
- Deterministic, versioned engines in integer paise (REQ-22.01, D-012): CPM (REQ-22.02-22.04), fixed per post (22.05), retainer (22.06), pool with largest-remainder conservation (22.07).
- Commercial defaults are test-only and configurable (REQ-23.02, D-013): min campaign budget INR 5,000; min withdrawal INR 100; brand fee 10%; creator fee 5%; verified agency fee 8%; submission window 30 min; CPM tracking 30 days; settlement period 7 days; post-settlement hold 3 days (MS §23).
- Budget invariant: confirmed net reward funding = unallocated + reserved + allocated (REQ-23.06). Immutable double-entry ledger, balances are projections (REQ-24.01-24.06). Idempotent settlement rounds; holds not released on timer while investigations are open (REQ-27.01-27.04).

### 5.10 Payments, wallet, withdrawals (MS §25, §26) - Phase 4
- Provider abstraction; quote -> order -> checkout -> verified signed webhook -> ledger -> publish eligibility (REQ-25.01-25.05). Frontend success never trusted (REQ-25.03). No unlicensed custody; wallet is an accounting record (REQ-25.06).
- Distinct wallet balances; Indian bank + UPI; masked data; withdrawal workflow with transactional reserve; no auto re-issue on timeout; cooling period on destination change (REQ-26.01-26.06).

### 5.11 Fraud and trust (MS §28)
- Explainable signals, configurable risk bands 0-29 / 30-59 / 60-100, not labelled as probability (REQ-28.01-28.03, Phase 3). Admin fraud workspace and creator disputes (REQ-28.04-28.05, Phase 4). No invasive tracking (REQ-28.06).

### 5.12 Notifications, analytics, admin (MS §41-§43)
- In-app + email (+ optional SMS for security) notifications, 24 types, preferences (REQ-41.*).
- Explicit formulas: approval rate, reward utilization, effective CPM (state fee inclusion; null on zero denominator) (REQ-42.01); creator and admin metrics; GMV is not revenue is not profit (REQ-42.02, 42.03).
- Admin dashboard (13 metrics), 15 configurable settings, versioned prospective financial config with impact preview (REQ-43.01-43.03).

### 5.13 Extended features (MS §44) - Phase 2, money parts gated
- Creator growth: public profiles, portfolio, bookmarks, recommendations, opt-in leaderboard, achievements, referral links (rewards need eligibility, anti-abuse, payout rules, budget backing), education, community integration (REQ-44.04-44.07).
- Brand growth: featured placement, verified program, duplication, templates, saved lists, private invites, advanced reports (REQ-44.08); managed services and subscription tiers feature-gated (REQ-44.09).
- Support: help center, FAQs, tickets, history, attachments, internal notes, escalation, disputes, copyright reporting (REQ-44.10).

### 5.14 India-specific (MS §46)
- INR, UPI, Indian bank transfer, lakh/crore formatting, Indian phone numbers, Asia/Kolkata display (REQ-46.01). GST-compatible billing, TDS, configurable tax engine with nothing hardcoded (REQ-46.02). PAN/KYC (REQ-46.03). Advertising disclosures, content rights, data protection (REQ-46.04). Tamil and Hindi later, i18n-ready (REQ-46.06).

### 5.15 Design and UI quality (MS §7, §8, §52)
- See `DESIGN_SYSTEM.md`. WCAG 2.2 AA (REQ-07.10); 9 test viewports (REQ-07.08, D-006); component states (REQ-08.16); no button without action or explained unavailable state (REQ-08.17); 14 prohibited UI defects (REQ-52.03).

## 6. Non-goals

Stated or directly implied by the spec:

| Non-goal | Source |
|---|---|
| A prototype, static dashboard, landing-page-only app or frontend demo | MS §1 |
| Microservices in the initial architecture | MS §5 |
| A frontend payout/reward engine or client-trusted calculations | MS §6, §56 |
| Holding third-party funds / unlicensed custody / stored-value product | MS §5, §25 |
| Production real-money movement before provider, legal and accounting approvals | MS §25, §46, §53; D-013 |
| Scraping or circumventing platform APIs; fetching arbitrary URLs server-side | MS §18, §19 |
| TikTok, Facebook, X integrations at India launch (adapters only, disabled) | MS §18 |
| Copying or embedding the reference platform's frontend, backend, branding, copy or assets | MS §2, DS §13 |
| Invented customers, logos, testimonials, statistics or earnings shown as real | MS §10.1, §10.3, §52 |
| Invasive tracking or collection of unrelated personal data | MS §28 |
| Claims of legal compliance, zero bugs, full security or million-user readiness without evidence | MS §46, §49, §55 |
| Requiring KYC or bank details merely to browse | MS §12 |

## 7. Success metrics (only those stated in the spec)

| Metric | Target | Source |
|---|---|---|
| Mobile LCP (p75) | <= 2.5 s | MS §49, REQ-49.03 |
| INP (p75) | <= 200 ms | MS §49 |
| CLS | <= 0.1 | MS §49 |
| Internal standard API reads | p95 < 300 ms under documented representative load | MS §49 |
| Third-party outage behaviour | Predictable degradation | MS §49 |
| Accessibility | WCAG 2.2 AA | MS §7 |
| UI quality | Zero occurrences of the 14 prohibited defects | MS §52 |
| Financial correctness | All MS §47 financial scenarios and property invariants pass; MS §48 CPM E2E ends at the stated balances | MS §47, §48 |
| Ledger integrity | Debits = credits on every transaction; zero unreconciled discrepancies blocking money movement | MS §24, §50 |
| Phase acceptance | EP §4 criteria per phase, with recorded test evidence | EP §4, MS §53 |

Analytics the product must *report* (not targets): approval rate, reward utilization, effective CPM (MS §42), creator metrics, admin business metrics.
Business KPI targets (activation, GMV, retention, campaign count, creator count): **Not specified - decision needed.** Measure, do not invent (MS §49).

## 8. Constraints and dependencies

- Stack fixed by MS §5 (Next.js, Express, PostgreSQL/Prisma, Redis/BullMQ, AWS); tooling D-011 (pnpm + Turborepo, Node 22).
- Money is integer paise, decimal strings in JSON (D-012).
- External approvals needed: Google Cloud/YouTube quota, Meta app review, Razorpay (Payments/Route/RazorpayX) or approved alternative, OTP provider, KYC/PAN provider, SES, legal/accounting review (FEATURE_MATRIX Deps column).
- Reference recording and research document are unavailable (D-008); reference-dependent measurements are BLOCKED (see `REFERENCE_ANALYSIS.md`).

## 9. Open questions (decision needed)

| # | Question | Source / impact |
|---|---|---|
| Q1 | Who supplies the creator service, who invoices whom, marketplace tax, withholding (TDS), fee tax, credit notes, registration/reporting obligations | MS §46 (REQ-46.05); blocks Phase 4 production |
| Q2 | Production values for fees, minimums, windows, holds | MS §23, D-013 |
| Q3 | Payment/payout provider and marketplace fund-flow arrangement (custody-free) | MS §5, §25 |
| Q4 | Adult eligibility policy (minimum age, verification method) | MS §12 (REQ-12.07) |
| Q5 | Phone OTP provider; KYC/PAN verification provider | MS §11, §46 |
| Q6 | How campaigns become ACTIVE in Phases 2-3 when real funding arrives only in Phase 4 (sandbox funding adapter vs seeded funded campaigns) | MS §15 step 8, §16 vs D-003 |
| Q7 | How the Phase 2 join check "platform connection" (MS §17) works before social integrations land in Phase 3 | MS §17 vs D-003 |
| Q8 | Is "marketing professional" a distinct persona/role or a brand/agency member | MS §4 vs §11 |
| Q9 | Source of real testimonials, verified brand logos and success stories; until available these homepage sections are hidden or labelled demo | MS §10.1 |
| Q10 | CMS / content source for `/blog`, `/resources`, `/help` | FEATURE_MATRIX REQ-09.P14 |
| Q11 | Community integration platform (DS shows Discord and Whop) | MS §44, DS §8 |
| Q12 | Earnings calculator inputs and disclaimer wording (must be labelled hypothetical) | MS §9, §33 |
| Q13 | Verified brand / verified agency criteria; featured placement and subscription pricing | MS §44 |
| Q14 | Referral reward terms (DS describes a 12-month share; MS requires eligibility, anti-abuse, payout rules, budget backing) | MS §44, DS §8 |
| Q15 | Which international markets and when; when Tamil/Hindi ship | MS §4, §46 |
| Q16 | Business KPI targets | Section 7 |
| Q17 | Typeface choice (Geist vs Inter) and dark-theme palette values | MS §7, D-007; see `DESIGN_SYSTEM.md` |
| Q18 | Will the screen recording / research document be supplied | D-008 |
