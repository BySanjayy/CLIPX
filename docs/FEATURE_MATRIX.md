# CLIPX — Feature Traceability Matrix

**Last updated:** 2026-11-27 (initial setup session — inventory only, no code exists)
**Source:** `docs/MASTER_SPECIFICATION.md` (MS §1–§56) + embedded design spec (DS §1–§14, numbering per PDF; see D-002).

## Legend

**Status:** `NOT_STARTED` · `IN_PROGRESS` · `IMPLEMENTED_UNVERIFIED` · `VERIFIED` · `BLOCKED` · `FEATURE_GATED` · `DEFERRED_WITH_REASON`
A row is `VERIFIED` only with recorded test evidence. Code existing or compiling is not enough (EP §7, MS §55).

**Ph (execution phase, per D-003):** 1 Foundation · 2 Marketplace · 3 Integrations/Rewards/Ledger · 4 Payments/Production. `X` = cross-cutting, applies every phase.

**Layers:** FE frontend · BE backend/API · DB database · WK worker · INT external integration · DOC documentation · OPS infra/CI · TST tests.

**Location / Evidence:** filled when work lands. `—` = nothing yet.

Rows can be split into sub-rows (e.g. `REQ-15.05a`) during implementation; never delete a row — mark `DEFERRED_WITH_REASON` instead.

---

## Summary counts

Counted 2026-11-27 after the Phase 1 closure review (statuses re-checked against tests; see PHASE2_READINESS.md). Total rows: **444**.

| Status | Count |
|---|---|
| VERIFIED | 36 |
| IMPLEMENTED_UNVERIFIED | 29 |
| IN_PROGRESS | 40 |
| FEATURE_GATED | 7 |
| DEFERRED_WITH_REASON | 3 |
| BLOCKED | 4 |
| NOT_STARTED | 325 |

> **Corrected checkpoint (2026-11-28).** The closure-review commit `a5284cd` (tag `phase-1`) saved this file without its requirement rows: the summary-table regex in the update script ran with `re.S`, so `(?:\|.*\|\n)+` matched across lines and replaced every row. This version restores the 444 rows from `2a33d95` and applies exactly the 16 row changes that script intended. Nothing else from Phase 2 is included.

Rules: VERIFIED = implemented for its full stated scope with passing automated tests recorded in DEVELOPMENT_PROGRESS. IMPLEMENTED_UNVERIFIED = built or written but not covered by tests or not yet reviewed by the user (all planning docs). IN_PROGRESS = partly built; the Evidence column says what is missing.

Note: "FEATURE_GATED" in a Notes cell means the feature *will be* gated when built; its status stays NOT_STARTED until then.
Some rows bundle a spec list (e.g. REQ-41.02 = 24 notification types, REQ-47.03 = 16 financial tests); they are split into sub-rows (`REQ-41.02a…`) when implemented, never dropped.

Recount at each phase boundary with:
`grep '^| REQ-' docs/FEATURE_MATRIX.md | awk -F'|' '{print $9}' | sort | uniq -c`

---

## §1 Role & responsibility
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-01.01 | MS§1 | Real functional marketplace (persistent DB, backend, auth, workers, accounting, real integrations) — not prototype | X | all | — | — | NOT_STARTED | Governing principle |
| REQ-01.02 | MS§1 | Every feature has business purpose, implementation, validation, error handling, tests | X | all | — | — | NOT_STARTED | Enforced via DoD (REQ-55.*) |

## §2 Reference material analysis
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-02.01 | MS§2 | Frame-by-frame analysis of supplied screen recording | 1 | DOC | recording | — | BLOCKED | Recording not in repo (D-008) |
| REQ-02.02 | MS§2 | Analyze attached technical research document | 1 | DOC | document | — | BLOCKED | Not supplied; DS may be it — ask user |
| REQ-02.03 | MS§2 | Analyze contentrewards.com, /c/discover, help center (public only) | 1 | DOC | web access | — | BLOCKED | Not yet inspected; authenticated screens never claimed |
| REQ-02.04 | MS§2 | Per-page measurements (header, sidebar, containers, type, spacing, grid, cards, radius, shadows, icons, buttons, filters, dropdowns, modals, tabs, hover, loaders, animations, transitions, mobile, flows) | 1 | DOC | REQ-02.01 | docs/REFERENCE_ANALYSIS.md | IN_PROGRESS | DS-derived only (D-008); recording-dependent items BLOCKED there |
| REQ-02.05 | MS§2 | Reference inventory table (timestamp, page, component, interaction, expected behavior, status) | 1 | DOC | REQ-02.01 | docs/REFERENCE_ANALYSIS.md | IN_PROGRESS | Inventory from DS; no timestamps without recording |
| REQ-02.06 | MS§2 | Classify each item: observed / documented / inferred / CLIPX enhancement / external dependency | 1 | DOC | REQ-02.05 | docs/REFERENCE_ANALYSIS.md | IMPLEMENTED_UNVERIFIED | Evidence classes tagged per item |
| REQ-02.07 | MS§2 | Preserve density/navigation/hierarchy; original branding, copy, illustrations, licensed assets only; no scraping/embedding reference | X | FE DOC | — | — | NOT_STARTED | Legal/IP guardrail |
| REQ-02.08 | MS§2 | Record inaccessible materials as limitations | 1 | DOC | — | docs/REFERENCE_ANALYSIS.md, DECISIONS D-008 | IMPLEMENTED_UNVERIFIED | Limitations recorded |

## §3 Development execution rules / planning package
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-03.01 | MS§3 | Follow Analyze→Document→Plan→Architect→Design→Implement→Integrate→Test→Audit→Deploy | X | — | — | — | IN_PROGRESS | |
| REQ-03.02 | MS§3, EP§7 | Recovery/setup docs: DEVELOPMENT_PROGRESS, SESSION_HANDOFF, FEATURE_MATRIX, DECISIONS, ARCHITECTURE | 1 | DOC | — | docs/ | IMPLEMENTED_UNVERIFIED | Maintained every session |
| REQ-03.03 | MS§3 | PRODUCT_REQUIREMENTS.md (PRD) | 1 | DOC | — | docs/ | IMPLEMENTED_UNVERIFIED | Written 2026-11-27 (Phase 1); awaiting user review |
| REQ-03.04 | MS§3 | REFERENCE_ANALYSIS.md | 1 | DOC | REQ-02.* | docs/ | IMPLEMENTED_UNVERIFIED | Written 2026-11-27 (Phase 1); awaiting user review |
| REQ-03.05 | MS§3 | SITEMAP.md | 1 | DOC | — | docs/ | IMPLEMENTED_UNVERIFIED | Written 2026-11-27 (Phase 1); awaiting user review |
| REQ-03.06 | MS§3 | USER_FLOWS.md (journey maps) | 1 | DOC | — | docs/ | IMPLEMENTED_UNVERIFIED | Written 2026-11-27 (Phase 1); awaiting user review |
| REQ-03.07 | MS§3 | UI component inventory + DESIGN_SYSTEM.md | 1 | DOC | D-004 | docs/ | IMPLEMENTED_UNVERIFIED | Written 2026-11-27 (Phase 1); awaiting user review |
| REQ-03.08 | MS§3 | DATABASE_SCHEMA.md incl. ER diagram | 1 | DOC | — | docs/ | IMPLEMENTED_UNVERIFIED | Written 2026-11-27 (Phase 1); awaiting user review |
| REQ-03.09 | MS§3 | API_DESIGN.md (endpoint inventory) + OPENAPI.yaml | 1 | DOC | — | docs/ | IMPLEMENTED_UNVERIFIED | Written 2026-11-27 (Phase 1); awaiting user review |
| REQ-03.10 | MS§3 | PERMISSIONS_MATRIX.md | 1 | DOC | — | docs/ | IMPLEMENTED_UNVERIFIED | Written 2026-11-27 (Phase 1); awaiting user review |
| REQ-03.11 | MS§3 | BUSINESS_RULES.md, STATE_MACHINES.md | 1 | DOC | — | docs/ | IMPLEMENTED_UNVERIFIED | Written 2026-11-27 (Phase 1); awaiting user review |
| REQ-03.12 | MS§3 | FINANCIAL_LEDGER.md, PAYMENT_FLOWS.md (financial architecture) | 1 | DOC | — | docs/ | IMPLEMENTED_UNVERIFIED | Written 2026-11-27 (Phase 1); awaiting user review |
| REQ-03.13 | MS§3 | Background job architecture doc | 1 | DOC | — | docs/ | IMPLEMENTED_UNVERIFIED | Written 2026-11-27 (Phase 1); awaiting user review |
| REQ-03.14 | MS§3 | FRAUD_DETECTION.md, SECURITY.md (threat model) | 1 | DOC | — | docs/ | IMPLEMENTED_UNVERIFIED | Written 2026-11-27 (Phase 1); awaiting user review |
| REQ-03.15 | MS§3 | TEST_PLAN.md, TESTING_AND_RELEASE.md | 1 | DOC | — | docs/ | IMPLEMENTED_UNVERIFIED | Written 2026-11-27 (Phase 1); awaiting user review |
| REQ-03.16 | MS§3 | DEPLOYMENT.md (infrastructure plan), implementation dependencies | 1 | DOC | — | docs/ | IMPLEMENTED_UNVERIFIED | Written 2026-11-27 (Phase 1); awaiting user review |
| REQ-03.17 | MS§3 | COMPLIANCE_CHECKLIST.md, launch readiness checklist | 1 | DOC | — | docs/ | IMPLEMENTED_UNVERIFIED | Written 2026-11-27 (Phase 1); awaiting user review |
| REQ-03.18 | MS§3 | No feature marked complete without FE+BE+DB+authz+validation+tests | X | — | — | — | NOT_STARTED | Matrix policy |

## §4 Product vision
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-04.01 | MS§4 | Support participant types: brands, agencies, creators, editors, clippers, influencers, UGC creators, marketers | X | all | — | — | NOT_STARTED | Map to roles §11 |
| REQ-04.02 | MS§4 | Core loop end-to-end: create→fund→discover→join→create→publish→submit→verify→review→track→accrue→settle→withdraw | X | all | most | — | NOT_STARTED | Verified by REQ-48.* |
| REQ-04.03 | MS§4 | Product objectives (effortless creation, transparency, low barrier, anti-fraud, auditable accounting, low admin load, reliable analytics, scale, premium INR/intl UX) | X | — | — | — | NOT_STARTED | Qualitative |

## §5 Technology stack
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-05.01 | MS§5 | Modular monolith; no unnecessary microservices | 1 | OPS | — | apps/, packages/ | VERIFIED | Single API + worker + web; builds pass |
| REQ-05.02 | MS§5 | FE: Next.js App Router, React, TS strict, Tailwind, shadcn/ui, Radix, Lucide, Motion, TanStack Query, RHF, Zod, Recharts, Storybook | 1 | FE | — | apps/web | IN_PROGRESS | Next 16 App Router, TS strict, Tailwind 4, Radix, Lucide, Motion, TanStack Query, RHF+Zod done; shadcn-style components hand-built; Recharts and Storybook not yet |
| REQ-05.03 | MS§5 | BE: Node LTS, Express, TS, REST, Zod schemas, OpenAPI 3.1, structured logging, modular services, central auth/authz/exception handling | 1 | BE | — | apps/api | IN_PROGRESS | Express 5, Zod, pino JSON logs, central auth/errors done; OpenAPI is a doc (docs/OPENAPI.yaml), not generated from code |
| REQ-05.04 | MS§5 | PostgreSQL source of truth; Prisma + reviewed SQL migrations; explicit transactions + row locks for finance | 1 | DB | — | packages/database | IN_PROGRESS | Prisma 7 + reviewed SQL migration; 8 integration tests. Finance row locking is Phase 3 (closure review M-4) |
| REQ-05.05 | MS§5 | Redis (cache, sessions, rate limit, coordination); BullMQ | 1 | OPS | — | - | DEFERRED_WITH_REASON | Redis not available on dev machine (D-015). Rate limits in-memory; BullMQ in Phase 3; Redis in docker-compose/CI |
| REQ-05.06 | MS§5 | AWS S3, CloudFront, SES | 4 | INT | AWS account | — | NOT_STARTED | Local: MinIO/mail sandbox |
| REQ-05.07 | MS§5 | Docker + Docker Compose | 1 | OPS | — | docker-compose.yml | IMPLEMENTED_UNVERIFIED | Written; cannot run here (no Docker, D-015). Image tags unverified |
| REQ-05.08 | MS§5 | GitHub Actions CI | 1 | OPS | git repo (D-009) | .github/workflows/ci.yml | IMPLEMENTED_UNVERIFIED | Written; never executed (no remote) |
| REQ-05.09 | MS§5 | Sentry + CloudWatch monitoring | 4 | OPS | accounts | — | NOT_STARTED | |
| REQ-05.10 | MS§5 | Razorpay Payments (funding), Route (settlement), RazorpayX Payouts — or approved alternatives; payout API ≠ custody permission | 4 | INT | provider approval | — | NOT_STARTED | |
| REQ-05.11 | MS§5 | Initial deploy: Lightsail/EC2, Postgres w/ backups, Redis, S3, separate worker, HTTPS, automated deploy | 4 | OPS | AWS | — | NOT_STARTED | |
| REQ-05.12 | MS§5 | Documented upgrade path to RDS, ElastiCache, ECS Fargate, LB, autoscaling | 4 | DOC | — | — | NOT_STARTED | |
| REQ-05.13 | MS§5 | Current stable deps, pinned, lockfile committed | 1 | OPS | — | package.json files, pnpm-lock.yaml | VERIFIED | Exact versions (D-016), lockfile committed |

## §6 Project structure
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-06.01 | MS§6 | Monorepo: apps/web, api, worker | 1 | OPS | D-010, D-011 | apps/web, apps/api, apps/worker | VERIFIED | All build and test |
| REQ-06.02 | MS§6 | packages: ui, database, contracts, auth, config, integrations, financial-engine, reward-engine, fraud-engine, utilities | 1 | OPS | — | packages/* | IN_PROGRESS | All 10 packages exist; engines/integrations are scaffolds (Phase 3/4) |
| REQ-06.03 | MS§6 | infrastructure/{docker,aws,terraform}; tests/{unit,integration,e2e,security,financial,load}; scripts; docker-compose.yml; .env.example; README | 1 | OPS | — | infrastructure/, tests/, scripts/, docker-compose.yml, .env.example, README.md | IMPLEMENTED_UNVERIFIED | Placeholders + README |
| REQ-06.04 | MS§6 | Shared API contracts used by FE, BE, worker; no duplicated business logic | 1 | FE BE WK | REQ-06.02 | packages/contracts | VERIFIED | Schemas/error codes/RBAC shared by web, api, worker |
| REQ-06.05 | MS§6 | Single authoritative backend financial package; no frontend payout engine | 3 | BE | — | — | NOT_STARTED | |

## §7 Branding & design system
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-07.01 | MS§7 | Original premium fintech identity (Linear/Stripe/Mercury quality); no generic AI aesthetic | 1 | FE | D-004 | — | NOT_STARTED | Logo/name direction needed |
| REQ-07.02 | MS§7, DS§3 | Color tokens as CSS variables (MS palette); components never use raw hex | 1 | FE | D-004 | packages/ui/src/tokens.css | VERIFIED | Tokens as CSS variables; raw-hex guard test packages/ui/src/tokens.test.ts (closure M-3 fixed) |
| REQ-07.03 | DS§3 | Light + dark token sets, theme switch | 1 | FE | D-007 | packages/ui/src/tokens.css, components/account-settings.tsx | IN_PROGRESS | Light+dark sets, per-account theme; dark values PROPOSED (need approval) |
| REQ-07.04 | DS§3.2 | Distinct, consistent payout-model colors (CPM, Retainer, Per-post, Pool) | 1 | FE | D-004 | packages/ui/src/display.tsx PayoutBadge | IMPLEMENTED_UNVERIFIED | Swatch+label; pool/gold text contrast handled by ink tokens |
| REQ-07.05 | MS§7 | Emerald primary, gold sparingly; no excessive gradients/neon/glass/heavy shadows | 1 | FE | — | packages/ui | IMPLEMENTED_UNVERIFIED | Emerald primary, gold accent only |
| REQ-07.06 | MS§7, DS§4 | Typography: Geist/Inter UI; serif for quotes, mono for timers; scale (hero 56–72, title 28–36, section 22–28, card 15–18, body 14–16, meta 12–13, button 14); tabular numerals for money | 1 | FE | — | apps/web/app/layout.tsx | IN_PROGRESS | Inter via next/font, tabular numerals; serif/mono not added |
| REQ-07.07 | MS§7, DS§5 | Layout: 4px spacing, ~1280 container, sidebar 248/72 collapsed, header 64, card radius 12–16 (DS up to 24), input radius 8–10, subtle borders, restrained elevation | 1 | FE | D-006 | tokens.css | IMPLEMENTED_UNVERIFIED | 4px scale, 1280 container, 248 sidebar, 64 header; collapsed 72px sidebar not built |
| REQ-07.08 | MS§7 | Responsive at 320/375/390/480/768/1024/1280/1440/1920 | 1 | FE TST | D-006 | apps/web/e2e/responsive.spec.ts | VERIFIED | 9 widths x 9 pages, no horizontal overflow (incl. /register/brand) |
| REQ-07.09 | MS§7 | Browser support: Chrome, Safari, Firefox, Edge, Android, iOS | X | FE TST | — | — | NOT_STARTED | |
| REQ-07.10 | MS§7 | WCAG 2.2 AA: keyboard nav, focus rings, accessible dialogs, SR labels, semantic HTML, reduced motion, contrast, accessible errors, non-color status, 44px touch targets, focus management | X | FE TST | — | — | NOT_STARTED | |
| REQ-07.11 | DS§12 | Mobile: sidebar → icons → bottom tab bar (Home, Discover, Submit, Earnings, Me); bento → stack; rails → swipe; tables → cards | 1 | FE | — | components/app-shell.tsx | IN_PROGRESS | Mobile drawer built; icon rail and bottom tab bar not built |

## §8 UI component library
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-08.01 | MS§8 | Buttons, icon buttons (variants: primary, secondary, dark, ghost per DS§6) | 1 | FE | REQ-07.02 | packages/ui/src/button.tsx | IMPLEMENTED_UNVERIFIED | All variants implemented; primary/secondary/ghost/destructive exercised by e2e + axe; dark/link/icon variants not exercised |
| REQ-08.02 | MS§8 | Search input (w/ keyboard hint), text fields, number inputs, currency inputs (INR, paise-safe) | 1 | FE | — | packages/ui/src/form.tsx | IN_PROGRESS | Text input, label, field errors; search/number/textarea not built |
| REQ-08.03 | MS§8 | Text editor (rich text) | 2 | FE | — | — | NOT_STARTED | Campaign descriptions |
| REQ-08.04 | MS§8 | Select, multi-select dropdown, date picker, platform selector | 1 | FE | — | — | NOT_STARTED | |
| REQ-08.05 | MS§8 | File uploader, drag-and-drop zone | 2 | FE BE | S3 presign | — | NOT_STARTED | |
| REQ-08.06 | MS§8 | Modal, confirmation dialog, slide-over, tooltip, popover | 1 | FE | — | — | NOT_STARTED | |
| REQ-08.07 | MS§8 | Tabs (underline + segmented), accordion, breadcrumbs, pagination | 1 | FE | — | packages/ui/src/display.tsx | IN_PROGRESS | Tabs, accordion; breadcrumbs/pagination/segmented not built |
| REQ-08.08 | MS§8 | Data table w/ sortable columns | 1 | FE | — | — | NOT_STARTED | |
| REQ-08.09 | MS§8 | Skeleton loaders, empty states, error states, toasts | 1 | FE | — | packages/ui/src/display.tsx | IN_PROGRESS | Skeleton, empty state, alert; toasts not built |
| REQ-08.10 | MS§8, DS§6 | Campaign card, brand card, creator card, video preview card | 1 | FE | — | — | NOT_STARTED | Data wired P2 |
| REQ-08.11 | MS§8 | Budget progress bar, earnings card, wallet card | 1 | FE | — | — | NOT_STARTED | |
| REQ-08.12 | MS§8 | Analytics charts, activity timeline, status badges | 1 | FE | — | — | NOT_STARTED | |
| REQ-08.13 | MS§8 | Notification menu, command palette | 1 | FE | — | — | NOT_STARTED | |
| REQ-08.14 | MS§8 | Step-by-step form wizard | 1 | FE | — | — | NOT_STARTED | |
| REQ-08.15 | MS§8 | Transaction receipt, fraud evidence panel, permission-aware action menu | 1 | FE | — | — | NOT_STARTED | |
| REQ-08.16 | MS§8 | All states: default, hover, focus, active, disabled, loading, success, error, empty | 1 | FE TST | — | packages/ui | IN_PROGRESS | Default/hover/focus/disabled/loading/error/empty for built components |
| REQ-08.17 | MS§8 | No button without functional action or explicit unavailable-state explanation | X | FE | — | — | NOT_STARTED | |
| REQ-08.18 | DS§6 | Shell: marketing top nav + Solutions/Resources dropdowns, announcement bar, app sidebar w/ groups + promo card, top bar, account menu (profile, notifications, partners, switch workspace, theme, language, legal, logout) | 1 | FE | — | site-header.tsx, app-shell.tsx | IN_PROGRESS | Top nav + mobile menu, app sidebar/top bar, workspace switcher; dropdown menus not built |
| REQ-08.19 | DS§6 | Pill input with attached button; toggle switch; dropdown filter chips | 1 | FE | — | — | NOT_STARTED | |
| REQ-08.20 | DS§6 | Featured banner carousel, row header w/ rail arrows, stat tile, bento card | 1 | FE | — | — | NOT_STARTED | |
| REQ-08.21 | DS§6 | Support launcher button, video lightbox | 2 | FE | — | — | NOT_STARTED | |
| REQ-08.22 | MS§5 | Storybook for reusable components | 1 | FE OPS | — | - | DEFERRED_WITH_REASON | Storybook not installed: ~4.7 GB disk free and Phase 1 effort went to auth/DB; components verified via e2e + axe instead. Needs decision |

## §9 Sitemap — every route must have working implementation; unreleased routes hidden/feature-gated
### Public website
| ID | § | Route | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-09.P01 | MS§9 | `/` homepage | 1 | FE | §10.1 | app/(marketing)/page.tsx | VERIFIED | e2e + axe |
| REQ-09.P02 | MS§9 | `/discover` | 2 | FE BE | §10.2 | — | NOT_STARTED | |
| REQ-09.P03 | MS§9 | `/campaigns/[slug]` | 2 | FE BE | §10.4 | — | NOT_STARTED | |
| REQ-09.P04 | MS§9 | `/creators` | 1 | FE | DS§7.2 | app/(marketing)/creators | VERIFIED | e2e + axe |
| REQ-09.P05 | MS§9 | `/brands` | 1 | FE | — | app/(marketing)/brands | VERIFIED | e2e |
| REQ-09.P06 | MS§9 | `/agencies` | 1 | FE | DS§7.3 | app/(marketing)/[page] | IN_PROGRESS | Shell page; agency features Phase 2 |
| REQ-09.P07 | MS§9 | `/pricing` (businesses/creators toggle, standard vs verified) | 1 | FE BE | DS§7.4, settings | app/(marketing)/[page] | IN_PROGRESS | Shell page; fee values pending D-013, toggle not built |
| REQ-09.P08 | MS§9 | `/how-it-works` | 1 | FE | — | app/(marketing)/[page] | VERIFIED | FAQ accordion; e2e + axe |
| REQ-09.P09 | MS§9 | `/about` | 1 | FE | — | app/(marketing)/[page] | IN_PROGRESS | Approved company copy pending |
| REQ-09.P10 | MS§9 | `/success-stories` | 1 | FE | real content | — | NOT_STARTED | No invented testimonials |
| REQ-09.P11 | MS§9 | `/leaderboard` (opt-in) | 2 | FE BE | §44 | — | NOT_STARTED | |
| REQ-09.P12 | MS§9 | `/earnings-calculator` (hypothetical, labeled) | 1 | FE BE | pricing endpoint | — | NOT_STARTED | |
| REQ-09.P13 | MS§9 | `/resources` | 1 | FE | — | — | NOT_STARTED | |
| REQ-09.P14 | MS§9 | `/blog`, `/blog/[slug]` (DS§7.6 article layout: breadcrumb, date, read time, TOC, read next, CTA) | 1 | FE | CMS decision | — | NOT_STARTED | |
| REQ-09.P15 | MS§9 | `/help`, `/help/[article]` (searchable) | 2 | FE BE | §44 support | — | NOT_STARTED | |
| REQ-09.P16 | MS§9 | `/contact` | 1 | FE BE | email | app/(marketing)/[page] | IN_PROGRESS | Contact form Phase 2 |
| REQ-09.P17 | MS§9 | `/book-demo` | 1 | FE BE | — | — | NOT_STARTED | |
| REQ-09.P18 | MS§9 | `/brand-kit` (own brand assets, downloads, swatches, do/don't) | 1 | FE | logo | app/(marketing)/[page] | IN_PROGRESS | Placeholder logo only (D-017) |
| REQ-09.P19 | MS§9 | `/status` | 4 | FE BE | health | — | NOT_STARTED | |
| REQ-09.P20 | MS§9 | `/legal/terms`, `/privacy`, `/copyright`, `/refund-policy`, `/creator-agreement`, `/campaign-policy`, `/community-guidelines` | 1 | FE | legal text | app/(marketing)/legal/[slug] | BLOCKED | Routes exist; text needs legal professionals (COMPLIANCE_CHECKLIST) |
### Authentication
| ID | § | Route | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-09.A01 | MS§9 | `/login` | 1 | FE BE | §31 | app/(auth)/login | VERIFIED | e2e |
| REQ-09.A02 | MS§9 | `/register`, `/register/creator`, `/register/brand` | 1 | FE BE | §31 | app/(auth)/register | VERIFIED | All three routes in 9-viewport e2e; creator signup e2e; brand signup API-tested |
| REQ-09.A03 | MS§9 | `/verify-email` | 1 | FE BE | email adapter | app/(auth)/verify-email | VERIFIED | e2e |
| REQ-09.A04 | MS§9 | `/verify-phone` | 1 | FE BE | OTP provider | - | FEATURE_GATED | No OTP provider (REQ-11.06) |
| REQ-09.A05 | MS§9 | `/forgot-password`, `/reset-password` | 1 | FE BE | email | app/(auth)/forgot-password, reset-password | VERIFIED | e2e: request, single-use link, new password works (closure review) |
| REQ-09.A06 | MS§9 | `/onboarding` | 2 | FE BE | §12 | — | NOT_STARTED | Shell P1 |
| REQ-09.A07 | MS§9 | `/invite/[token]` | 1 | FE BE | §34 | app/(auth)/invite/[token] | VERIFIED | e2e: signed-out invitee logs in, returns to link, joins (closure review) |
### Creator app
| ID | § | Route | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-09.C01 | MS§9 | `/creator` home | 2 | FE BE | §13 | — | NOT_STARTED | Shell P1 |
| REQ-09.C02 | MS§9 | `/creator/discover` | 2 | FE BE | §10.2 | — | NOT_STARTED | DS: featured carousel, themed rails, grid, AI search bar |
| REQ-09.C03 | MS§9 | `/creator/campaigns`, `/creator/campaigns/[id]` | 2 | FE BE | §17 | — | NOT_STARTED | |
| REQ-09.C04 | MS§9 | `/creator/applications` | 2 | FE BE | §17 | — | NOT_STARTED | |
| REQ-09.C05 | MS§9 | `/creator/submissions`, `/creator/submissions/[id]` (tabs Clips/Retainer; Approved/Pending/Rejected/Deleted; drafts per D-005) | 3 | FE BE | §19 | — | NOT_STARTED | Foundations P2 |
| REQ-09.C06 | MS§9 | `/creator/submit` | 3 | FE BE | §19 | — | NOT_STARTED | |
| REQ-09.C07 | MS§9 | `/creator/analytics` (platform filter, date range, metric tiles, Views/Likes/Comments/Shares, cumulative/daily chart) | 3 | FE BE | §21, §42 | — | NOT_STARTED | |
| REQ-09.C08 | MS§9 | `/creator/earnings` (lifetime, time tiles, queued→arriving→received timeline) | 3 | FE BE | §24, §27 | — | NOT_STARTED | |
| REQ-09.C09 | MS§9 | `/creator/wallet`, `/creator/withdrawals`, `/creator/transactions` | 4 | FE BE | §26 | — | NOT_STARTED | |
| REQ-09.C10 | MS§9 | `/creator/social-accounts` | 3 | FE BE INT | §18 | — | NOT_STARTED | |
| REQ-09.C11 | MS§9 | `/creator/profile` | 2 | FE BE | §32 | — | NOT_STARTED | |
| REQ-09.C12 | MS§9 | `/creator/notifications` | 2 | FE BE | §41 | — | NOT_STARTED | |
| REQ-09.C13 | MS§9 | `/creator/referrals` (DS Partners page) | 2 | FE BE | §44 | — | NOT_STARTED | Rewards FEATURE_GATED until ledger |
| REQ-09.C14 | MS§9 | `/creator/support` | 2 | FE BE | §44 | — | NOT_STARTED | |
| REQ-09.C15 | MS§9 | `/creator/settings` (Profile/Accounts/Notifications tabs; leaderboard toggle) | 2 | FE BE | — | — | NOT_STARTED | DS mentions Discord/Whop connect — needs decision |
| REQ-09.C16 | MS§9 | `/creator/settings/security` (password, 2FA, sessions) | 1 | FE BE | §31 | app/creator/settings/security | IN_PROGRESS | Password change + sessions, e2e-tested; 2FA FEATURE_GATED |
| REQ-09.C17 | MS§9 | `/creator/settings/payouts` | 4 | FE BE | §26 | — | NOT_STARTED | |
| REQ-09.C18 | MS§9 | `/creator/settings/verification` (KYC) | 4 | FE BE INT | §46 | — | NOT_STARTED | |
### Brand app
| ID | § | Route | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-09.B01 | MS§9 | `/brand` home | 2 | FE BE | §14 | — | NOT_STARTED | Shell P1 (workspace switcher top of sidebar) |
| REQ-09.B02 | MS§9 | `/brand/campaigns`, `/brand/campaigns/new`, `/brand/campaigns/[id]`, `/[id]/edit` | 2 | FE BE | §15 | — | NOT_STARTED | Tabs: Details/Submissions/Analytics/Finance/Creators |
| REQ-09.B03 | MS§9 | `/brand/campaigns/[id]/analytics` | 3 | FE BE | §42 | — | NOT_STARTED | |
| REQ-09.B04 | MS§9 | `/brand/campaigns/[id]/submissions` | 3 | FE BE | §20 | — | NOT_STARTED | |
| REQ-09.B05 | MS§9 | `/brand/campaigns/[id]/creators`, `/[id]/applications` | 2 | FE BE | §17 | — | NOT_STARTED | |
| REQ-09.B06 | MS§9 | `/brand/campaigns/[id]/billing`, `/[id]/settings` | 4 | FE BE | §25 | — | NOT_STARTED | Settings part P2 |
| REQ-09.B07 | MS§9 | `/brand/submissions` | 3 | FE BE | §20 | — | NOT_STARTED | |
| REQ-09.B08 | MS§9 | `/brand/creators` (All/Active/Banned, search, platform filter, grid/list, export) | 2 | FE BE | — | — | NOT_STARTED | |
| REQ-09.B09 | MS§9 | `/brand/analytics` | 3 | FE BE | §42 | — | NOT_STARTED | |
| REQ-09.B10 | MS§9 | `/brand/payouts` | 4 | FE BE | §27 | — | NOT_STARTED | |
| REQ-09.B11 | MS§9 | `/brand/billing`, `/brand/transactions`, `/brand/invoices` | 4 | FE BE | §25 | — | NOT_STARTED | |
| REQ-09.B12 | MS§9 | `/brand/team`, `/brand/organizations` | 1 | FE BE | §34 | app/brand/team, app/brand/organizations | IMPLEMENTED_UNVERIFIED | Uses tested API; UI not e2e-tested |
| REQ-09.B13 | MS§9 | `/brand/notifications`, `/brand/settings`, `/brand/support` | 2 | FE BE | — | — | NOT_STARTED | |
### Agency app
| ID | § | Route | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-09.G01 | MS§9 | `/agency`, `/agency/clients`, `/agency/clients/[id]` | 2 | FE BE | §34, §44 | — | NOT_STARTED | |
| REQ-09.G02 | MS§9 | `/agency/campaigns`, `/agency/analytics`, `/agency/reports` | 2 | FE BE | §42 | — | NOT_STARTED | Metrics need P3 data |
| REQ-09.G03 | MS§9 | `/agency/billing` | 4 | FE BE | §25 | — | NOT_STARTED | |
| REQ-09.G04 | MS§9 | `/agency/team`, `/agency/settings` | 2 | FE BE | §34 | — | NOT_STARTED | |
### Admin
| ID | § | Route | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-09.D01 | MS§9 | `/admin` dashboard | 4 | FE BE | §43 | — | NOT_STARTED | Shell P1 |
| REQ-09.D02 | MS§9 | `/admin/users`, `/creators`, `/brands`, `/agencies` | 1 | FE BE | §38 | — | NOT_STARTED | Basic user admin P1, rest P2 |
| REQ-09.D03 | MS§9 | `/admin/campaigns`, `/admin/submissions` | 2 | FE BE | §38 | — | NOT_STARTED | Submissions P3 |
| REQ-09.D04 | MS§9 | `/admin/fraud`, `/admin/disputes` | 4 | FE BE | §28 | — | NOT_STARTED | |
| REQ-09.D05 | MS§9 | `/admin/kyc` | 4 | FE BE | §46 | — | NOT_STARTED | |
| REQ-09.D06 | MS§9 | `/admin/payments`, `/withdrawals`, `/payout-holds`, `/refunds` | 4 | FE BE | §25–27 | — | NOT_STARTED | |
| REQ-09.D07 | MS§9 | `/admin/ledger`, `/admin/reconciliation` | 3 | FE BE | §24 | — | NOT_STARTED | |
| REQ-09.D08 | MS§9 | `/admin/revenue`, `/admin/reports` | 4 | FE BE | §42 | — | NOT_STARTED | |
| REQ-09.D09 | MS§9 | `/admin/audit-logs` | 1 | FE BE | audit | — | NOT_STARTED | |
| REQ-09.D10 | MS§9 | `/admin/webhooks`, `/admin/jobs` | 3 | FE BE | §40 | — | NOT_STARTED | |
| REQ-09.D11 | MS§9 | `/admin/support`, `/admin/content`, `/admin/categories` | 2 | FE BE | §44 | — | NOT_STARTED | |
| REQ-09.D12 | MS§9 | `/admin/settings`, `/admin/feature-flags` | 1 | FE BE | §43 | — | NOT_STARTED | Financial config versioning P3 |
| REQ-09.D13 | MS§9 | `/admin/system-health` | 4 | FE BE | §50 | — | NOT_STARTED | |
| REQ-09.X01 | MS§9 | Unreleased routes hidden or explicitly feature-gated | X | FE BE | flags | — | NOT_STARTED | |

## §10 Public website design
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-10.01 | MS§10.1 | Homepage: announcement banner, nav, hero (original copy "Turn content into income."; CTAs Explore campaigns / Launch a campaign) | 1 | FE | — | app/(marketing)/page.tsx | IN_PROGRESS | Nav, hero with original copy; announcement banner not built |
| REQ-10.02 | MS§10.1 | Homepage: creator & brand CTAs, verified brand logos, featured campaigns (live), bento grid, 3-step, reward model comparison, verification/trust, creator & brand dashboard previews, testimonials, earnings calculator, FAQ, final CTA, footer | 1 | FE | — | app/(marketing)/page.tsx | IN_PROGRESS | CTAs built; logos/testimonials need real approved content (pending section shown) |
| REQ-10.03 | MS§10.1 | No invented logos/stats/testimonials/earnings as facts; demo data clearly labeled | X | FE | — | — | NOT_STARTED | |
| REQ-10.04 | DS§7.1–7.3,§10 | Marketing motion: hero video card, tab crossfade, fanned card stack, orbit animation, tilted cards, mini illustrations, carousels, accordion, gradient glow; reduced-motion respected | 1 | FE | — | components/marketing/hero.tsx | IN_PROGRESS | Entrance motion with reduced-motion; other DS motions not built |
| REQ-10.05 | MS§10.2 | Discover: search, sort, filters (category, platform, content type, payout model, min/max budget, joining eligibility), active/new/featured/saved views | 2 | FE BE | §35 | — | NOT_STARTED | |
| REQ-10.06 | MS§10.2 | Discover: URL-persistent filters, campaign count, pagination/accessible infinite load, skeletons, no-results, reset, mobile filter drawer | 2 | FE | — | — | NOT_STARTED | |
| REQ-10.07 | MS§10.2 | Sorts: recommended, featured, newest, highest budget, highest rate, most rewarded, most creators, ending soon | 2 | BE | — | — | NOT_STARTED | Stable cursor sort |
| REQ-10.08 | MS§10.2 | Categories: Gaming…Other (16), admin-configurable | 2 | DB BE | §43 | — | NOT_STARTED | |
| REQ-10.09 | DS§9 | Discover AI search bar (cycling placeholder, Tab accept, filters grid) | 2 | FE BE | decision | — | NOT_STARTED | Needs decision: LLM vs rule-based |
| REQ-10.10 | MS§10.3 | Campaign card fields (thumbnail, logo, name, verified, age, title, category, type, platforms, model, rate, funded, rewarded, progress, remaining, creators, joining status, save, preview) all from backend | 2 | FE BE | — | — | NOT_STARTED | |
| REQ-10.11 | MS§10.4 | Campaign details: all listed fields (cover, brand, description, model, rate, cap, min views, budget, committed/remaining, eligibility, regions, platforms, duration, requirements, prohibited, tags, disclosure, examples, source, assets, deadline, tracking, payout schedule, fees/net estimate, FAQ, status, report) | 2 | FE BE | §15 | — | NOT_STARTED | |
| REQ-10.12 | MS§10.4 | Sticky desktop summary, sticky mobile bottom action | 2 | FE | — | — | NOT_STARTED | |
| REQ-10.13 | MS§10.4 | Primary action (Join/Apply/Submit) dynamic from real eligibility, membership, status | 2 | FE BE | §17 | — | NOT_STARTED | |

## §11 Users, auth, permissions
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-11.01 | MS§11 | Roles: guest, creator, brand owner/admin/moderator/analyst/member, agency owner/manager, support agent, finance admin, risk reviewer, platform admin, super admin | 1 | DB BE | — | packages/contracts/src/rbac.ts, db roles | VERIFIED | 13 stored roles + guest; tests |
| REQ-11.02 | MS§11 | Multiple roles/memberships per user; no duplicate account when creator becomes brand | 1 | DB BE | — | apps/api me/organizations | VERIFIED | One account, creator + org memberships; integration test |
| REQ-11.03 | MS§11 | Workspace switching | 1 | FE BE | — | POST /me/workspaces/switch, app-shell switcher | VERIFIED | Integration test |
| REQ-11.04 | MS§11 | Email+password, email verification | 1 | FE BE | email adapter | apps/api auth | VERIFIED | Integration + e2e |
| REQ-11.05 | MS§11 | Google sign-in | 1 | FE BE INT | Google OAuth app | GET /auth/google/* | FEATURE_GATED | FEATURE_DISABLED until OAuth credentials |
| REQ-11.06 | MS§11 | Phone verification / OTP via approved provider | 1 | BE INT | provider | /auth/phone/* | FEATURE_GATED | FEATURE_DISABLED until approved SMS provider |
| REQ-11.07 | MS§11 | Password reset, account recovery | 1 | FE BE | — | apps/api auth | IN_PROGRESS | Password reset VERIFIED; account recovery beyond reset not specified/built |
| REQ-11.08 | MS§11 | Refresh token rotation, session revocation, device/session management | 1 | BE FE | Redis | apps/api auth | VERIFIED | Rotation, reuse detection revokes family, list/revoke; tests |
| REQ-11.09 | MS§11 | 2FA; mandatory stronger auth for privileged admins | 1 | BE FE | — | /auth/2fa/* | FEATURE_GATED | Not implemented; table exists; privileged-admin enforcement Phase 4 |
| REQ-11.10 | MS§11 | Account suspension | 1 | BE | — | users.status, authenticate middleware | IN_PROGRESS | Suspended users blocked on session/login/refresh (tested); admin suspend endpoint Phase 4; G-10 cookie UX open |
| REQ-11.11 | MS§11 | Argon2id hashing; short-lived access tokens; HttpOnly/Secure/SameSite cookies; CSRF protection | 1 | BE | — | packages/auth, apps/api | VERIFIED | Argon2id, 15-min JWT, HttpOnly cookies, CSRF double-submit; tests |
| REQ-11.12 | MS§11 | Backend-enforced authorization (examples: no self-approval, no cross-brand review, analyst can't edit budget, moderator can't move money, support can't reveal ID docs, finance can't silently edit ledger) | 1 | BE TST | — | packages/auth can(), org routes | IN_PROGRESS | Tenant isolation, role checks, owner-grant guard tested; campaign/submission examples arrive with those features |
| REQ-11.13 | MS§11 | Maker-checker for high-risk financial adjustments | 4 | BE | ledger | — | NOT_STARTED | |
| REQ-11.14 | MS§11 | Every object lookup enforces ownership/org membership | X | BE TST | — | — | NOT_STARTED | |

## §12 Creator onboarding
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-12.01 | MS§12 | Step 1 account: name, email, country, optional phone, terms acceptance | 2 | FE BE DB | §11 | — | NOT_STARTED | Account creation itself P1 |
| REQ-12.02 | MS§12 | Step 2 profile: display name, username, image, bio, niche, languages, experience | 2 | FE BE DB | S3 | — | NOT_STARTED | |
| REQ-12.03 | MS§12 | Step 3 social connect: platform, handle, image, status, ownership, last sync, permissions, reconnect, disconnect | 3 | FE BE INT | §18 | — | NOT_STARTED | Step skippable in P2 |
| REQ-12.04 | MS§12 | Step 4 preferences: categories, platforms | 2 | FE BE | — | — | NOT_STARTED | |
| REQ-12.05 | MS§12 | Step 5 dashboard with recommendations from preferences + real availability | 2 | FE BE | — | — | NOT_STARTED | |
| REQ-12.06 | MS§12 | No KYC/bank required to browse; collect only when needed | X | FE BE | — | — | NOT_STARTED | |
| REQ-12.07 | MS§12 | Adult eligibility per approved policy | 2 | BE | policy decision | — | NOT_STARTED | Needs policy |

## §13 Creator dashboard
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-13.01 | MS§13 | Financial overview: lifetime, estimated, pending, held, available, withdrawal processing, withdrawn — never merged into one spendable balance | 3 | FE BE | ledger | — | NOT_STARTED | |
| REQ-13.02 | MS§13 | Performance overview: submitted, approved, rejected, pending, eligible verified views, avg earnings/submission, active campaigns | 3 | FE BE | §19–21 | — | NOT_STARTED | |
| REQ-13.03 | MS§13 | Sections: earnings graph, active & recommended campaigns, recent submissions/transactions, settlement dates, verification reminders, social warnings, notifications, support shortcuts | 2 | FE BE | — | — | NOT_STARTED | Financial widgets complete P3/P4 |
| REQ-13.04 | MS§13 | Date filters 7/30/90/all/custom | 2 | FE BE | — | — | NOT_STARTED | |
| REQ-13.05 | MS§13 | All values from authenticated APIs | X | BE | — | — | NOT_STARTED | |

## §14 Brand dashboard
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-14.01 | MS§14 | Metrics: funded, unallocated, committed, settled, remaining, fees, tracked views, eligible views, effective CPM, active/completed campaigns, pending/approved/rejected submissions, active creators, fraud alerts | 3 | FE BE | ledger | — | NOT_STARTED | Non-financial counts P2 |
| REQ-14.02 | MS§14 | Charts: performance, submissions queue, creator table, budget utilization, recommendations, low-budget alerts, deadlines, payment activity | 2 | FE BE | — | — | NOT_STARTED | |
| REQ-14.03 | MS§14 | Workspace switching for multi-brand users | 2 | FE BE | REQ-11.03 | — | NOT_STARTED | |
| REQ-14.04 | MS§14 | CSV export + printable campaign reports, access-restricted | 2 | BE FE | — | — | NOT_STARTED | |

## §15 Campaign creation engine
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-15.01 | MS§15 | Multi-step builder; backend autosave; resume drafts (DS: live right-hand preview, colored payout picker) | 2 | FE BE DB | — | — | NOT_STARTED | |
| REQ-15.02 | MS§15 | Step 1 basic info: title, brand, category, short/full description, thumbnail, cover, objective | 2 | FE BE | S3 | — | NOT_STARTED | |
| REQ-15.03 | MS§15 | Step 2 content types: clipping, UGC, logo placement, sound promotion, slideshow, sponsored original, custom approved | 2 | FE BE | — | — | NOT_STARTED | |
| REQ-15.04 | MS§15 | Step 3 reward models CPM / fixed per post / retainer / pool with model-specific fields; incompatible settings rejected | 2 | FE BE | — | — | NOT_STARTED | Calc engines P3 |
| REQ-15.05 | MS§15 | Step 4 requirements (platforms, min/max duration, format, hashtags, mentions, disclosure, language, audience, geo, account eligibility, min followers, frequency, max submissions, rights, prohibited, source, examples) | 2 | FE BE | — | — | NOT_STARTED | |
| REQ-15.06 | MS§15 | Step 5 budget: budget, rate, per-submission cap, per-creator cap, min views, platform fee, taxes, processing charges, total; live estimate from backend pricing endpoint | 2 | FE BE | tax config | — | NOT_STARTED | |
| REQ-15.07 | MS§15 | Step 6 scheduling: start, end, submission deadline, tracking, review deadline, settlement interval, hold | 2 | FE BE | — | — | NOT_STARTED | |
| REQ-15.08 | MS§15 | Step 7 visibility: public / application-only / private invitation | 2 | FE BE | — | — | NOT_STARTED | |
| REQ-15.09 | MS§15 | Step 8 review: summary, rights + policy + commercial terms acceptance, confirmed funding required; no unfunded publish | 2 | FE BE | §25 | — | NOT_STARTED | Funding confirm P4; P2 uses state gate |
| REQ-15.10 | MS§15 | Immutable campaign rule versions; existing submissions keep accepted version | 2 | DB BE | — | — | NOT_STARTED | |

## §16 Campaign state machine
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-16.01 | MS§16 | States DRAFT→PENDING_REVIEW→APPROVED→FUNDING_REQUIRED→SCHEDULED→ACTIVE⇄PAUSED→SUBMISSIONS_CLOSED→SETTLING→COMPLETED→ARCHIVED; + REJECTED, CANCELLED, SUSPENDED | 2 | BE DB | — | — | NOT_STARTED | |
| REQ-16.02 | MS§16 | Server-enforced transitions | 2 | BE TST | — | — | NOT_STARTED | |
| REQ-16.03 | MS§16 | Drafts not public; no activation without funding + approval | 2 | BE | — | — | NOT_STARTED | |
| REQ-16.04 | MS§16 | Scheduled activation via idempotent background job | 2 | WK | BullMQ | — | NOT_STARTED | |
| REQ-16.05 | MS§16 | Paused rejects new submissions unless rules permit; approved content keeps earning | 3 | BE | — | — | NOT_STARTED | |
| REQ-16.06 | MS§16 | Exhausted budget blocks new commitments; closing submissions keeps obligations; completion needs all obligations resolved | 3 | BE | ledger | — | NOT_STARTED | |
| REQ-16.07 | MS§16 | Cancellation accounts for obligations; refundable excludes reserved/committed; suspended preserves records | 4 | BE | ledger | — | NOT_STARTED | |
| REQ-16.08 | MS§16 | Every transition audited; optimistic concurrency / locking | 2 | BE DB | audit | — | NOT_STARTED | |

## §17 Joining & applications
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-17.01 | MS§17 | Open campaigns instant join with validation (status, creator status, platform connection, duplicate, geo, content eligibility, capacity, availability) | 2 | BE FE | — | — | NOT_STARTED | Platform connection check fully P3 |
| REQ-17.02 | MS§17 | Application-only: message, portfolio, account, experience, custom questions | 2 | FE BE DB | — | — | NOT_STARTED | |
| REQ-17.03 | MS§17 | Application states PENDING/ACCEPTED/DECLINED/WITHDRAWN/EXPIRED | 2 | BE | — | — | NOT_STARTED | |
| REQ-17.04 | MS§17 | Brand review & filtering of applicants | 2 | FE BE | — | — | NOT_STARTED | |
| REQ-17.05 | MS§17 | Private campaigns: secure expiring links / assigned invitations; backend eligibility; never exposed via search/API/assets | 2 | BE | — | — | NOT_STARTED | |

## §18 Social integrations
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-18.01 | MS§18 | `SocialPlatformAdapter` interface (authUrl, exchange, refresh, getAccount, resolveUrl, verifyOwnership, metadata, metrics, disconnect) | 3 | BE | — | — | NOT_STARTED | |
| REQ-18.02 | MS§18 | YouTube: Google OAuth, Data API, Analytics API; verify channel ownership, IDs, publish time, availability, ownership, stats | 3 | INT | Google Cloud project + quota | — | NOT_STARTED | |
| REQ-18.03 | MS§18 | Instagram via official Meta APIs; eligible account types; verify account, media ownership, time, type, insights, status | 3 | INT | Meta app review | — | NOT_STARTED | Likely BLOCKED on app review |
| REQ-18.04 | MS§18 | Future adapters TikTok/Facebook/X disabled; TikTok not enabled in India w/o verification | 3 | BE | — | — | NOT_STARTED | FEATURE_GATED |
| REQ-18.05 | MS§18 | Encrypted OAuth creds, validated state, PKCE, minimal scopes | 3 | BE | KMS/key | — | NOT_STARTED | |
| REQ-18.06 | MS§18 | Handle expired/revoked tokens, invalid perms, rate limits, outages, deleted/private content, unsupported metrics, account changes | 3 | BE WK | — | — | NOT_STARTED | |
| REQ-18.07 | MS§18 | Never fabricate metrics; unavailable ≠ zero | 3 | BE | — | — | NOT_STARTED | |
| REQ-18.08 | MS§18 | Controlled manual verification path; labeled + reviewed evidence | 3 | FE BE | — | — | NOT_STARTED | |
| REQ-18.09 | MS§18 | No unauthorized scraping/circumvention | X | BE | — | — | NOT_STARTED | |
| REQ-18.10 | MS§51 | Deterministic sandbox social adapter for dev/test | 3 | BE | — | — | NOT_STARTED | |

## §19 Content submission
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-19.01 | MS§19 | Submission pipeline (validate, membership, status, normalize URL, canonical ID, duplicate, ownership, publish time, window, availability, initial snapshot, queue checks + fraud, human review, notify) | 3 | BE WK | §18 | — | NOT_STARTED | |
| REQ-19.02 | MS§19 | Domain allowlist; never fetch arbitrary URLs server-side | 3 | BE | — | — | NOT_STARTED | SSRF control |
| REQ-19.03 | MS§19 | Default 30-min window after publication, per-campaign configurable; uses server submission time | 3 | BE | — | — | NOT_STARTED | |
| REQ-19.04 | MS§19 | Missing official publish time → VERIFICATION_REQUIRED | 3 | BE | — | — | NOT_STARTED | |
| REQ-19.05 | MS§19 | Duplicate detection: identical URL, alternate formats, repeated IDs, cross-account, potential duplicate media | 3 | BE DB | — | — | NOT_STARTED | Media dup = heuristic |
| REQ-19.06 | MS§19 | No multi-campaign earning unless stacking policy; DB uniqueness constraints | 3 | DB | — | — | NOT_STARTED | |

## §20 Submission review workspace
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-20.01 | MS§20, DS§9 | Review UI: embed, link, creator, account, metadata, timestamps, snapshots, engagement, rules, auto checklist, risk, evidence, internal notes, creator feedback, timestamped video comments, history; time-left badge | 3 | FE BE | — | — | NOT_STARTED | |
| REQ-20.02 | MS§20 | Actions: approve, reject (reason required), clarification, correction, flag, escalate | 3 | BE FE | — | — | NOT_STARTED | |
| REQ-20.03 | MS§20 | Automated checks presented as assistive, not infallible | 3 | FE | — | — | NOT_STARTED | |
| REQ-20.04 | MS§20 | Content review states SUBMITTED/VERIFYING/VERIFICATION_REQUIRED/PENDING_REVIEW/APPROVED/REJECTED/WITHDRAWN/INVALIDATED | 3 | BE | — | — | NOT_STARTED | Foundation P2 |
| REQ-20.05 | MS§20 | Earnings states NOT_ELIGIBLE/TRACKING/ACCRUED/PENDING_SETTLEMENT/ON_HOLD/AVAILABLE/REVERSED | 3 | BE | — | — | NOT_STARTED | |
| REQ-20.06 | MS§20 | Withdrawal states REQUESTED/UNDER_REVIEW/PROCESSING/SUCCEEDED/FAILED/REVERSED/CANCELLED | 4 | BE | — | — | NOT_STARTED | |
| REQ-20.07 | MS§20 | Separate machines; approval independent of earnings investigation | 3 | BE | — | — | NOT_STARTED | |

## §21 View tracking
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-21.01 | MS§21 | Durable background tracking: views, likes, comments, shares (authorized), engagement, velocity, account history, last refresh | 3 | WK DB | §18 | — | NOT_STARTED | |
| REQ-21.02 | MS§21 | Snapshot fields (submission, platform, metric, value, definition/version, observed at, source, retrieval status, verification status, raw evidence ref) | 3 | DB | — | — | NOT_STARTED | |
| REQ-21.03 | MS§21 | Schedule: initial, periodic, denser near settlement, final, reduced for unresolved; quota-aware; batching | 3 | WK | — | — | NOT_STARTED | |
| REQ-21.04 | MS§21 | Distinguish raw/eligible/previously rewarded/newly rewardable/unverified/reversed views; platform definitions not assumed equal | 3 | BE | — | — | NOT_STARTED | |
| REQ-21.05 | MS§21 | Rules: no duplicate earnings from repeat snapshots; no negative payouts on decrease; outage ≠ deletion; no invented data; delayed data → reconciliation; deleted/edited content per rules; failures visible to ops | 3 | BE WK TST | — | — | NOT_STARTED | |

## §22 Reward calculation engine
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-22.01 | MS§22 | Deterministic, versioned, auditable, independently testable; integer paise; no floats; safe JSON bigints | 3 | BE TST | D-012 | — | NOT_STARTED | |
| REQ-22.02 | MS§22.1 | CPM formula (cumulative floor, per-content cap, newly eligible, min(per-creator, budget)) in DB transaction | 3 | BE DB | ledger | — | NOT_STARTED | |
| REQ-22.03 | MS§22.1 | CPM business rules: baseline, no pre-campaign views, earning window, precision across rounds, cumulative caps, excluded view records, corrections w/o altering settled, deterministic allocation order, no overspend under concurrency | 3 | BE TST | — | — | NOT_STARTED | |
| REQ-22.04 | MS§22.1 | Worked example: 125k views @ ₹100/1k, cap ₹10k, 5% fee → ₹9,500 | 3 | TST | — | — | NOT_STARTED | |
| REQ-22.05 | MS§22.2 | Fixed per post: reserve before guaranteeing; approval never silently fails on funded commitment | 3 | BE | — | — | NOT_STARTED | |
| REQ-22.06 | MS§22.3 | Retainer: per-cycle amount, deliverables, milestones, partial/all-or-nothing policy, cap, cumulative, reserve before activation | 3 | BE DB | — | — | NOT_STARTED | |
| REQ-22.07 | MS§22.4 | Pool: share by eligible views, largest-remainder paise, exact conservation; defined min eligibility, cutoff, zero views, ties, caps, unallocated, fraud holds, final settlement; no early pool promise | 3 | BE TST | — | — | NOT_STARTED | |

## §23 Budget & commercial rules
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-23.01 | MS§23 | Separate reward budget, brand fee, creator fee, processing costs, taxes, refundable funds, revenue | 3 | BE DB | — | — | NOT_STARTED | |
| REQ-23.02 | MS§23 | Configurable launch defaults (₹5,000 min budget, ₹100 min withdrawal, 10% brand, 5% creator, 8% agency, 30-min window, 30d tracking, 7d settlement, 3d hold) | 1 | DB BE | D-013 | — | NOT_STARTED | Settings table P1, used P3 |
| REQ-23.03 | MS§23 | No retroactive commercial changes | 3 | BE | rule versions | — | NOT_STARTED | |
| REQ-23.04 | MS§23 | Brand fee charged separately with explicit breakdown | 2 | FE BE | — | — | NOT_STARTED | |
| REQ-23.05 | MS§23 | Earned vs unearned fee recognition; refund rules | 3 | BE | ledger | — | NOT_STARTED | |
| REQ-23.06 | MS§23 | Budget invariant: funding = unallocated + reserved + allocated (exclusive buckets) | 3 | BE TST | — | — | NOT_STARTED | |
| REQ-23.07 | MS§23 | Never: negative budget, negative creator balance, duplicate allocation/settlement, spending unconfirmed funds, unauthorized adjustments, refunding owed funds | 3 | BE TST | — | — | NOT_STARTED | |
| REQ-23.08 | MS§23 | All budget changes reconcile with ledger | 3 | BE | — | — | NOT_STARTED | |

## §24 Financial ledger
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-24.01 | MS§24 | Immutable double-entry ledger; no balance-column payments | 3 | DB BE | — | — | NOT_STARTED | |
| REQ-24.02 | MS§24 | Chart of accounts (14 categories listed) | 3 | DB | accountant review | — | NOT_STARTED | |
| REQ-24.03 | MS§24 | Transaction fields (ID, entries, debit/credit, currency, amount, ref type/ID, idempotency key, created/effective, actor, calc version, audit metadata) | 3 | DB | — | — | NOT_STARTED | |
| REQ-24.04 | MS§24 | Debits = credits validated before posting; never edit/delete; compensating corrections | 3 | BE DB TST | — | — | NOT_STARTED | DB trigger + app check |
| REQ-24.05 | MS§24 | Event types (17 listed: funding, top-up, reservation/release, allocation, hold/release, fee recognition ×2, tax withholding, withdrawal reservation, payout complete/fail, refund/reversal, chargeback, manual adjustment) | 3 | BE | — | — | NOT_STARTED | Payment events wired P4 |
| REQ-24.06 | MS§24 | Balance projections derived only; ledger authoritative | 3 | BE | — | — | NOT_STARTED | |

## §25 Payment processing
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-25.01 | MS§25 | Payment provider abstraction | 4 | BE | — | — | NOT_STARTED | |
| REQ-25.02 | MS§25 | Funding flow: expiring quote → accept → provider order → checkout → verify evidence → signed webhook → dedupe → ledger → publishable → receipt/invoice | 4 | FE BE INT | Razorpay sandbox | — | NOT_STARTED | |
| REQ-25.03 | MS§25 | Frontend success never trusted | 4 | BE | — | — | NOT_STARTED | |
| REQ-25.04 | MS§25 | Payment states CREATED…DISPUTED | 4 | BE DB | — | — | NOT_STARTED | |
| REQ-25.05 | MS§25 | Handle duplicate/out-of-order webhooks, wrong amount, currency mismatch, bad signature, abandonment, delay, retries, refunds, partial refunds, chargebacks | 4 | BE TST | — | — | NOT_STARTED | |
| REQ-25.06 | MS§25 | No unlicensed custody; wallet = accounting record; production money blocked until arrangement confirmed | 4 | BE OPS | legal | — | NOT_STARTED | FEATURE_GATED by design |

## §26 Creator wallet & withdrawals
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-26.01 | MS§26 | Distinct balances (estimated, pending review, pending settlement, held, available, processing, withdrawn, reversed/adjusted) | 4 | FE BE | ledger | — | NOT_STARTED | |
| REQ-26.02 | MS§26 | Methods: Indian bank, UPI; collect beneficiary, account, IFSC, UPI ID, PAN, KYC; masked display | 4 | FE BE DB | provider | — | NOT_STARTED | |
| REQ-26.03 | MS§26 | Withdrawal workflow (validate identity/eligibility/balance/destination, fees, confirm, strong auth, transactional reserve, review, submit, provider events, success completes, failure releases, receipt+notify) | 4 | BE WK | RazorpayX sandbox | — | NOT_STARTED | |
| REQ-26.04 | MS§26 | Timeout → query by reference + reconcile; never auto-reissue | 4 | WK | — | — | NOT_STARTED | |
| REQ-26.05 | MS§26 | Prevent duplicates, concurrent overspend, withdrawal during hold, unverified destinations, unauthorized destination changes, repeat after ambiguous response | 4 | BE TST | — | — | NOT_STARTED | |
| REQ-26.06 | MS§26 | Extra verification + configurable cooling period on destination change | 4 | BE | — | — | NOT_STARTED | |

## §27 Settlement engine
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-27.01 | MS§27 | Scheduled settlement; default CPM tracking → 7d settlement → 3d hold → available (configurable) | 3 | WK BE | — | — | NOT_STARTED | |
| REQ-27.02 | MS§27 | Round fields (campaign, start/end, cutoff, rule version, records, gross, fees, deductions, net, hold release, status) | 3 | DB | — | — | NOT_STARTED | |
| REQ-27.03 | MS§27 | Idempotent, transactional, recoverable, auditable, retry-safe; re-closing changes nothing | 3 | WK TST | — | — | NOT_STARTED | |
| REQ-27.04 | MS§27 | Holds not released on timer if investigations/disputes/verification open; explicit hold reasons | 3 | BE | — | — | NOT_STARTED | |

## §28 Fraud detection & trust
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-28.01 | MS§28 | Explainable signals (12 listed); no single signal = fraud | 3 | BE WK | metrics | — | NOT_STARTED | |
| REQ-28.02 | MS§28 | Risk levels 0–29/30–59/60–100 configurable; separate confidence + evidence availability; not labeled as probability | 3 | BE | — | — | NOT_STARTED | |
| REQ-28.03 | MS§28 | Risk actions: low normal; medium warning/verification; high hold + investigation + recorded decision | 3 | BE | holds | — | NOT_STARTED | Hold ops P4 |
| REQ-28.04 | MS§28 | Admin fraud workspace (details, history, signals, score, evidence, related accounts, past investigations, notes, hold reason, actions, appeals) | 4 | FE BE | — | — | NOT_STARTED | |
| REQ-28.05 | MS§28 | Creator dispute of rejection/hold; meaningful reasons without exposing rules | 4 | FE BE | — | — | NOT_STARTED | |
| REQ-28.06 | MS§28 | No invasive tracking / unrelated personal data | X | BE | — | — | NOT_STARTED | |

## §29 Database design
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-29.01 | MS§29 | Identity & access tables (13) | 1 | DB | — | packages/database | VERIFIED | 13 identity tables; tests |
| REQ-29.02 | MS§29 | Organization tables (5) | 1 | DB | — | packages/database | VERIFIED | 5 org tables; tests |
| REQ-29.03 | MS§29 | Social integration tables (5) | 3 | DB | — | — | NOT_STARTED | |
| REQ-29.04 | MS§29 | Campaign tables (14) | 2 | DB | — | — | NOT_STARTED | |
| REQ-29.05 | MS§29 | Submission tables (7) | 3 | DB | — | — | NOT_STARTED | |
| REQ-29.06 | MS§29 | Earnings & financial tables (21) | 3/4 | DB | — | — | NOT_STARTED | Payments/payout tables P4 |
| REQ-29.07 | MS§29 | Risk & ops tables (18) | 1–4 | DB | — | packages/database | IN_PROGRESS | audit_logs, outbox_events, idempotency_records, feature_flags, platform_settings done; others later phases |
| REQ-29.08 | MS§29 | Key schema fields for campaign, submission, reward allocation, ledger entry, withdrawal | 2–4 | DB | — | — | NOT_STARTED | |
| REQ-29.09 | MS§29 | Constraints: FKs, unique content IDs, memberships, provider event IDs, scoped idempotency keys, positive amounts, valid currency, valid transitions, delete restrictions, version fields | X | DB TST | — | — | NOT_STARTED | |
| REQ-29.10 | MS§29 | Indexes incl. partial; UTC storage, Asia/Kolkata display; no cascade delete on financial records | X | DB | — | — | NOT_STARTED | |

## §30 REST API conventions
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-30.01 | MS§30 | Base `/api/v1`; nouns + explicit action endpoints | 1 | BE | — | apps/api | VERIFIED | /api/v1 |
| REQ-30.02 | MS§30 | Every API: request/response schema, auth, permission, ownership, rate limit, errors, idempotency, transaction boundary, tests | X | BE TST | — | — | NOT_STARTED | |
| REQ-30.03 | MS§30 | Standard success/error envelopes with requestId + timestamp | 1 | BE | — | apps/api/src/lib/http.ts | VERIFIED | Tested |
| REQ-30.04 | MS§30 | Correct HTTP codes (200…503); no stack traces/secrets | 1 | BE | — | apps/api error handler | VERIFIED | No stack traces; malformed ids/cursors/If-Match now 4xx (closure M-1, F-11), tested |

## §31 Authentication API
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-31.01 | MS§31 | register, login, logout, logout-all, refresh | 1 | BE | — | apps/api auth | VERIFIED | Tested incl. logout/logout-all after access-cookie expiry (closure F-1) |
| REQ-31.02 | MS§31 | email verification request/confirm | 1 | BE | email | apps/api auth | VERIFIED | Tested |
| REQ-31.03 | MS§31 | phone OTP request/verify | 1 | BE INT | provider | apps/api auth | FEATURE_GATED | FEATURE_DISABLED |
| REQ-31.04 | MS§31 | password forgot/reset/change | 1 | BE | — | apps/api auth + web | VERIFIED | forgot/reset/change tested (API + e2e); all reset links consumed on reset/change |
| REQ-31.05 | MS§31 | Google start/callback | 1 | BE INT | OAuth app | apps/api auth | FEATURE_GATED | FEATURE_DISABLED |
| REQ-31.06 | MS§31 | 2FA setup/verify/disable | 1 | BE | — | apps/api auth | FEATURE_GATED | FEATURE_DISABLED |
| REQ-31.07 | MS§31 | sessions list/delete | 1 | BE | — | apps/api auth | VERIFIED | Tested incl. cross-user 404 |
| REQ-31.08 | MS§31 | `/me`, PATCH `/me`, `/me/permissions`, `/me/workspaces`, `/me/workspaces/switch` | 1 | BE | — | apps/api me | VERIFIED | Tested |
| REQ-31.09 | MS§31 | Generic auth errors (anti-enumeration); rate limit login/reset/OTP; refresh rotation + family revocation | 1 | BE TST | Redis | apps/api auth | IN_PROGRESS | Generic errors, lockout, 429 tested in-process; client-IP derivation behind proxy wrong (G-01); OTP gated |

## §32 Creator API
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-32.01 | MS§32 | `/creators/me` GET/PATCH, dashboard, analytics, earnings, campaigns, applications, submissions, recommendations | 2 | BE | — | — | NOT_STARTED | analytics/earnings data P3 |
| REQ-32.02 | MS§32 | Bookmarks GET/POST/DELETE | 2 | BE | — | — | NOT_STARTED | |
| REQ-32.03 | MS§32 | `/creators/:id/public-profile` (privacy controls) | 2 | BE | — | — | NOT_STARTED | |
| REQ-32.04 | MS§32 | KYC POST/GET/resubmit | 4 | BE INT | KYC provider | — | NOT_STARTED | |
| REQ-32.05 | MS§32 | Payout accounts list/create/delete/set-default | 4 | BE | — | — | NOT_STARTED | |

## §33 Social account API
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-33.01 | MS§33 | social-accounts list/connect/callback/get/sync/reconnect/delete | 3 | BE | §18 | — | NOT_STARTED | |
| REQ-33.02 | MS§33 | `/content/resolve`, `/content/verify-ownership` | 3 | BE | §18 | — | NOT_STARTED | |
| REQ-33.03 | MS§33 | `/content/estimate` clearly hypothetical | 2 | BE | — | — | NOT_STARTED | Calculator use |

## §34 Organization & agency API
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-34.01 | MS§34 | Organizations CRUD | 1 | BE | — | apps/api organizations | IN_PROGRESS | Create/list/get/update tested; delete not built |
| REQ-34.02 | MS§34 | Members list/invite/update/remove; invitation accept/decline | 1 | BE | email | apps/api organizations | VERIFIED | List/invite/role change/remove/accept/decline tested; owner-grant guard; concurrent last-owner race guarded (F-4) |
| REQ-34.03 | MS§34 | Organization brands list/create/update | 1 | BE | — | - | NOT_STARTED | Table exists; endpoints not built |
| REQ-34.04 | MS§34 | Org dashboard, analytics, activity | 2 | BE | — | — | NOT_STARTED | |
| REQ-34.05 | MS§34 | Agency clients, client invitations, reports, analytics | 2 | BE | — | — | NOT_STARTED | |
| REQ-34.06 | MS§34 | Tenant isolation on all endpoints | X | BE TST | — | — | NOT_STARTED | |

## §35 Campaign API
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-35.01 | MS§35 | List (discovery query: search, platform, model, type, min budget, sort, limit, cursor; validated; stable tie-breakers), get, by-slug, create, patch, delete (eligible drafts only) | 2 | BE | — | — | NOT_STARTED | |
| REQ-35.02 | MS§35 | Lifecycle actions: submit-for-review, publish, schedule, pause, resume, close-submissions, end, cancel, archive, duplicate | 2 | BE | §16 | — | NOT_STARTED | cancel financial effects P4 |
| REQ-35.03 | MS§35 | rules, rule-versions, assets GET/POST/DELETE | 2 | BE | S3 | — | NOT_STARTED | |
| REQ-35.04 | MS§35 | analytics, budget, budget-history, creators, activity, export | 2/3 | BE | — | — | NOT_STARTED | |
| REQ-35.05 | MS§35 | funding quote/order, top-up quote/order | 4 | BE | §25 | — | NOT_STARTED | Quote endpoint P2 for estimate |
| REQ-35.06 | MS§35 | join, leave, membership | 2 | BE | §17 | — | NOT_STARTED | |
| REQ-35.07 | MS§35 | Funded campaigns preserved; draft budget ≠ confirmed funding | 2 | BE | — | — | NOT_STARTED | |

## §36 Application & submission API
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-36.01 | MS§36 | Applications: create, list, get, accept, decline, withdraw | 2 | BE | — | — | NOT_STARTED | |
| REQ-36.02 | MS§36 | Submissions: create (202/201), list per campaign, list mine, get | 3 | BE | §19 | — | NOT_STARTED | |
| REQ-36.03 | MS§36 | approve/reject (reasonCode)/request-clarification/withdraw/report with `expectedVersion` concurrency | 3 | BE TST | — | — | NOT_STARTED | |
| REQ-36.04 | MS§36 | comments GET/POST; metrics, reviews, history, earnings | 3 | BE | — | — | NOT_STARTED | |
| REQ-36.05 | MS§36 | appeals POST/GET | 4 | BE | — | — | NOT_STARTED | |
| REQ-36.06 | MS§36 | Creator identity from auth, never from body | 3 | BE TST | — | — | NOT_STARTED | |

## §37 Payments, wallet, settlement API
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-37.01 | MS§37 | payments get, org payments/transactions/invoices, invoice get/download, confirm, refund-requests | 4 | BE | — | — | NOT_STARTED | |
| REQ-37.02 | MS§37 | wallet, transactions, earnings, holds, summary | 3/4 | BE | ledger | — | NOT_STARTED | |
| REQ-37.03 | MS§37 | withdrawals quote/create/list/get/cancel; Idempotency-Key required; reserve before success response | 4 | BE TST | — | — | NOT_STARTED | |
| REQ-37.04 | MS§37 | settlement-rounds list/get/summary | 3 | BE | — | — | NOT_STARTED | |
| REQ-37.05 | MS§37 | Razorpay payment + payout webhooks | 4 | BE INT | sandbox | — | NOT_STARTED | |

## §38 Administration API
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-38.01 | MS§38 | dashboard; users list/get/suspend/reactivate | 1 | BE | — | - | NOT_STARTED | Admin endpoints Phase 4 |
| REQ-38.02 | MS§38 | campaigns list/approve/reject/suspend | 2 | BE | — | — | NOT_STARTED | |
| REQ-38.03 | MS§38 | kyc list/approve/reject | 4 | BE | — | — | NOT_STARTED | |
| REQ-38.04 | MS§38 | fraud-cases list/get/assign/resolve; payout-holds list/release/resolve | 4 | BE | — | — | NOT_STARTED | |
| REQ-38.05 | MS§38 | withdrawals list/approve/reject/reconcile; refunds list/approve/reject | 4 | BE | — | — | NOT_STARTED | |
| REQ-38.06 | MS§38 | ledger accounts/transactions/get; adjustment requests + approve (maker-checker) | 3/4 | BE | — | — | NOT_STARTED | |
| REQ-38.07 | MS§38 | reconciliation list/run; revenue; reports; audit-logs | 3/4 | BE | — | — | NOT_STARTED | audit-logs P1 |
| REQ-38.08 | MS§38 | webhooks list/reprocess; jobs list/get/retry | 3 | BE | — | — | NOT_STARTED | |
| REQ-38.09 | MS§38 | settings GET/PATCH; feature-flags GET/PATCH | 1 | BE | — | - | NOT_STARTED | Tables + seed exist; admin endpoints Phase 4 |
| REQ-38.10 | MS§38 | Recorded reasons + permission checks on admin actions; independent approval for high-risk finance | X | BE | — | — | NOT_STARTED | |

## §39 Reliability & idempotency
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-39.01 | MS§39 | 14-step sensitive mutation pipeline | 1 | BE | — | apps/api/src/lib/idempotency.ts, audit.ts | IN_PROGRESS | Auth, validation, permission, idempotency, transaction, audit, outbox done; row locking for financial ops in Phase 3 |
| REQ-39.02 | MS§39 | Same key + payload → same result; different payload → conflict | 1 | BE TST | idempotency_records | apps/api idempotency | VERIFIED | Replay + conflict tested |
| REQ-39.03 | MS§39 | No DB tx open across slow external calls; transactional outbox; idempotent consumers | 1 | BE WK | — | apps/worker relay | VERIFIED | Outbox + idempotent relay tested |
| REQ-39.04 | MS§39 | Domain error codes (31 listed) + user-facing messages | 1 | BE FE | contracts | packages/contracts/src/errors.ts | IMPLEMENTED_UNVERIFIED | 29 MS codes + 10 generic codes (need approval); spec lists 29, not 31 |

## §40 Background jobs
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-40.01 | MS§40 | BullMQ + Redis, separate workers | 1 | WK OPS | — | apps/worker | DEFERRED_WITH_REASON | Phase 1 worker is a Postgres outbox poller; BullMQ needs Redis (D-015), Phase 3 |
| REQ-40.02 | MS§40 | 22 named queues | 2–4 | WK | — | — | NOT_STARTED | Each added in owning phase |
| REQ-40.03 | MS§40 | Per-job: op ID, input validation, retry, backoff+jitter, timeout, idempotent, failure log, DLQ, monitoring, authorized manual retry, safe shutdown | 1 | WK | — | — | NOT_STARTED | Framework P1 |
| REQ-40.04 | MS§40 | No blind financial retry after ambiguous result; tolerate duplicate delivery; DB constraints for integrity | 3 | WK TST | — | — | NOT_STARTED | |

## §41 Notifications
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-41.01 | MS§41 | Channels: in-app, email, optional SMS (security), future push | 2 | BE WK INT | SES / SMS | — | NOT_STARTED | SMS FEATURE_GATED |
| REQ-41.02 | MS§41 | 24 notification types | 2–4 | BE | — | — | NOT_STARTED | Each wired in owning phase |
| REQ-41.03 | MS§41 | API: list, unread-count, read, read-all, delete, preferences GET/PATCH | 2 | BE FE | — | — | NOT_STARTED | |
| REQ-41.04 | MS§41 | Dedup; no private financial info on wrong channels; real-time or efficient polling; DB truth | 2 | BE | — | — | NOT_STARTED | |

## §42 Analytics & reporting
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-42.01 | MS§42 | Explicit formulas; approval rate, reward utilization, effective CPM (state fee inclusion); null on zero denominator | 3 | BE TST | — | — | NOT_STARTED | |
| REQ-42.02 | MS§42 | Creator metrics (9 listed) | 3 | BE FE | — | — | NOT_STARTED | |
| REQ-42.03 | MS§42 | Admin business metrics (20 listed); GMV ≠ revenue ≠ profit | 4 | BE FE | — | — | NOT_STARTED | |

## §43 Admin control panel
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-43.01 | MS§43 | Dashboard (13 metrics incl. integration health, job failures, reconciliation alerts) | 4 | FE BE | — | — | NOT_STARTED | |
| REQ-43.02 | MS§43 | Configuration of 15 settings (minimums, commissions, waivers, platforms, models, windows, schedules, holds, fraud thresholds, categories, maintenance, flags) | 1 | FE BE DB | — | — | NOT_STARTED | Storage + basic UI P1 |
| REQ-43.03 | MS§43 | Versioned financial config; prospective only; financial impact preview before fee changes | 3 | BE FE | — | — | NOT_STARTED | |

## §44 Additional marketplace features
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-44.01 | MS§44 | Agency: multi-client workspaces, client invites, verification, team permissions | 2 | FE BE | §34 | — | NOT_STARTED | |
| REQ-44.02 | MS§44 | Agency: configurable fee tiers | 3 | BE | ledger | — | NOT_STARTED | FEATURE_GATED until P3 (D-003) |
| REQ-44.03 | MS§44 | Agency: cross-campaign analytics, client reports, directory | 2/3 | FE BE | — | — | NOT_STARTED | |
| REQ-44.04 | MS§44 | Creator: public profiles w/ privacy, portfolio, bookmarks, recommendations | 2 | FE BE | — | — | NOT_STARTED | |
| REQ-44.05 | MS§44 | Creator: opt-in leaderboard, verified achievements | 2 | FE BE | — | — | NOT_STARTED | Needs real data P3 |
| REQ-44.06 | MS§44 | Referral links; rewards w/ eligibility, anti-abuse, payout rules, budget backing | 2 | FE BE | ledger | — | NOT_STARTED | Links P2, rewards FEATURE_GATED |
| REQ-44.07 | MS§44 | Creator education resources, community integration (DS: Discord/Whop) | 2 | FE | decision | — | NOT_STARTED | |
| REQ-44.08 | MS§44 | Brand: featured placement, verified brand program, duplication, templates, saved creator lists, private invites, advanced reporting | 2 | FE BE | — | — | NOT_STARTED | Paid placement FEATURE_GATED |
| REQ-44.09 | MS§44 | Brand: managed services, subscription tiers | 4 | FE BE | pricing decision | — | NOT_STARTED | FEATURE_GATED |
| REQ-44.10 | MS§44 | Support: help center, FAQs, tickets, status, history, attachments, internal notes, escalation, dispute mgmt, copyright reporting, resolution history | 2 | FE BE DB | — | — | NOT_STARTED | |

## §45 Security
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-45.01 | MS§45 | Protect vs SQLi, XSS, CSRF, broken access, IDOR, mass assignment, SSRF, open redirect, credential stuffing, brute force, OAuth callback attacks, session fixation, token theft, webhook replay, financial races, malicious uploads, tenant leaks, API abuse | X | BE FE TST | — | — | NOT_STARTED | |
| REQ-45.02 | MS§45 | HTTPS, strict validation, secure cookies, CSP, CORS allowlist, rate limits, hashing, secret mgmt, encrypted OAuth creds, restricted DB access, least-privilege IAM, restricted admin, dep scanning, security audit logs | X | BE OPS | — | — | NOT_STARTED | |
| REQ-45.03 | MS§45 | Private S3, presigned up/download; validate size, MIME, signature, filename, malware status; no permanent public URLs for sensitive docs | 2 | BE INT | S3 | — | NOT_STARTED | Malware scan needs provider |
| REQ-45.04 | MS§45 | Data protection: minimization, privacy settings, data export, deletion requests, retention, token revocation, financial retention, redacted logs | 4 | BE FE | — | — | NOT_STARTED | Log redaction P1 |
| REQ-45.05 | MS§45 | Never log passwords, tokens, full bank/ID numbers, payment creds, provider secrets | 1 | BE TST | — | apps/api pino redact, worker | IN_PROGRESS | Cookies/auth/CSRF/referer/token URLs redacted (log-capture test); outbox tokens erased after send; full audit Phase 4 |

## §46 India-specific
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-46.01 | MS§46 | INR, UPI, Indian bank transfers, Indian currency formatting (lakh/crore grouping), Indian phone numbers, Asia/Kolkata | 1 | FE BE | — | packages/utilities/src/money.ts | IN_PROGRESS | INR paise + Indian grouping tested; UPI/bank Phase 4 |
| REQ-46.02 | MS§46 | GST-compatible billing, TDS handling, configurable tax engine (no hardcoding), invoice-grade records | 4 | BE | CA/legal approval | — | NOT_STARTED | |
| REQ-46.03 | MS§46 | PAN verification, KYC | 4 | INT | provider | — | NOT_STARTED | |
| REQ-46.04 | MS§46 | Indian advertising disclosures, creator content rights, data protection (DPDP) | 2/4 | FE BE DOC | legal | — | NOT_STARTED | |
| REQ-46.05 | MS§46 | Open legal questions documented (who supplies service, who invoices, marketplace tax, withholding, fee tax, credit notes, registration) | 1 | DOC | — | — | NOT_STARTED | COMPLIANCE_CHECKLIST.md |
| REQ-46.06 | MS§46, DS§13 | Tamil and Hindi variants later (i18n-ready) | 1 | FE | — | — | NOT_STARTED | i18n scaffolding P1, translations deferred |

## §47 Testing strategy
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-47.01 | MS§47 | Tooling: Vitest/Jest, Supertest, Testcontainers, Playwright, property-based, visual regression, k6 | 1 | TST | Docker | vitest, supertest, playwright, axe | IN_PROGRESS | Testcontainers replaced by embedded-postgres locally (D-015, needs sign-off) |
| REQ-47.02 | MS§47 | Real isolated Postgres for tx/concurrency tests; not only mocks | 3 | TST | Docker | — | NOT_STARTED | |
| REQ-47.03 | MS§47 | 16 mandatory financial test scenarios | 3/4 | TST | — | — | NOT_STARTED | Split per row when implemented |
| REQ-47.04 | MS§47 | 29 additional functional tests | 1–4 | TST | — | — | NOT_STARTED | |
| REQ-47.05 | MS§47 | 9 property-based financial invariants | 3 | TST | — | — | NOT_STARTED | |
| REQ-47.06 | MS§47 | Very high coverage for financial, reward, authorization logic | 3 | TST | — | — | NOT_STARTED | |

## §48 End-to-end acceptance
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-48.01 | MS§48 | Automated CPM E2E (₹50k budget, 10%/5% fees, ₹100 CPM, ₹10k cap; ends at ₹4,500 available, ₹40,000 remaining; replay unchanged) with FE/API/DB/ledger agreement | 4 | TST | all | — | NOT_STARTED | |
| REQ-48.02 | MS§48 | Equivalent E2E for fixed post, retainer, pool | 4 | TST | all | — | NOT_STARTED | |

## §49 Performance & scalability
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-49.01 | MS§49 | SSR public pages, caching, image optimization, lazy media, code splitting, cursor pagination, efficient queries, batch social calls, background analytics, Redis read cache, CDN | X | FE BE | — | — | NOT_STARTED | |
| REQ-49.02 | MS§49 | Cached values never authoritative for financial writes | 3 | BE | — | — | NOT_STARTED | |
| REQ-49.03 | MS§49 | Targets: LCP ≤2.5s, INP ≤200ms, CLS ≤0.1 (p75), API p95 <300ms; measured not invented | 4 | TST | — | — | NOT_STARTED | |
| REQ-49.04 | MS§49 | Scalability plan 1k/10k/100k/1M creators; no unproven claims | 4 | DOC | — | — | NOT_STARTED | |

## §50 Observability
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-50.01 | MS§50 | JSON logs, correlation IDs, error reporting | 1 | BE WK | — | apps/api | IN_PROGRESS | JSON logs + request IDs; error reporting (Sentry) Phase 4 |
| REQ-50.02 | MS§50 | Metrics: API latency, DB connections, queue depth, job failures, payment events, provider rate limits, reconciliation alerts | 4 | OPS | — | — | NOT_STARTED | |
| REQ-50.03 | MS§50 | `/health/live`, `/health/ready`; detailed info protected | 1 | BE | — | GET /api/v1/health/live, /health/ready | VERIFIED | Tested |
| REQ-50.04 | MS§50 | Alerts (8 conditions listed) | 4 | OPS | — | — | NOT_STARTED | |
| REQ-50.05 | MS§50 | Incident response + recovery docs; block money movement on material inconsistency | 4 | DOC BE | — | — | NOT_STARTED | |

## §51 Environments
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-51.01 | MS§51 | Dev/staging/prod isolated (DB, Redis, creds, buckets, keys, OAuth apps, webhooks) | 1 | OPS | — | — | NOT_STARTED | Dev only locally; staging/prod P4 |
| REQ-51.02 | MS§51 | Never real payouts from dev/staging | X | BE OPS | — | — | NOT_STARTED | |
| REQ-51.03 | MS§51 | Deterministic sandbox adapters: payments, payouts, social metrics, email, identity; labeled; no silent fallback in prod | 1–4 | BE | — | — | NOT_STARTED | Email P1; others in owning phase |
| REQ-51.04 | MS§51 | `.env.example` documented, no secrets | 1 | OPS | — | .env.example | VERIFIED | No secrets; config validated at boot |

## §52 UI QA
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-52.01 | MS§52 | Per-page checklist (reference compare, type, spacing, layout, dimensions, consistency, responsive, a11y, nav, buttons, inputs, API, loading/empty/error) | X | TST | — | — | NOT_STARTED | |
| REQ-52.02 | MS§52 | Playwright screenshots + visual regression | 1 | TST | — | — | NOT_STARTED | |
| REQ-52.03 | MS§52 | Prohibited defects list (14) enforced | X | TST | — | — | NOT_STARTED | |

## §53 Roadmap acceptance criteria
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-53.01 | MS§53, EP§4 | Documented acceptance criteria per phase (EP §4 criteria adopted) | X | DOC | D-003 | DEVELOPMENT_PROGRESS.md | IN_PROGRESS | |
| REQ-53.02 | MS§53 | No production real money just because it compiles | 4 | OPS | — | — | NOT_STARTED | |

## §54 Final deliverables
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-54.01 | MS§54 | 31 deliverables (source, apps, schema, migrations, seed, workers, API docs, OpenAPI, diagrams, design system, auth, permissions, marketplace, builder, creator/brand/agency/admin apps, reward engine, ledger, payments, withdrawals, fraud, analytics, notifications, tests, Docker, deploy, backup/recovery, env docs, integration guide, security/compliance checklist, limitations report) | 4 | all | — | — | NOT_STARTED | Final audit checks each |
| REQ-54.02 | MS§54 | Dev test accounts per role via safe seed; no production default passwords | 1 | DB OPS | — | packages/database/src/seed.ts | IN_PROGRESS | Safe seed (roles, flags OFF); per-role test accounts not seeded |

## §55 Definition of done
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-55.01 | MS§55 | DoD: UI, API, persistence, logic, authz, validation, errors, loading, empty, audit, tests pass, responsive, docs, deps identified | X | — | — | — | NOT_STARTED | Applied to every row |
| REQ-55.02 | MS§55 | Payment DoD extras: verified provider, approved commercial use, reconciliation, idempotency, tx boundaries, concurrency, recovery, audit, regulatory approval | 4 | — | — | — | NOT_STARTED | |
| REQ-55.03 | MS§55 | Honest test reporting; no "zero bugs / fully secure" claims | X | DOC | — | — | NOT_STARTED | |

## §56 Final instructions
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-56.01 | MS§56 | Prohibitions: no shortcuts, hardcoded logic, localStorage finance DB, disconnected FE, fabricated integrations, simulated prod payments, dummy buttons, ignored errors, TODO core features, trusted client calcs, exposed creds, unverified payouts, silent financial edits, silent feature removal, needless complexity | X | all | — | — | NOT_STARTED | Review checklist each phase |
| REQ-56.02 | MS§56 | Unavailable deps → tested boundary, labeled, prod disabled; ambiguity → sensible default + DECISIONS entry | X | DOC | — | DECISIONS.md | IN_PROGRESS | |
| REQ-56.03 | MS§56 | Priority: financial correctness > security > logic > functionality > UX > performance > scalability > maintainability | X | — | — | — | NOT_STARTED | |

## Embedded design spec (DS) — items not covered above
| ID | § | Requirement | Ph | Layers | Deps | Location | Status | Evidence / Notes |
|---|---|---|---|---|---|---|---|---|
| REQ-DS.01 | DS§1 | Honesty tags Observed/Inferred/Proposed carried into REFERENCE_ANALYSIS | 1 | DOC | — | — | NOT_STARTED | |
| REQ-DS.02 | DS§2 | Two surfaces/moods: light marketing, dark dense creator app; content-as-decoration; plain-English copy | 1 | FE | D-007 | layouts | IMPLEMENTED_UNVERIFIED | Light marketing, dark creator, light brand/admin |
| REQ-DS.03 | DS§3.4 | Palette swappable by changing brand variables only; contrast rules when swapping | 1 | FE | — | tokens.css | IMPLEMENTED_UNVERIFIED | Swap brand variables only |
| REQ-DS.04 | DS§8 | Creator Home: lifetime earned + Withdraw, 4 stat tiles, active campaigns list rows (thumbnail, source badge, rate badge, counts, Submit, menu) | 2 | FE BE | — | — | NOT_STARTED | |
| REQ-DS.05 | DS§8 | Creator Drafts (resumable applications/submissions) | 2 | FE BE | D-005 | — | NOT_STARTED | |
| REQ-DS.06 | DS§9 | Brand home proposal: spend vs budget, views, approvals due, top creators, live bot flags | 2 | FE BE | — | — | NOT_STARTED | Overlaps REQ-14 |
| REQ-DS.07 | DS§9 | Brand Finance: balance, escrow held (wording must not imply custody — §25), fees, invoices, top-up | 4 | FE BE | legal | — | NOT_STARTED | |
| REQ-DS.08 | DS§9 | Applications screen: creator profile, stats, Accept/Decline | 2 | FE BE | — | — | NOT_STARTED | |
| REQ-DS.09 | DS§11 | Fonts via next/font; next-themes with data-theme | 1 | FE | — | layout.tsx | IN_PROGRESS | next/font yes; data-theme via own component, not next-themes |
| REQ-DS.10 | DS§13 | Own logo/name/illustrations; local touches (INR, UPI icons, Indian examples) | 1 | FE | brand decision | Logo | IN_PROGRESS | Placeholder mark (D-017); INR formatting |
| REQ-DS.11 | DS§11 | Video player with timestamped comments for review | 3 | FE | — | — | NOT_STARTED | Links REQ-20.01 |
