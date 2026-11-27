# CLIPX - Design System

**Status:** Phase 1 planning document (REQ-03.07). No component or token file exists yet.
**Date:** 2026-11-27
**Sources:** MS §7 (tokens, type, layout, breakpoints, a11y), MS §8 (component library + states), DS §2-§12 (structure, patterns; reference orange NOT used), decisions D-004 (emerald + payout colours), D-006 (4px / 1280 / test viewports), D-007 (themes).
**Value classes used below:** `MS` = exact spec value - `DS` = from design spec (structure/pattern; sampled values approximate) - `D-0xx` = accepted decision - `PROPOSED` = our proposal, needs user approval - `Not specified - decision needed`.

Rule: components consume semantic CSS variables only; never raw hex (REQ-07.02, DS §3). Palette swaps change variables only (REQ-DS.03).

---

## 1. Brand identity and logo

| Item | Value | Class |
|---|---|---|
| Product name | CLIPX | MS header |
| Parent company | LIMAT | MS header |
| Logo | Original **PLACEHOLDER wordmark** "CLIPX" set in the UI typeface, primary emerald on light / white or `--growth` on dark | User decision 2026-11-27 |
| Swap mechanism | Single `Logo` component in `packages/ui` (props: `variant` wordmark or mark, `tone` auto/light/dark, `size`). Every surface (nav, sidebar, footer, emails, `/brand-kit`, favicon source) imports it; replacing the logo = replacing this component and its asset files only | User decision 2026-11-27 |
| Must not | Resemble the reference "stars" mark, name, or orange-on-white combination | DS §13, REQ-DS.10 |
| Identity direction | Original premium fintech quality (Linear, Stripe, Mercury, Notion level); no generic AI aesthetic; no excessive gradients, neon, glassmorphism or oversized shadows; gold used sparingly for rewards/premium | MS §7, REQ-07.01, 07.05 |
| Final logo, illustration style, photography | Not specified - decision needed | - |

## 2. Colour tokens

### 2.1 Light theme (default for marketing, brand, agency, admin - D-007)

All values exact from MS §7 unless marked.

| Token | Hex | Use | Class |
|---|---|---|---|
| `--primary` | `#047857` | Primary buttons, active states, links, focus ring | MS |
| `--primary-hover` | `#065F46` | Hover/pressed primary | MS |
| `--primary-light` | `#D1FAE5` | Selected rows, subtle highlights, tinted badges | MS |
| `--primary-ink` | `#FFFFFF` | Text/icons on `--primary` (5.48:1) | PROPOSED |
| `--forest` | `#102D25` | Deep brand surfaces (CTA band, dark tiles) | MS |
| `--growth` | `#34D399` | Positive deltas, charts, accent on dark | MS |
| `--reward-gold` | `#D4A843` | Rewards, premium, verified tick (sparingly) | MS |
| `--background` | `#F7F9FC` | Page background | MS |
| `--surface` | `#FFFFFF` | Cards, panels | MS |
| `--surface-muted` | `#F1F5F9` | Nested cards, inputs, bento tiles | MS |
| `--text-primary` | `#101828` | Main text | MS |
| `--text-secondary` | `#475467` | Secondary text | MS |
| `--text-muted` | `#667085` | Metadata, placeholders | MS |
| `--border` | `#E2E8F0` | Hairlines, dividers (decorative) | MS |
| `--border-control` | `#667085` (candidate = `--text-muted`) | Input/checkbox boundaries needing 3:1 (WCAG 1.4.11) | PROPOSED - decision needed |
| `--success` | `#15803D` | Approved, paid | MS |
| `--warning` | `#B45309` | Pending, attention | MS |
| `--danger` | `#DC2626` | Rejected, destructive, errors | MS |
| `--information` | `#2563EB` | Info notices | MS |
| `--focus-ring` | `var(--primary)` | 2px ring + offset | DS §11 (ring in brand colour) |
| Tints | `color-mix(in srgb, var(--primary) N%, white)` for N = 10/30/50/70 | Generated, not hand-picked | DS §3.1 pattern |

### 2.2 Payout-model colours (both themes, D-004)

| Model | Fill | Ink on fill | Contrast of ink | Class |
|---|---|---|---|---|
| CPM | `#2F5BEA` | `#FFFFFF` | 5.52:1 pass | D-004 / DS §3.2 |
| Retainer | `#D4A843` (= `--reward-gold`) | `#101828` | 8.01:1 pass (white fails, 2.21:1) | D-004 |
| Per post | `#22C55E` | `#101828` | 7.79:1 pass (white fails, 2.28:1) | D-004 / DS §3.2 |
| Pool | `#8B5CF6` | none passes 4.5:1 at small size (white 4.23, `#101828` 4.19) | fail for small text | D-004 / DS §3.2 |

Usage rule (PROPOSED, satisfies MS §7 "non-colour status indicators"): payout colour is applied as a **swatch, dot, left stripe, chart series or icon background**, and the model name is always printed as text in `--text-primary` beside it. Text directly on the coloured fill is allowed only where the ink column passes. Pool text-on-fill needs a darker shade or the swatch pattern - decision needed.
Colour-only contrast against page: on light `#F7F9FC`, Retainer and Per-post fills are below 3:1 as graphics, so swatches need a `--border` outline.

**Distinctness conflicts (decision needed, D-004 asked to verify):**
1. Per-post `#22C55E`, `--success` `#15803D`, `--growth` `#34D399` and `--primary` `#047857` are all greens. Always pair payout colour with label/icon; never use Per-post green for status.
2. Retainer = `--reward-gold`, which also marks rewards/premium/verified. A gold badge must state what it means.
3. DS dark `--success` `#22C55E` is identical to Per-post; it is not adopted below.

### 2.3 Dark theme (default for creator app - D-007)

MS §7 defines no dark values: **Not specified - decision needed.** The set below is PROPOSED, built from MS hues plus neutral darks; contrast computed against `--background` dark. DS §3.1 dark neutrals were not adopted because their muted text `#6C676D` fails AA (3.3:1 on `#151515`).

| Token | Hex | Contrast | Class |
|---|---|---|---|
| `--background` | `#0F1412` | - | PROPOSED |
| `--surface` | `#161C1A` | - | PROPOSED |
| `--surface-muted` | `#1D2421` | - | PROPOSED |
| `--border` | `#2A3330` | decorative only (1.33:1) | PROPOSED |
| `--border-control` | `#8A9691` | 5.64:1 on surface | PROPOSED |
| `--text-primary` | `#F1F5F4` | 16.9:1 | PROPOSED |
| `--text-secondary` | `#B4BEBA` | 9.8:1 | PROPOSED |
| `--text-muted` | `#8A9691` | 6.1:1 (5.2:1 on surface-muted) | PROPOSED |
| `--primary` (fills) | `#047857` | white ink 5.48:1; vs bg 3.39:1 (OK for non-text) | MS |
| `--primary-text` / links / focus ring | `#34D399` (`--growth`) | 9.7:1 | MS hue, PROPOSED role |
| `--reward-gold` | `#D4A843` | 8.4:1 | MS |
| `--success` | Not specified - decision needed (must differ from Per-post `#22C55E`) | - | - |
| `--warning` | `#FBBF24` | 11.1:1 | DS §3.1 dark |
| `--danger` | `#EF4444` | 4.94:1 | DS §3.1 dark |
| `--information` | Not specified - decision needed (`#2563EB` fails at 3.6:1) | - | - |
| Shadows | none; use borders | - | DS §3.3 |

Theme behaviour (D-007): marketing defaults light, creator app dark, brand/admin light; user override stored per account, not only localStorage; implemented with `data-theme` attribute (DS §12, REQ-DS.09). Both themes must pass WCAG AA (Section 9).

## 3. Typography (MS §7, DS §4)

| Item | Value | Class |
|---|---|---|
| UI typeface | Geist or Inter | MS §7 - **choice: decision needed** |
| Quote / editorial serif | e.g. Newsreader or Fraunces | DS §4 Proposed - decision needed |
| Mono (timers, durations, technical labels) | e.g. JetBrains Mono | DS §4 Proposed - decision needed |
| Loading | `next/font`, self-hosted | DS §12 |
| Financial figures | Tabular numerals everywhere money or counts appear | MS §7 |
| Money format | INR with lakh/crore grouping, `Asia/Kolkata` dates | MS §46 |

| Role token | Size | Weight | Class / note |
|---|---|---|---|
| `display-hero` | 56-72px desktop; mobile size Not specified - decision needed | 700, tracking -0.03em | MS §7 size; DS weight/tracking |
| `display-section` (marketing H2) | 36-48px | 700 | DS §4. Conflicts with MS "section heading 22-28px" - decision needed (proposal: marketing-only token) |
| `title-page` | 28-36px | Not specified | MS §7 |
| `heading-section` (app) | 22-28px | Not specified | MS §7 |
| `heading-card` | 15-18px (DS 18-20) | 600 | MS range wins; 18px is the overlap |
| `stat-big` | 32-40px | 600, tabular | DS §4 |
| `body` | 14-16px (DS 16 on marketing) | 400 | MS §7 |
| `label` (tabs, table headers) | 13-14px | 500 | DS §4 |
| `button` | 14px | 500 or 600 | MS §7 |
| `meta` | 12-13px (DS micro 11-12) | 500 for badges | MS range wins; 11px not used |
| Line heights, letter spacing (except hero) | Not specified - decision needed (reference measurement BLOCKED) | - | REFERENCE_ANALYSIS B-03 |

## 4. Spacing and layout (MS §7, D-006, DS §5)

| Token / item | Value | Class |
|---|---|---|
| Base unit | 4px | MS §7, D-006 |
| Scale (`space-N` = N x 4px) | 0, 1(4), 2(8), 3(12), 4(16), 5(20), 6(24), 8(32), 10(40), 12(48), 16(64), 20(80), 24(96), 30(120) | D-006 (8px rhythm is a subset) |
| Marketing section rhythm | 80-120px | DS §5 |
| Container max | 1280px (content about 1200px inside padding) | MS §7, D-006 |
| Page gutter | Not specified - decision needed | - |
| App header | ~64px | MS §7 |
| Sidebar | ~248px expanded, ~72px collapsed | MS §7 |
| Mobile app nav | Bottom tab bar: Home, Discover, Submit, Earnings, Me | DS §11 Proposed, REQ-07.11 |
| Grid columns / gutters | Not specified - decision needed | REFERENCE_ANALYSIS B-04 |
| Touch target | min 44 x 44px | DS §11 (WCAG 2.2 minimum is 24px; 44 adopted) |

## 5. Radii (MS §7, DS §3.3, §5)

| Token | Value | Use | Class |
|---|---|---|---|
| `radius-input` | 10px | Inputs, small chips | MS 8-10 / DS 10 |
| `radius-card` | 16px | App and marketing cards | MS 12-16 / DS 16-24 overlap |
| `radius-card-lg` | 24px | Large marketing cards, featured banner | DS - exceeds MS range, decision needed |
| `radius-band` | 32px | Marketing CTA band | DS - decision needed |
| `radius-pill` | 999px | Buttons, nav pills, badges, pill inputs | DS (MS silent) |

## 6. Elevation (MS §7 "restrained", DS §5)

| Token | Light | Dark | Class |
|---|---|---|---|
| `elevation-flat` | 1px `--border` | 1px `--border` | DS §5 (borders over shadows in app panels) |
| `elevation-floating` (menus, popovers, previews) | `0 1px 2px rgb(0 0 0 / .04), 0 8px 24px rgb(0 0 0 / .06)` | none + border | DS §3.3 starter value - adoption decision needed |
| Modal / slide-over | Not specified - decision needed | - | - |

## 7. Motion (MS §5, §7, §52; DS §10)

| Item | Value | Class |
|---|---|---|
| Library | Motion (Framer Motion) for orchestrated motion; CSS for micro-interactions | MS §5, DS §12 |
| `duration-menu` | 150-200ms fade + scale from trigger | DS §10 |
| Other durations, easing curves, page transitions | Not specified - decision needed (reference BLOCKED, RA-71) | - |
| Reduced motion | All non-essential animation off under `prefers-reduced-motion` (glows, orbit, marquees, carousels autoplay) | MS §7, DS §11 |
| Restraint | "Excessive animations" is a prohibited defect | MS §52 |
| Marketing patterns allowed | Tab crossfade, fanned card stack, tilted cards, mini-UI illustrations, accordion height, carousels with dots/arrows/snap/drag | DS §10 (see REFERENCE_ANALYSIS) |

## 8. Breakpoints and test viewports (D-006, MS §7)

| Tailwind breakpoint | Min width |
|---|---|
| `sm` | 640px |
| `md` | 768px |
| `lg` | 1024px |
| `xl` | 1280px |
| `2xl` | 1440px |

**Mandatory test viewports (Playwright visual + responsive, REQ-07.08, REQ-52.02):** 320, 375, 390, 480, 768, 1024, 1280, 1440, 1920 px. No horizontal overflow at any of them (MS §52). Browsers: Chrome, Safari, Firefox, Edge, Android, iOS (REQ-07.09).

Responsive patterns (DS §11): sidebar -> icon rail -> bottom tab bar; bento -> single column; campaign rails -> swipe carousels; tables -> cards; Discover filters -> drawer (MS §10.2); campaign details summary sticky desktop / sticky bottom action mobile (MS §10.4).

## 9. Accessibility (MS §7 WCAG 2.2 AA, REQ-07.10)

| Requirement | Implementation rule |
|---|---|
| Contrast | Text >= 4.5:1 (>= 3:1 large); UI boundaries and focus >= 3:1; checked in both themes. Measured pairs in Section 2 |
| Keyboard | All interactive components operable; tabs, accordions, menus, carousels, search bar (DS §11) |
| Focus | Visible ring (`--focus-ring`); focus returned to trigger after modal actions (MS §7) |
| Dialogs | Radix primitives; focus trap, Esc, labelled title |
| Semantics | Semantic HTML; landmarks; headings in order |
| Labels | Every icon button and platform icon has an accessible name (DS §11) |
| Errors | Inline, associated with field, announced; not colour-only |
| Status | Never colour-only: status pills = icon + text; payout models = swatch + name (MS §7) |
| Touch targets | 44px minimum |
| Motion | Reduced-motion respected |
| Money | Screen-reader text spells currency (INR) and state (e.g. "held", "available") |

Measured contrast (light): text-primary on background 16.8:1; text-secondary 7.3:1; text-muted 4.7:1 (4.5:1 on surface-muted, borderline); primary text on background 5.2:1; white on primary 5.48:1; success 5.0:1; warning 5.0:1; danger 4.8:1; information 5.2:1 (all on white). `--border` on white 1.23:1 (decorative only).

## 10. Component inventory and states

States (MS §8, REQ-08.16): **D** default, **H** hover, **F** focus, **A** active/pressed/selected, **X** disabled, **L** loading, **S** success, **E** error, **M** empty. `Y` = required, `-` = not applicable. "Build" = phase the component is built and documented in Storybook (REQ-08.22); "Used" = first phase a real route depends on it.
Global rule: no button without a working action or an explicit unavailable-state explanation (REQ-08.17) - hence the `FeatureGatedNotice` component.

### 10.1 MS §8 components

| Component | REQ | D | H | F | A | X | L | S | E | M | Build | Used |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Button (primary, secondary, dark, ghost, destructive) | 08.01 | Y | Y | Y | Y | Y | Y | - | - | - | 1 | 1 |
| Icon button | 08.01 | Y | Y | Y | Y | Y | Y | - | - | - | 1 | 1 |
| Search input (keyboard hint) | 08.02 | Y | Y | Y | - | Y | Y | - | Y | Y | 1 | 2 |
| Text field | 08.02 | Y | Y | Y | - | Y | - | Y | Y | - | 1 | 1 |
| Number input | 08.02 | Y | Y | Y | - | Y | - | Y | Y | - | 1 | 2 |
| Currency input (INR, paise-safe, lakh/crore display) | 08.02 | Y | Y | Y | - | Y | Y | Y | Y | - | 1 | 2 |
| Rich text editor | 08.03 | Y | Y | Y | Y | Y | Y | Y | Y | Y | 2 | 2 |
| Select | 08.04 | Y | Y | Y | Y | Y | Y | - | Y | Y | 1 | 1 |
| Multi-select dropdown | 08.04 | Y | Y | Y | Y | Y | Y | - | Y | Y | 1 | 2 |
| Date picker / date range | 08.04 | Y | Y | Y | Y | Y | - | - | Y | - | 1 | 2 |
| Platform selector (enabled platforms only, MS §18) | 08.04 | Y | Y | Y | Y | Y | Y | - | Y | Y | 1 | 2 |
| File uploader (presigned S3, MS §45) | 08.05 | Y | Y | Y | Y | Y | Y | Y | Y | Y | 2 | 2 |
| Drag-and-drop zone | 08.05 | Y | Y | Y | Y | Y | Y | Y | Y | Y | 2 | 2 |
| Modal | 08.06 | Y | - | Y | - | - | Y | Y | Y | - | 1 | 1 |
| Confirmation dialog (destructive ops, MS §52) | 08.06 | Y | - | Y | - | Y | Y | Y | Y | - | 1 | 1 |
| Slide-over panel | 08.06 | Y | - | Y | - | - | Y | - | Y | Y | 1 | 2 |
| Tooltip | 08.06 | Y | Y | Y | - | - | - | - | - | - | 1 | 1 |
| Popover | 08.06 | Y | Y | Y | Y | - | Y | - | - | - | 1 | 1 |
| Tabs - underline (marketing) and segmented (app) | 08.07 | Y | Y | Y | Y | Y | - | - | - | - | 1 | 1 |
| Accordion / FAQ | 08.07 | Y | Y | Y | Y | Y | - | - | - | - | 1 | 1 |
| Breadcrumbs | 08.07 | Y | Y | Y | Y | - | - | - | - | - | 1 | 1 |
| Pagination (cursor-based, MS §49) | 08.07 | Y | Y | Y | Y | Y | Y | - | - | - | 1 | 1 |
| Data table | 08.08 | Y | Y | Y | Y | - | Y | - | Y | Y | 1 | 1 |
| Sortable column header | 08.08 | Y | Y | Y | Y | Y | - | - | - | - | 1 | 1 |
| Skeleton loader | 08.09 | - | - | - | - | - | Y | - | - | - | 1 | 1 |
| Empty state | 08.09 | - | - | - | - | - | - | - | - | Y | 1 | 1 |
| Error state | 08.09 | - | - | Y | - | - | Y | - | Y | - | 1 | 1 |
| Toast notification | 08.09 | Y | Y | Y | - | - | Y | Y | Y | - | 1 | 1 |
| Campaign card | 08.10 | Y | Y | Y | Y | Y | Y | - | Y | - | 1 | 2 |
| Brand card | 08.10 | Y | Y | Y | Y | - | Y | - | Y | - | 1 | 2 |
| Creator card | 08.10 | Y | Y | Y | Y | - | Y | - | Y | - | 1 | 2 |
| Video preview card | 08.10 | Y | Y | Y | Y | Y | Y | - | Y | - | 1 | 3 |
| Budget progress bar (never misleading, MS §52) | 08.11 | Y | - | - | - | - | Y | - | Y | Y | 1 | 2 |
| Earnings card | 08.11 | Y | - | - | - | - | Y | - | Y | Y | 1 | 3 |
| Wallet card (distinct balances, MS §26) | 08.11 | Y | - | - | - | - | Y | - | Y | Y | 1 | 4 |
| Analytics chart (Recharts; "unavailable" not zero, MS §18) | 08.12 | Y | Y | Y | - | - | Y | - | Y | Y | 1 | 3 |
| Activity timeline | 08.12 | Y | - | - | - | - | Y | - | Y | Y | 1 | 2 |
| Status badge (icon + text) | 08.12 | Y | - | - | - | - | - | Y | Y | - | 1 | 1 |
| Notification menu | 08.13 | Y | Y | Y | Y | - | Y | - | Y | Y | 1 | 2 |
| Command palette | 08.13 | Y | Y | Y | Y | - | Y | - | Y | Y | 1 | 2 |
| Step-by-step form wizard (autosave) | 08.14 | Y | - | Y | Y | Y | Y | Y | Y | - | 1 | 2 |
| Transaction receipt | 08.15 | Y | - | Y | - | - | Y | - | Y | - | 1 | 4 |
| Fraud evidence panel | 08.15 | Y | Y | Y | Y | - | Y | - | Y | Y | 1 | 3 |
| Permission-aware action menu (explains disabled items) | 08.15 | Y | Y | Y | Y | Y | Y | - | Y | Y | 1 | 1 |

### 10.2 DS-derived components (structure only; CLIPX styling)

| Component | Source | REQ | D | H | F | A | X | L | S | E | M | Build | Used |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `Logo` (placeholder wordmark) | User decision | DS.10 | Y | - | Y | - | - | - | - | - | - | 1 | 1 |
| Marketing top nav (sticky, border on scroll) | DS §6 | 08.18 | Y | Y | Y | Y | - | - | - | - | - | 1 | 1 |
| Nav dropdown "By role" / Resources | DS §6 | 08.18 | Y | Y | Y | Y | - | - | - | - | - | 1 | 1 |
| Announcement bar (dismissible) | DS §6, MS §10.1 | 08.18 | Y | Y | Y | - | - | - | - | - | - | 1 | 1 |
| Footer | MS §10.1 | 10.02 | Y | Y | Y | - | - | - | - | - | - | 1 | 1 |
| App sidebar (groups, collapse, promo slot) | DS §6 | 08.18 | Y | Y | Y | Y | Y | - | - | - | - | 1 | 1 |
| App top bar | DS §6 | 08.18 | Y | Y | Y | - | - | - | - | - | - | 1 | 1 |
| Account menu (submenus: theme, language, legal) | DS §6 | 08.18 | Y | Y | Y | Y | Y | - | - | - | - | 1 | 1 |
| Workspace switcher | DS §9, MS §11 | 11.03 | Y | Y | Y | Y | Y | Y | Y | Y | Y | 1 | 1 |
| Theme switch | DS §6, D-007 | 07.03 | Y | Y | Y | Y | - | - | - | - | - | 1 | 1 |
| Mobile bottom tab bar | DS §11 | 07.11 | Y | - | Y | Y | Y | - | - | - | - | 1 | 1 |
| Pill input with attached button | DS §6 | 08.19 | Y | Y | Y | - | Y | Y | Y | Y | - | 1 | 1 |
| Toggle switch | DS §6 | 08.19 | Y | Y | Y | Y | Y | Y | - | Y | - | 1 | 1 |
| Dropdown filter chip | DS §6 | 08.19 | Y | Y | Y | Y | Y | - | - | - | Y | 1 | 2 |
| Featured banner carousel | DS §6 | 08.20 | Y | Y | Y | Y | - | Y | - | Y | Y | 1 | 2 |
| Row header with rail arrows | DS §6 | 08.20 | Y | Y | Y | Y | Y | Y | - | - | - | 1 | 2 |
| Stat tile | DS §6 | 08.20 | Y | - | - | - | - | Y | - | Y | Y | 1 | 2 |
| Bento card with mini-UI | DS §6 | 08.20 | Y | Y | - | - | - | - | - | - | - | 1 | 1 |
| Campaign list row (thumbnail, badges, counts, Submit, menu) | DS §8 | DS.04 | Y | Y | Y | Y | Y | Y | - | Y | Y | 1 | 2 |
| Payout-model picker (4 coloured cards) | DS §9 | 15.04 | Y | Y | Y | Y | Y | - | - | Y | - | 1 | 2 |
| Earnings state timeline | DS §8 | 09.C08 | Y | - | - | - | - | Y | - | Y | Y | 1 | 3 |
| AI search bar (cycling placeholder, Tab accept) | DS §8 | 10.09 | Y | Y | Y | Y | Y | Y | - | Y | Y | 2 | 2 |
| Submission review card | DS §9, MS §20 | 20.01 | Y | Y | Y | Y | Y | Y | Y | Y | Y | 3 | 3 |
| Video player with timestamped comments | DS §12 | DS.11 | Y | Y | Y | Y | Y | Y | - | Y | - | 3 | 3 |
| Application review card (profile, stats, Accept/Decline) | DS §9 | DS.08 | Y | Y | Y | Y | Y | Y | Y | Y | Y | 2 | 2 |
| Support launcher | DS §6 | 08.21 | Y | Y | Y | Y | - | - | - | - | - | 2 | 2 |
| Video lightbox | DS §6 | 08.21 | Y | - | Y | - | - | Y | - | Y | - | 2 | 2 |
| Avatar (ring variant) | DS §6 | 08.10 | Y | - | - | - | - | Y | - | Y | Y | 1 | 1 |
| Platform icon set (labelled SVG) | DS §12 | 07.10 | Y | - | - | - | Y | - | - | - | - | 1 | 1 |
| Money display (INR, tabular, state label) | MS §7, §46 | 46.01 | Y | - | - | - | - | Y | - | Y | Y | 1 | 2 |
| Demo-data label | MS §10.1 | 10.03 | Y | - | - | - | - | - | - | - | - | 1 | 1 |
| `FeatureGatedNotice` (unavailable-state explanation) | MS §8, §9 | 08.17, 09.X01 | Y | - | Y | - | - | - | - | - | - | 1 | 1 |

### 10.3 Component-to-phase summary

| Phase | Components |
|---|---|
| **1** | Tokens (both themes), fonts, `Logo`, all shell/navigation components, buttons, inputs incl. currency, select/multi-select/date/platform selector, modal/dialog/slide-over/tooltip/popover, tabs/accordion/breadcrumbs/pagination, data table + sortable headers, skeleton/empty/error/toast, all cards (Storybook with labelled demo data), progress/earnings/wallet cards, charts, timeline, badges, notification menu, command palette, wizard, receipt, fraud evidence panel, permission-aware menu, pill input, toggle, filter chip, carousel, rail header, stat tile, bento, list row, payout picker, timeline, avatar, platform icons, money display, demo label, `FeatureGatedNotice` |
| **2** | Rich text editor, file uploader + drop zone, AI search bar, application review card, support launcher, video lightbox; first real use of campaign/brand/creator cards, wizard, filters |
| **3** | Submission review card, video player with timestamped comments; real data in charts, earnings cards, fraud evidence panel |
| **4** | Real data in wallet card, transaction receipt, payment/withdrawal flows |

Every component ships with Storybook stories for each required state and both themes, plus axe checks and Playwright screenshots at the 9 viewports where it appears in a page (REQ-08.22, 52.02).

## 11. Open design decisions

| # | Decision | Section |
|---|---|---|
| DD-1 | Geist vs Inter; serif and mono choices | 3 |
| DD-2 | Dark theme values (proposed set), dark `--success` and `--information` | 2.3 |
| DD-3 | Pool colour text treatment; darker ink variants for payout colours | 2.2 |
| DD-4 | Green/gold collisions between payout models, status and brand | 2.2 |
| DD-5 | `--border-control` value for 3:1 input boundaries | 2.1 |
| DD-6 | Marketing H2 36-48 vs MS section heading 22-28; hero mobile size; line heights | 3 |
| DD-7 | Card radius 24 and band radius 32 beyond MS 12-16 | 5 |
| DD-8 | Adopt DS floating shadow value; modal elevation | 6 |
| DD-9 | Motion durations and easing beyond menus | 7 |
| DD-10 | Page gutters and grid columns | 4 |
| DD-11 | Marketing gradient glows (MS §7 limits gradients) | REFERENCE_ANALYSIS RA-15 |
| DD-12 | Final logo, illustration and photography direction | 1 |
