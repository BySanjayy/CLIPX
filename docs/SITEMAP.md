# CLIPX - Sitemap

**Status:** Phase 1 planning document (REQ-03.05). No route is implemented yet.
**Date:** 2026-11-27
**Authority:** MS §9 route list is authoritative (D-005). Build phase per `FEATURE_MATRIX.md` (D-003). Fine-grained permissions will be defined in `PERMISSIONS_MATRIX.md` (REQ-03.10); the role column below is the workspace-level gate only, and backend enforcement is always required (MS §11).

## Legend

**Auth:** `Guest` = public, no session needed - `Auth` = any signed-in user - `Creator` - `Brand` (member of a brand organization; role noted when the spec implies one) - `Agency` - `Admin` (LIMAT staff; sub-role proposed, to be confirmed in PERMISSIONS_MATRIX.md).

**Phase 1 status** (Phase 1 builds public marketing pages, auth foundations and app shells only):

| Code | Meaning |
|---|---|
| `BUILT` | Functional page with original copy and real behaviour; no fake data |
| `BUILT-PARTIAL` | Page built; sections that need real data/content are hidden until available (MS §10.1, §52) |
| `AUTH-FDN` | Working auth foundation page backed by real API (sandbox email/OTP adapters in dev, REQ-51.03) |
| `SHELL` | Layout, navigation and an explicit "not yet available" state; no dummy buttons (REQ-08.17); route behind feature flag, hidden from nav (REQ-09.X01) |
| `GATED` | Route returns a feature-gated / not-found response; not linked |

Total MS §9 routes: 28 public (21 + 7 legal) + 10 auth + 22 creator + 23 brand + 9 agency + 27 admin = **119** (counted from MS L576-L728).

---

## 1. Public website (MS §9, §10)

| Route | Purpose | Auth | REQ | Build phase | Phase 1 status |
|---|---|---|---|---|---|
| `/` | Homepage: announcement, nav, hero, CTAs, logo wall, featured campaigns, bento, 3 steps, reward-model comparison, trust, dashboard previews, testimonials, calculator, FAQ, CTA, footer (MS §10.1) | Guest | 09.P01, 10.01-10.04 | 1 | BUILT-PARTIAL (logo wall, testimonials, featured campaigns hidden or labelled demo until real) |
| `/discover` | Public campaign marketplace with search/sort/filters (MS §10.2) | Guest | 09.P02, 10.05-10.09 | 2 | SHELL |
| `/campaigns/[slug]` | Public campaign details (MS §10.4); private campaigns never resolvable (MS §17) | Guest | 09.P03, 10.11-10.13 | 2 | GATED |
| `/creators` | Marketing page for creators | Guest | 09.P04 | 1 | BUILT-PARTIAL (no testimonials until real) |
| `/brands` | Marketing page for brands | Guest | 09.P05 | 1 | BUILT |
| `/agencies` | Marketing page for agencies | Guest | 09.P06 | 1 | BUILT-PARTIAL (verified agency logos hidden until real) |
| `/pricing` | Businesses/Creators toggle; Standard vs Verified (MS §9, DS §7.4) | Guest | 09.P07 | 1 | BUILT (values read from versioned settings, labelled test until approved, D-013) |
| `/how-it-works` | Explains core loop (MS §4) | Guest | 09.P08 | 1 | BUILT |
| `/about` | Company page (LIMAT parent) | Guest | 09.P09 | 1 | BUILT (company facts: decision needed) |
| `/success-stories` | Real customer stories | Guest | 09.P10 | 1 | BUILT-PARTIAL - empty state until real stories exist (PRD Q9) |
| `/leaderboard` | Opt-in creator leaderboard (MS §44) | Guest | 09.P11 | 2 | GATED |
| `/earnings-calculator` | Hypothetical earnings estimate, clearly labelled (MS §33) | Guest | 09.P12 | 1 | BUILT (calls backend pricing/estimate endpoint) |
| `/resources` | Resource hub (education, guides) | Guest | 09.P13 | 1 | BUILT (content source decision, PRD Q10) |
| `/blog` | Article index | Guest | 09.P14 | 1 | BUILT |
| `/blog/[slug]` | Article layout: breadcrumb, date, read time, TOC, read next, CTA (DS §7.6) | Guest | 09.P14 | 1 | BUILT |
| `/help` | Searchable help center (MS §44) | Guest | 09.P15 | 2 | SHELL |
| `/help/[article]` | Help article | Guest | 09.P15 | 2 | SHELL |
| `/contact` | Contact form | Guest | 09.P16 | 1 | BUILT (email via sandbox adapter outside prod) |
| `/book-demo` | Demo request (DS "Book a Call" CTA) | Guest | 09.P17 | 1 | BUILT |
| `/brand-kit` | CLIPX brand assets, swatches, do/don't (DS §7.5) | Guest | 09.P18 | 1 | BUILT (placeholder wordmark) |
| `/status` | Platform status (MS §50 health) | Guest | 09.P19 | 4 | SHELL |
| `/legal/terms` | Terms | Guest | 09.P20 | 1 | BUILT route; text needs legal approval before release (no placeholder text in released screens, MS §52) |
| `/legal/privacy` | Privacy policy (DPDP, MS §46) | Guest | 09.P20 | 1 | same as above |
| `/legal/copyright` | Copyright policy / reporting | Guest | 09.P20 | 1 | same as above |
| `/legal/refund-policy` | Refund policy | Guest | 09.P20 | 1 | same as above |
| `/legal/creator-agreement` | Creator agreement | Guest | 09.P20 | 1 | same as above |
| `/legal/campaign-policy` | Campaign policy (accepted in builder step 8, MS §15) | Guest | 09.P20 | 1 | same as above |
| `/legal/community-guidelines` | Community guidelines | Guest | 09.P20 | 1 | same as above |

## 2. Authentication (MS §9, §11, §31)

| Route | Purpose | Auth | REQ | Build phase | Phase 1 status |
|---|---|---|---|---|---|
| `/login` | Email+password, Google sign-in | Guest | 09.A01, 31.01, 31.05 | 1 | AUTH-FDN (Google needs OAuth app) |
| `/register` | Choose creator or brand | Guest | 09.A02 | 1 | AUTH-FDN |
| `/register/creator` | Creator account (MS §12 step 1 fields) | Guest | 09.A02, 12.01 | 1 | AUTH-FDN |
| `/register/brand` | Brand account + organization | Guest | 09.A02 | 1 | AUTH-FDN |
| `/verify-email` | Email verification | Guest / Auth | 09.A03, 31.02 | 1 | AUTH-FDN |
| `/verify-phone` | Phone OTP where required | Auth | 09.A04, 31.03 | 1 | AUTH-FDN (provider-dependent; disabled when no approved provider) |
| `/forgot-password` | Request reset (anti-enumeration) | Guest | 09.A05, 31.04 | 1 | AUTH-FDN |
| `/reset-password` | Set new password via token | Guest | 09.A05 | 1 | AUTH-FDN |
| `/onboarding` | Creator onboarding steps 2-5 (MS §12) | Auth | 09.A06, 12.02-12.05 | 2 | SHELL |
| `/invite/[token]` | Accept org/agency/private-campaign invite | Guest / Auth | 09.A07, 34.02 | 1 | AUTH-FDN (org invites; private-campaign invites Phase 2) |

## 3. Creator application (MS §9, §12-§13, §17-§21, §26) - default dark theme (D-007)

| Route | Purpose | Auth | REQ | Build phase | Phase 1 status |
|---|---|---|---|---|---|
| `/creator` | Creator home dashboard (MS §13) | Creator | 09.C01, 13.* | 2 (financial tiles 3) | SHELL |
| `/creator/discover` | Discover inside app (DS §8 layout) | Creator | 09.C02 | 2 | SHELL |
| `/creator/campaigns` | Joined campaigns | Creator | 09.C03 | 2 | SHELL |
| `/creator/campaigns/[id]` | Joined campaign detail + submit entry | Creator (member) | 09.C03 | 2 | SHELL |
| `/creator/applications` | Application list and states (MS §17) | Creator | 09.C04 | 2 | SHELL |
| `/creator/submissions` | Submissions; tabs Clips/Retainer; Approved/Pending/Rejected/Deleted; drafts tab (D-005) | Creator | 09.C05 | 3 (drafts tab 2) | SHELL |
| `/creator/submissions/[id]` | Submission detail, review history, earnings state | Creator (owner) | 09.C05 | 3 | SHELL |
| `/creator/submit` | Submit content URL (MS §19) | Creator | 09.C06 | 3 | SHELL |
| `/creator/analytics` | Platform/date filters, metric tiles, charts | Creator | 09.C07 | 3 | SHELL |
| `/creator/earnings` | Lifetime, time tiles, settlement timeline | Creator | 09.C08 | 3 | SHELL |
| `/creator/wallet` | Distinct balances (MS §26) | Creator | 09.C09 | 4 | SHELL |
| `/creator/withdrawals` | Withdrawal requests and states | Creator | 09.C09 | 4 | SHELL |
| `/creator/transactions` | Ledger-derived transaction history | Creator | 09.C09 | 4 | SHELL |
| `/creator/social-accounts` | Connect/reconnect/disconnect accounts (MS §12 step 3) | Creator | 09.C10 | 3 | SHELL |
| `/creator/profile` | Public profile + privacy controls | Creator | 09.C11 | 2 | SHELL |
| `/creator/notifications` | Notification list | Creator | 09.C12 | 2 | SHELL |
| `/creator/referrals` | Referral programme (DS "Partners", D-005); rewards gated | Creator | 09.C13 | 2 (rewards 3/4) | SHELL |
| `/creator/support` | Tickets and help | Creator | 09.C14 | 2 | SHELL |
| `/creator/settings` | Tabs Profile / Accounts / Notifications; leaderboard toggle | Creator | 09.C15 | 2 | SHELL |
| `/creator/settings/security` | Password, 2FA, sessions | Creator | 09.C16, 31.06-31.07 | 1 | AUTH-FDN |
| `/creator/settings/payouts` | Bank / UPI destinations, masked (MS §26) | Creator | 09.C17 | 4 | SHELL |
| `/creator/settings/verification` | KYC / PAN (MS §46) | Creator | 09.C18 | 4 | SHELL |

## 4. Brand application (MS §9, §14-§17, §20, §25) - default light theme

| Route | Purpose | Auth | REQ | Build phase | Phase 1 status |
|---|---|---|---|---|---|
| `/brand` | Brand dashboard (MS §14) | Brand | 09.B01 | 2 (financial metrics 3) | SHELL |
| `/brand/campaigns` | Campaign list | Brand | 09.B02 | 2 | SHELL |
| `/brand/campaigns/new` | 8-step builder (MS §15) | Brand (owner/admin) | 09.B02 | 2 | SHELL |
| `/brand/campaigns/[id]` | Campaign overview (DS "Details" tab) | Brand | 09.B02 | 2 | SHELL |
| `/brand/campaigns/[id]/edit` | Edit draft / new rule version | Brand (owner/admin) | 09.B02 | 2 | SHELL |
| `/brand/campaigns/[id]/analytics` | Campaign analytics (MS §42) | Brand | 09.B03 | 3 | SHELL |
| `/brand/campaigns/[id]/submissions` | Review workspace (MS §20) | Brand (owner/admin/moderator) | 09.B04 | 3 | SHELL |
| `/brand/campaigns/[id]/creators` | Campaign creators | Brand | 09.B05 | 2 | SHELL |
| `/brand/campaigns/[id]/applications` | Applicant review (MS §17) | Brand (owner/admin/moderator) | 09.B05 | 2 | SHELL |
| `/brand/campaigns/[id]/billing` | Funding, top-up, campaign payments (DS "Finance" tab) | Brand (owner/admin) | 09.B06 | 4 | SHELL |
| `/brand/campaigns/[id]/settings` | Campaign settings, lifecycle actions | Brand (owner/admin) | 09.B06 | 4 per matrix (lifecycle actions 2) | SHELL |
| `/brand/submissions` | Cross-campaign submission queue | Brand | 09.B07 | 3 | SHELL |
| `/brand/creators` | All/Active/Banned, search, filter, grid/list, export | Brand | 09.B08 | 2 | SHELL |
| `/brand/analytics` | Brand-wide analytics | Brand | 09.B09 | 3 | SHELL |
| `/brand/payouts` | Creator payouts made from brand campaigns | Brand | 09.B10 | 4 | SHELL |
| `/brand/billing` | Funding, fees, top-up (DS "Finance"; no custody wording, MS §25) | Brand (owner/admin) | 09.B11 | 4 | SHELL |
| `/brand/transactions` | Brand transactions | Brand (owner/admin/analyst) | 09.B11 | 4 | SHELL |
| `/brand/invoices` | Receipts and invoices (MS §46) | Brand (owner/admin) | 09.B11 | 4 | SHELL |
| `/brand/team` | Members, invites, roles | Brand (owner/admin) | 09.B12, 34.02 | 1 | BUILT (org foundation) |
| `/brand/organizations` | Organizations and brands; workspace switching | Brand | 09.B12, 34.01, 34.03 | 1 | BUILT (org foundation) |
| `/brand/notifications` | Notifications | Brand | 09.B13 | 2 | SHELL |
| `/brand/settings` | Brand settings | Brand (owner/admin) | 09.B13 | 2 | SHELL |
| `/brand/support` | Support | Brand | 09.B13 | 2 | SHELL |

## 5. Agency application (MS §9, §44)

| Route | Purpose | Auth | REQ | Build phase | Phase 1 status |
|---|---|---|---|---|---|
| `/agency` | Agency home | Agency | 09.G01 | 2 | SHELL |
| `/agency/clients` | Client list, invitations | Agency (owner/manager) | 09.G01 | 2 | SHELL |
| `/agency/clients/[id]` | Client workspace | Agency (assigned) | 09.G01 | 2 | SHELL |
| `/agency/campaigns` | Campaigns across clients | Agency | 09.G02 | 2 | SHELL |
| `/agency/analytics` | Cross-campaign analytics | Agency | 09.G02 | 2 (real metrics 3) | SHELL |
| `/agency/billing` | Agency billing, fee tier (gated) | Agency (owner) | 09.G03 | 4 | SHELL |
| `/agency/team` | Team permissions | Agency (owner) | 09.G04 | 2 | SHELL |
| `/agency/reports` | Client-level reports | Agency | 09.G02 | 2 | SHELL |
| `/agency/settings` | Agency settings, verification | Agency (owner) | 09.G04 | 2 | SHELL |

## 6. Administration (MS §9, §38, §43) - stronger auth / 2FA mandatory (MS §11)

Sub-roles below are **proposed** from MS §11 role names; confirm in PERMISSIONS_MATRIX.md.

| Route | Purpose | Auth (proposed) | REQ | Build phase | Phase 1 status |
|---|---|---|---|---|---|
| `/admin` | Ops dashboard (13 metrics, MS §43) | Admin (any) | 09.D01 | 4 | SHELL |
| `/admin/users` | Users list/get/suspend/reactivate | Platform admin | 09.D02, 38.01 | 1 | BUILT (foundation) |
| `/admin/creators` | Creator accounts | Platform admin, support | 09.D02 | 1 | BUILT (foundation) |
| `/admin/brands` | Brand orgs | Platform admin, support | 09.D02 | 1 | BUILT (foundation) |
| `/admin/agencies` | Agencies, verification | Platform admin | 09.D02 | 1 | BUILT (foundation) |
| `/admin/campaigns` | Campaign approval/reject/suspend | Platform admin | 09.D03, 38.02 | 2 | SHELL |
| `/admin/submissions` | Submission oversight | Platform admin, risk reviewer | 09.D03 | 2 | SHELL |
| `/admin/fraud` | Fraud workspace (MS §28) | Risk reviewer | 09.D04 | 4 | SHELL |
| `/admin/disputes` | Disputes / appeals | Risk reviewer, support | 09.D04 | 4 | SHELL |
| `/admin/kyc` | KYC review (support cannot reveal identity docs, MS §11) | Risk reviewer | 09.D05 | 4 | SHELL |
| `/admin/payments` | Brand payments | Finance admin | 09.D06 | 4 | SHELL |
| `/admin/withdrawals` | Withdrawal approval / reconcile | Finance admin | 09.D06 | 4 | SHELL |
| `/admin/payout-holds` | Hold release / resolve | Finance admin, risk reviewer | 09.D06 | 4 | SHELL |
| `/admin/refunds` | Refund approval | Finance admin | 09.D06 | 4 | SHELL |
| `/admin/ledger` | Ledger accounts/transactions; adjustment requests (maker-checker) | Finance admin | 09.D07, 38.06 | 3 | SHELL |
| `/admin/reconciliation` | Reconciliation runs | Finance admin | 09.D07 | 3 | SHELL |
| `/admin/revenue` | Revenue (GMV is not revenue, MS §42) | Finance admin | 09.D08 | 4 | SHELL |
| `/admin/reports` | Business reports | Finance admin, platform admin | 09.D08 | 4 | SHELL |
| `/admin/audit-logs` | Audit log viewer | Super admin, platform admin | 09.D09 | 1 | BUILT (foundation) |
| `/admin/webhooks` | Webhook events, reprocess | Platform admin | 09.D10 | 3 | SHELL |
| `/admin/jobs` | Background jobs, retry | Platform admin | 09.D10 | 3 | SHELL |
| `/admin/support` | Support tickets | Support agent | 09.D11 | 2 | SHELL |
| `/admin/content` | CMS / content moderation | Platform admin | 09.D11 | 2 | SHELL |
| `/admin/categories` | Campaign categories (16 defaults, MS §10.2) | Platform admin | 09.D11 | 2 | SHELL |
| `/admin/settings` | Versioned config (MS §43) | Super admin | 09.D12, 38.09 | 1 | BUILT (foundation; financial impact preview Phase 3) |
| `/admin/feature-flags` | Feature flags, maintenance mode | Super admin | 09.D12 | 1 | BUILT |
| `/admin/system-health` | Integration health, queues (MS §50) | Platform admin | 09.D13 | 4 | SHELL |

## 7. System pages (not in MS §9; implied by REQ-09.X01, MS §43, §52)

| Page | Reason | Phase |
|---|---|---|
| 404 not found | No broken links (MS §52) | 1 |
| 500 / error boundary | Accessible error states (MS §8) | 1 |
| Feature-gated / "not yet available" | Unreleased routes explicitly gated (MS §9) | 1 |
| Maintenance mode | MS §43 configuration item | 1 |
| 403 no permission / wrong workspace | Backend authz (MS §11) | 1 |

Exact copy and design for these: Not specified - decision needed.

## 8. D-005 mappings and DS route reconciliation

DS §12 proposed a different route map. MS §9 wins (D-005).

| DS route / concept | CLIPX route (MS §9) | Note |
|---|---|---|
| `/c/home` | `/creator` | - |
| `/c/discover` | `/creator/discover` (in-app) and `/discover` (public) | - |
| `/c/campaigns` | `/creator/campaigns` | - |
| `/c/submissions` | `/creator/submissions` | - |
| `/c/drafts` | `/creator/submissions?tab=drafts` | D-005; a separate `/creator/drafts` only if user asks |
| `/c/earnings` | `/creator/earnings` | - |
| `/c/analytics` | `/creator/analytics` | - |
| `/c/settings` | `/creator/settings` | - |
| `/c/partner` (Partners) | `/creator/referrals` | D-005 |
| `/b/home` | `/brand` | - |
| `/b/campaigns/[id]` (tabs Details/Submissions/Analytics/Finance/Creators) | `/brand/campaigns/[id]`, `/submissions`, `/analytics`, `/billing`, `/creators` | Tabs render as sub-routes; "Finance" tab -> `/billing` |
| `/b/creators` | `/brand/creators` | - |
| `/b/payouts` | `/brand/payouts` | - |
| `/b/applications` (global) | No MS §9 equivalent; nearest `/brand/campaigns/[id]/applications` | **Gap - decision needed:** add a cross-campaign applications view (e.g. tab in `/brand/submissions`) or keep per-campaign only |
| `/b/finance` | `/brand/billing` (+ `/brand/transactions`, `/brand/invoices`) | Avoid "escrow" wording (MS §25) |
| `/b/settings` | `/brand/settings` | - |
| `/articles/[slug]` | `/blog/[slug]` (+ `/resources`) | D-005 |
| "Book a Call" CTA | `/book-demo` | - |
| Account menu "Switch to brand" | Workspace switcher (REQ-11.03), no route | - |
| Mobile bottom tab "Submit" / "Me" | `/creator/submit` / `/creator/profile` or `/creator/settings` | "Me" target: decision needed |

## 9. Navigation groups (proposed, from DS §8/§9 structure mapped to MS §9)

- **Creator sidebar:** Home (`/creator`), Campaigns, Discover; *My work:* Analytics, Submissions, Earnings, Wallet; *Account:* Settings, Support. Referrals, Profile, Notifications in account menu (DS §6). Wallet placement: decision needed (DS has no wallet item).
- **Brand sidebar:** workspace switcher; *Overview:* Home, Campaigns; *Manage:* Analytics, Payouts, Submissions, Creators; *Brand:* Billing, Team, Settings.
- **Agency sidebar:** not in DS - Home, Clients, Campaigns, Analytics, Reports; *Account:* Team, Billing, Settings.
- **Admin sidebar:** not in DS - grouped by Users, Marketplace, Risk, Finance, Platform, following section 6 order.

Hidden-until-phase rule: nav items for SHELL/GATED routes are not shown in production builds until their phase ships (REQ-09.X01); in development they appear with a "not yet available" badge.
