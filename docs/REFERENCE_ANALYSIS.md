# CLIPX - Reference Analysis

**Status:** Phase 1 planning document (REQ-03.04). Built under D-008.
**Date:** 2026-11-27

## 0. Limitations (read first)

Per D-008 and MS §2 (REQ-02.08):

- **No screen recording and no technical research document exist in the repository.** REQ-02.01 and REQ-02.02 are BLOCKED.
- **No website was inspected** for this document - not the reference marketing site, not its Discover page, not its help center, not any authenticated screen. REQ-02.03 is BLOCKED.
- The only source is the **embedded design spec (DS)** appended to `MASTER_SPECIFICATION.md` (starts at L4247, runs to L4766). DS is a third-party written analysis of a recording. It is secondary evidence, not the recording. DS hex values marked "sampled" are approximate by its own statement (DS §1).
- Therefore the MS §2 per-page measurement inventory (header height, sidebar width, container widths, line heights, letter spacing, margins, card dimensions, image ratios, shadows, hover/loading states, page transitions, mobile behaviour) and the "reference timestamp" column (REQ-02.04, REQ-02.05) **cannot be produced**. Items that need them are marked **BLOCKED**.
- DS's own honesty tags (Observed / Inferred / Proposed, DS §1, REQ-DS.01) are carried in the `DS tag` column. "Observed" means observed *by the DS author*, not by us.

## 1. Evidence classes

| Class | Meaning | Can we build from it? |
|---|---|---|
| `DS-documented` | Described in DS text. Sub-tagged with DS's Observed / Inferred / Proposed | Yes, as structure/pattern only, re-expressed in CLIPX tokens, copy and assets |
| `MS-required` | Required by the master spec regardless of the reference | Yes - authoritative |
| `NOT-VERIFIED-needs-recording` | Exact values, timing or behaviour that only the recording could confirm | No exact replication. Status `BLOCKED`; CLIPX uses its own spec values (MS §7, DESIGN_SYSTEM.md) |

Mapping to MS §2 categories (REQ-02.06): DS Observed ~ "documented by third-party analysis" (not "directly observed" by us); DS Inferred ~ "inferred behaviour"; DS Proposed and our choices ~ "CLIPX-specific enhancement"; provider-dependent items ~ "external dependency".

Status values: `ADOPT` (structure adopted), `ADAPT` (adopted with change), `REJECT` (not used), `BLOCKED` (needs recording), `DECISION` (needs user decision).

## 2. Overall look and feel (DS §2)

| ID | Item | DS ref | DS tag | Evidence class | CLIPX handling | Status |
|---|---|---|---|---|---|---|
| RA-01 | Two surfaces: light marketing site, dark dense creator app, theme switch | DS §2 | Observed | DS-documented + MS-required (D-007) | Light marketing, dark creator default, light brand/admin default, per-account override | ADOPT |
| RA-02 | Single accent colour; colour otherwise reserved for meaning (status + 4 payout models) | DS §2 | Observed | DS-documented | Accent = MS §7 emerald (D-004) | ADAPT |
| RA-03 | Soft and rounded: large card radii, pill buttons/inputs, borders over heavy shadows | DS §2, §5 | Observed | DS-documented; MS §7 radii govern | Radii per DESIGN_SYSTEM.md | ADAPT |
| RA-04 | Content is the decoration (real thumbnails/logos against neutral UI) | DS §2 | Observed | DS-documented | Only real or labelled-demo content (MS §10.1) | ADAPT |
| RA-05 | Plain-English, short copy | DS §2 | Observed | DS-documented | Original CLIPX copy only | ADOPT (principle) |
| RA-06 | Exact visual density, hierarchy and spacing of each page | MS §2 | - | NOT-VERIFIED-needs-recording | Use MS §7 scale | BLOCKED |

## 3. Layout and shell

| ID | Item | DS ref | DS tag | Evidence class | CLIPX handling | Status |
|---|---|---|---|---|---|---|
| RA-10 | Content max width ~1200px, centred | DS §5 | Observed | DS-documented | 1280px container, ~1200 content (D-006) | ADAPT |
| RA-11 | 80-120px vertical rhythm between marketing sections | DS §5 | Observed | DS-documented | Spacing tokens 80/96/120 (4px scale) | ADOPT |
| RA-12 | 8px spacing base | DS §5 | Observed | DS-documented; conflicts MS §7 4px | 4px scale, 8px rhythm is a subset (D-006) | ADAPT |
| RA-13 | Header height, sidebar width, exact paddings | MS §2, §7 | - | NOT-VERIFIED-needs-recording | MS §7: header ~64, sidebar ~248 / 72 collapsed | BLOCKED (exact match) |
| RA-14 | Breakpoints 640 / 1024 / 1280 | DS §11 | Proposed | DS-documented | Tailwind 640/768/1024/1280/1440 + 9 test viewports (D-006) | ADAPT |
| RA-15 | Marketing backgrounds: off-white page, large blurred warm gradient glows behind hero and CTA band | DS §5 | Observed | DS-documented | Neutral background (MS §7 `--background`); any glow uses emerald/forest at low contrast; MS §7 forbids excessive gradients | DECISION |
| RA-16 | Dark app: near-black page, slightly lighter panels, faint borders, accent only on actions | DS §5 | Observed | DS-documented | Dark token set (DESIGN_SYSTEM.md) | ADAPT |
| RA-17 | Mobile layouts | DS §1, §11 | Not seen / Proposed | NOT-VERIFIED-needs-recording | DS §11 proposal: sidebar -> icons -> bottom tab bar (Home, Discover, Submit, Earnings, Me); bento -> stack; rails -> swipe; tables -> cards (REQ-07.11) | ADOPT (as CLIPX design, not as reference fact) |

## 4. Navigation (DS §6)

| ID | Item | DS ref | DS tag | Evidence class | CLIPX handling | Status |
|---|---|---|---|---|---|---|
| RA-20 | Marketing top nav: logo left; Discover, Solutions (dropdown), Resources (dropdown); right: primary pill CTA + user chip; sticky, borderless until scrolled | DS §6 | Observed | DS-documented | CLIPX nav; CTA targets `/book-demo` (MS §9) | ADAPT |
| RA-21 | Solutions dropdown "By role": Creators / Brands / Agencies rows (icon, title, subtitle) | DS §6 | Observed | DS-documented | Links to `/creators`, `/brands`, `/agencies`; original subtitles | ADAPT |
| RA-22 | Resources dropdown contents | DS §6 | Observed (name only) | NOT-VERIFIED-needs-recording | CLIPX: `/resources`, `/blog`, `/help`, `/brand-kit`, `/status` | DECISION |
| RA-23 | Announcement bar: thin full-width strip, creator CTA, dismissible | DS §6, §7.1 | Observed | DS-documented + MS-required (MS §10.1) | Emerald strip, original copy | ADAPT |
| RA-24 | App sidebar groups Discover / My work / Account; active item filled pill; logo + collapse button | DS §6, §8 | Observed | DS-documented | Creator sidebar groups mapped to MS §9 routes (SITEMAP.md) | ADAPT |
| RA-25 | Sidebar promo card at bottom (community connect) | DS §6 | Observed | DS-documented; MS §44 community integration | Only if a community platform is chosen (PRD Q11) | DECISION |
| RA-26 | App top bar: page title left; info icon + user chip right | DS §6 | Observed | DS-documented | Adopt | ADOPT |
| RA-27 | Account menu: Profile, Notifications, Partners, Switch to brand, Theme submenu, Language submenu, community, Legal submenu, Log out (red) | DS §6 | Observed | DS-documented; MS §11 workspace switching | Partners -> `/creator/referrals` (D-005); Switch to brand = workspace switcher (REQ-11.03); Language = i18n-ready (REQ-46.06) | ADAPT |
| RA-28 | Brand sidebar: workspace switcher top; Overview (Home, Campaigns), Manage (Analytics, Payouts, Applications, Creators), Brand (Finance, Settings); top bar Share + help + user chip | DS §9 | Observed (via homepage preview) | DS-documented | Map to `/brand/*`; Finance -> `/brand/billing`; global Applications has no MS §9 route (SITEMAP.md gap) | ADAPT / DECISION |
| RA-29 | Agency and admin navigation | - | Not seen | MS-required only | Designed from MS §9 | ADOPT (MS) |

## 5. Components (DS §6)

| ID | Component | DS ref | DS tag | Evidence class | CLIPX handling | Status |
|---|---|---|---|---|---|---|
| RA-40 | Buttons: primary pill 40-44px tall, secondary (grey pill marketing / outlined app), dark pill, ghost | DS §6 | Observed | DS-documented | REQ-08.01; emerald primary | ADAPT |
| RA-41 | Pill input with attached button (email capture; paste-video estimate) | DS §6 | Observed | DS-documented | REQ-08.19; estimate must be labelled hypothetical (MS §33) | ADAPT |
| RA-42 | Toggle switch; underline tabs (marketing); segmented pills (app); dropdown filter chips; search field with magnifier + keyboard hint | DS §6 | Observed | DS-documented + MS §8 | REQ-08.07, 08.19, 08.02 | ADOPT |
| RA-43 | Campaign card: 16:9 thumbnail, logo + name + verified tick, age, title, used/total budget, creator count, rate badge, platform icons, bottom progress bar, "Preview" on hover | DS §6 | Observed | DS-documented; MS §10.3 field list governs | All values from backend; INR | ADAPT |
| RA-44 | Campaign card exact dimensions and image ratio verification | MS §2 | - | NOT-VERIFIED-needs-recording | 16:9 from DS; dimensions from grid | BLOCKED (exact) |
| RA-45 | Featured banner carousel (full-bleed art, brand chip, title, meta line, "View campaign" pill, dots) | DS §6, §8 | Observed | DS-documented | REQ-08.20; premium placement (MS §44) | ADAPT |
| RA-46 | Row header with count + remaining budget, "See all", rail arrows | DS §6, §8 | Observed | DS-documented | Counts from backend only | ADAPT |
| RA-47 | Stat tile (icon in rounded square, big number, label) | DS §6 | Observed | DS-documented | REQ-08.20; tabular numerals (MS §7) | ADOPT |
| RA-48 | Bento card with live mini-UI illustration | DS §6 | Observed | DS-documented | Original illustrations | ADAPT |
| RA-49 | Creator card: avatar with ring, handle, join date, platform icons, Paid views / Spend incl. fees / Approved x/y | DS §6, §9 | Observed | DS-documented | MS §8 creator card | ADAPT |
| RA-50 | Submission review card (video player left, stats/audience middle, content-check panel right, approve/reject, bot-detection footer, time-left badge) | DS §9 | Observed (via preview) | DS-documented; MS §20 field list governs | Phase 3; automated checks shown as assistive, not infallible (REQ-20.03) | ADAPT |
| RA-51 | FAQ accordion (rounded rows, chevron, one open at a time) | DS §6 | Observed | DS-documented | REQ-08.07 | ADOPT |
| RA-52 | Badges: verified tick, status pills Approved / Pending / Rejected / Deleted | DS §6 | Observed | DS-documented | Status pills always carry text + icon, not colour only (MS §7) | ADAPT |
| RA-53 | Empty state: round icon, bold line, muted help line | DS §6 | Observed | DS-documented | REQ-08.09 | ADOPT |
| RA-54 | Support launcher (round button fixed bottom-right) | DS §6 | Observed | DS-documented | REQ-08.21, Phase 2 | ADOPT |
| RA-55 | Video lightbox (dimmed + blurred page, title, duration, close) | DS §6 | Observed | DS-documented | REQ-08.21; accessible dialog | ADOPT |
| RA-56 | Toasts and confirm dialogs | DS §6 | Proposed | DS-documented | REQ-08.06, 08.09 | ADOPT |
| RA-57 | Hover, focus, loading, disabled visuals of each component | MS §2 | - | NOT-VERIFIED-needs-recording | Defined in DESIGN_SYSTEM.md | BLOCKED (reference match) |

## 6. Motion and interaction (DS §10)

| ID | Item | DS tag | Evidence class | CLIPX handling | Status |
|---|---|---|---|---|---|
| RA-60 | Cursor-aware hero video card with play button; inline or lightbox | Observed | DS-documented | Only with original video | DECISION (needs asset) |
| RA-61 | Tabs crossfade + slide panel; active underline | Observed | DS-documented | Adopt | ADOPT |
| RA-62 | Fanned card stack separates on hover | Observed | DS-documented | Payout-model cards in CLIPX colours | ADAPT |
| RA-63 | Orbit animation (avatars/logos on arcs, chat bubbles) | Observed | DS-documented | Must not use real third-party logos or invented avatars; optional | DECISION |
| RA-64 | Tilted cards float as feature list advances | Observed | DS-documented | Optional | ADAPT |
| RA-65 | Mini illustrations animate (bars, ring, scrolling chips) | Observed | DS-documented | Any figures shown are labelled demo (MS §10.1) | ADAPT |
| RA-66 | Carousels: dots, arrows, snap, drag | Observed | DS-documented | Keyboard operable | ADOPT |
| RA-67 | Accordion height animation, chevron flip | Observed | DS-documented | Adopt | ADOPT |
| RA-68 | Discover AI search bar: cycling placeholder, Tab to accept; results filter grid | Observed / Inferred | DS-documented | REQ-10.09; search backend decision needed | DECISION |
| RA-69 | Menus fade + scale from trigger, 150-200ms; subtle hover fill | Observed | DS-documented | Motion tokens | ADOPT |
| RA-70 | Gradient glows drift slowly; respect reduced motion | Observed | DS-documented | Reduced-motion off switch mandatory (MS §7) | ADAPT |
| RA-71 | Exact easing curves, durations (other than menus), page transitions, loading indicators | - | NOT-VERIFIED-needs-recording | CLIPX motion tokens (DESIGN_SYSTEM.md) | BLOCKED |

## 7. Pages

### 7.1 Marketing (DS §7)

| ID | Page | DS content summary (structure only) | DS tag | Evidence class | CLIPX route | Status |
|---|---|---|---|---|---|---|
| RA-80 | Home (brands) | Announcement, nav, hero with video card + pill email field, logo wall, 4-tile bento (Review, Flexible payout models, Bot detection, Teams), 3-step cards, 4-layer verification section, orbit visual, serif testimonial, brand dashboard preview, CTA band with facts, FAQ, final CTA, footer | Observed | DS-documented; MS §10.1 section list governs | `/` | ADAPT. Logo wall, testimonial and CTA facts need real data (PRD Q9) |
| RA-81 | Creators | Hero + Discover/Post/Earn tabs swapping a panel (card carousel; paste-link estimate; earnings ticket), logo wall, 5-tile bento, campaign types list with animated tilted cards, video + written testimonials, stats band, FAQ, CTA | Observed | DS-documented | `/creators` | ADAPT. Estimates labelled hypothetical; no testimonials until real |
| RA-82 | Agencies | Large headline with hand-drawn underline accents, verification benefits checklist with verified agency logos, analytics preview, FAQ, CTA | Observed | DS-documented | `/agencies` | ADAPT. Verified agency logos only when real |
| RA-83 | Pricing | Businesses/Creators toggle, Standard vs Verified comparison table, FAQ | Observed | DS-documented + MS §9 (REQ-09.P07) | `/pricing` | ADAPT. Values from versioned settings (MS §23, D-013), labelled per approval status |
| RA-84 | Brand Kit | Download-all button, logo tiles light/dark with SVG/PNG, swatches with copy buttons, gradient, opacity shades, Do/Don't grid | Observed; "for us" Proposed | DS-documented + MS §9 | `/brand-kit` | ADAPT. CLIPX placeholder wordmark until final logo |
| RA-85 | Articles / guides | Breadcrumb, title, date + read time, summary, "On this page" TOC, "Read next", CTA card | "Observed from sitemap" | DS-documented | `/blog/[slug]` (D-005) | ADOPT |
| RA-86 | Brands, How it works, About, Success stories, Leaderboard, Earnings calculator, Resources, Help, Contact, Book demo, Status, Legal | Not described in DS | - | MS-required only | MS §9 | Designed from MS |
| RA-87 | Discover (public) and help center of the reference | Not described as inspected | - | NOT-VERIFIED (D-008) | `/discover`, `/help` | BLOCKED (reference comparison) |

### 7.2 Creator app (DS §8)

| ID | Screen | DS content summary | DS tag | CLIPX route | Status |
|---|---|---|---|---|---|
| RA-90 | Home | Lifetime earned + Withdraw, 4 stat tiles, active campaign rows (thumbnail, source badge, title, rate badge, counts or views-to-qualify, Submit, menu) | Observed | `/creator` | ADAPT. MS §13 requires 7 separate financial figures, never one balance (REQ-13.01) |
| RA-91 | Discover | Featured banner carousel, themed rails with counts, all-campaigns grid, floating AI search bar | Observed | `/creator/discover` | ADAPT |
| RA-92 | Campaigns | Joined campaigns list with status filters | Inferred | `/creator/campaigns` | ADAPT |
| RA-93 | Submissions | Tabs Clips / Retainer; sub-tabs Approved / Pending / Rejected / Deleted with counts; sort; empty state | Observed | `/creator/submissions` | ADAPT. MS §20 states govern |
| RA-94 | Drafts | Resumable applications/submissions | Inferred | `/creator/submissions?tab=drafts` (D-005) | ADAPT |
| RA-95 | Earnings | Lifetime earned, time tiles, period filter, Queued -> Arriving -> Received timeline | Observed | `/creator/earnings` | ADAPT. Must map to MS §20 earnings states and §26 balances |
| RA-96 | Analytics | Platform filter, date range, 4 metric tiles, big figure, metric tabs, cumulative/daily, area chart | Observed | `/creator/analytics` | ADAPT. Only enabled platforms (MS §18) |
| RA-97 | Settings | Tabs Profile / Accounts / Notifications; avatar, username, locked email, bio 0/300, language; leaderboard toggle; community connect rows | Observed | `/creator/settings` | ADAPT. Bio limit 300 is DS-observed only - decision |
| RA-98 | Partners (referrals) | Benefit lines, Apply, How it works 1-2-3, FAQ | Observed | `/creator/referrals` (D-005) | ADAPT. Terms decision PRD Q14 |
| RA-99 | Campaign detail (creator side), mobile layouts | Not seen | - | `/creator/campaigns/[id]` | MS §10.4 governs; reference BLOCKED |

### 7.3 Brand app (DS §9)

| ID | Screen | DS content summary | DS tag | CLIPX route | Status |
|---|---|---|---|---|---|
| RA-100 | Campaign page tabs Details / Submissions / Analytics / Finance / Creators | Observed (preview) | `/brand/campaigns/[id]` + sub-routes; Finance -> `/billing` | ADAPT |
| RA-101 | Submissions review card | Observed (preview) | `/brand/campaigns/[id]/submissions` | ADAPT (RA-50) |
| RA-102 | Creators: All / Active / Banned, search, platform filter, grid/list, Export | Observed (preview) | `/brand/creators` | ADAPT |
| RA-103 | Home: spend vs budget, views, approvals due, top creators, bot flags | Proposed | `/brand` | ADAPT. MS §14 metric list governs |
| RA-104 | Campaign wizard: 5 steps with live preview, coloured payout picker | Proposed | `/brand/campaigns/new` | ADAPT. MS §15 has 8 steps - MS wins; keep live preview + payout picker |
| RA-105 | Payouts, Applications, Finance (balance, "escrow held", fees, invoices, top-up), Settings | Proposed | `/brand/payouts`, `/brand/campaigns/[id]/applications`, `/brand/billing`, `/brand/settings` | ADAPT. Do not use the word "escrow" or imply custody (MS §25, REQ-DS.07) |
| RA-106 | Checkout, admin panel | Not seen | `/brand/campaigns/[id]/billing`, `/admin/*` | MS-required only |

## 8. What we must NOT copy (MS §2, DS §1, DS §13, REQ-02.07, REQ-DS.10)

| Item | Reason / rule | CLIPX replacement |
|---|---|---|
| Reference logo and "stars" mark | Theirs; their brand kit forbids recolouring | Original CLIPX placeholder wordmark (user decision 2026-11-27), swappable via one `Logo` component |
| Reference product name | Theirs | CLIPX |
| Reference marketing copy and headlines (e.g. hero H1, agency H2, CTA band headline, section titles, referral wording, empty-state copy) | Original copy required (MS §2, MS §10.1) | Original CLIPX copy; MS §10.1 suggested hero "Turn content into income." |
| Reference photography, creator videos, testimonial videos, demo video | Theirs (DS §13) | Own licensed assets; none until supplied |
| Orange-on-white combination and the reference orange `#FF6207` / `#F87F2F` | DS §13; D-004 | MS §7 emerald palette |
| Reference brand kit rules and assets | Theirs | CLIPX `/brand-kit` with own assets |
| Third-party customer logos shown in the reference logo wall | Trademarks of others; MS §10.1 forbids invented logos | Real verified CLIPX customers only, when they exist |
| Reference statistics (agency counts, creator counts, monthly visits, view and payout totals, earnings in testimonials) | Not CLIPX facts (MS §10.1, §52) | Real platform statistics only, or clearly labelled demonstration data |
| Reference demo brand names and sample data in product previews | Theirs | Original labelled demo data |
| USD amounts and "$" formats | Market mismatch | INR, lakh/crore grouping (MS §46) |
| Hand-drawn squiggle accent illustrations as drawn | Their illustration style | Own illustration style (DS §13) |
| Reference frontend/backend code, scraping, embedding | MS §2 | Independent implementation |
| Reference font, unless lawfully identified | MS §2 | Geist or Inter (MS §7) |

## 9. BLOCKED items needing the recording or research document

| ID | Needed for | REQ |
|---|---|---|
| B-01 | Frame-by-frame page inventory with timestamps | REQ-02.01, 02.05 |
| B-02 | Exact header height, sidebar width, container widths per page | REQ-02.04 |
| B-03 | Line heights, letter spacing, font weights per text role | REQ-02.04 |
| B-04 | Margins, padding, grid columns and gutters per page | REQ-02.04 |
| B-05 | Campaign card dimensions and image aspect ratio confirmation | REQ-02.04 |
| B-06 | Shadow values beyond DS starter CSS; icon sizes | REQ-02.04 |
| B-07 | Button dimensions and placement per page | REQ-02.04 |
| B-08 | Filter, dropdown, modal behaviour details; hover and loading states | REQ-02.04 |
| B-09 | Page transitions, easing curves, durations | REQ-02.04 |
| B-10 | Mobile behaviour of the reference | REQ-02.04 |
| B-11 | Resources dropdown contents | - |
| B-12 | Technical research document analysis | REQ-02.02 |
| B-13 | Public reference pages, Discover and help center inspection (structure only, if later permitted per D-008) | REQ-02.03 |
| B-14 | MS §52 per-page "compare against the reference inventory" check | REQ-52.01 |

Until unblocked, CLIPX uses MS §7 values and DESIGN_SYSTEM.md tokens; the MS §52 comparison step is recorded as "reference unavailable" for each page.
