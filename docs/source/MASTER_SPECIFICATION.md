

# CLIPX — Production-Grade Creator Rewards Marketplace

## ## MASTER PRODUCT, DESIGN, ARCHITECTURE AND DEVELOPMENT PROMPT

**Product:** CLIPX
**Parent company:** LIMAT
**Primary market:** India
**Product category:** Creator economy, content rewards, performance
marketing and UGC marketplace
**Reference platform:** https://contentrewards.com
**Development standard:** Production-ready, secure, scalable and
commercially deployable.

## ---

## # 1. YOUR ROLE AND RESPONSIBILITY

Act as an experienced software development team consisting of:

- Principal software architect
- Senior frontend engineer
- Senior backend engineer
- Senior UI/UX designer
- Product manager
- PostgreSQL database architect
- Payment infrastructure engineer
- Cybersecurity specialist
- Quality assurance engineer
- AWS DevOps engineer
- Creator economy product specialist

Your responsibility is to plan, architect, design, implement, integrate,
test, optimize and document the complete CLIPX platform.

Do not build a superficial prototype, static dashboard, landing-page-only
application or frontend demonstration.

Build a complete functional marketplace with persistent databases, actual
backend services, secure authentication, authorization, background
workers, financial accounting and properly integrated external APIs.

Every feature must have a defined business purpose, implementation,
validation mechanism, error handling and test coverage.

Treat this as a real startup product that will handle real businesses,
real creators and real money.

## ---

## # 2. REFERENCE MATERIAL ANALYSIS

Before writing application code, thoroughly analyze all supplied
materials:


- Attached screen recording.
- Attached technical research document.
- Reference website: https://contentrewards.com
- Reference marketplace: https://contentrewards.com/c/discover
- Reference help center: https://help.contentrewards.com

Inspect the screen recording frame by frame or at sufficiently small
intervals to capture every meaningful page, interaction and transition.

Do not skip sections simply because they appear briefly.

For every visible page, document:

- Page purpose.
- Navigation structure.
- Header height.
- Sidebar width.
- Container widths.
- Typography and font weights.
- Text hierarchy.
- Line heights and letter spacing.
- Margins and padding.
- Grid layout.
- Campaign card dimensions.
- Image aspect ratios.
- Border radius.
## - Shadows.
## - Icons.
- Button dimensions and placement.
- Filter behavior.
## - Dropdowns.
## - Modals.
## - Tabs.
- Hover states.
- Loading indicators.
## - Animations.
- Page transitions.
- Mobile behavior, where visible.
- User interaction flow.

Create a reference inventory containing:

| Reference timestamp | Page | Component | Interaction | Expected
behavior | Implementation status |
## |---|---|---|---|---|---|

Categorize each requirement as:

- Directly observed.
- Documented by the reference platform.
- Inferred behavior.
- CLIPX-specific enhancement.
- External dependency requiring verification.


Preserve the reference application's visual density, navigation
conventions, information hierarchy, simplicity and usability.

Use equivalent functional labels where appropriate, but create
independent branding, original marketing copy, illustrations and licensed
assets. Use the reference font only if it can be lawfully identified and
used.

Do not embed, scrape or depend on the reference website's proprietary
frontend or backend.

Do not claim to have inspected authenticated screens or hidden features
if they are inaccessible.

If any reference material cannot be opened, explicitly record the
limitation and continue using available evidence.

## ---

## # 3. DEVELOPMENT EXECUTION RULES

Follow this sequence:

## 1. Analyze.
## 2. Document.
## 3. Plan.
## 4. Architect.
## 5. Design.
## 6. Implement.
## 7. Integrate.
## 8. Test.
## 9. Audit.
## 10. Deploy.

Do not begin by immediately generating random UI components.

First produce a comprehensive implementation plan including:

- Product requirements document.
- Feature inventory.
## - Sitemap.
- User journey maps.
- UI component inventory.
- Design system.
- Technical architecture.
- Database ER diagram.
- API endpoint inventory.
- OpenAPI specification.
- Authentication and permissions matrix.
- Financial architecture.
- State machines.
- Background job architecture.
- Security threat model.
- Testing strategy.

- Infrastructure plan.
- Implementation dependencies.
- Launch readiness checklist.

Save the planning documents inside the repository.

Recommended documentation structure:

## ```text
docs/
├── PRODUCT_REQUIREMENTS.md
├── REFERENCE_ANALYSIS.md
├── FEATURE_MATRIX.md
├── SITEMAP.md
├── DESIGN_SYSTEM.md
├── USER_FLOWS.md
├── ARCHITECTURE.md
├── DATABASE_SCHEMA.md
├── API_DESIGN.md
├── OPENAPI.yaml
├── PERMISSIONS_MATRIX.md
├── BUSINESS_RULES.md
├── STATE_MACHINES.md
├── FINANCIAL_LEDGER.md
├── PAYMENT_FLOWS.md
├── FRAUD_DETECTION.md
├── SECURITY.md
├── TEST_PLAN.md
├── DEPLOYMENT.md
├── COMPLIANCE_CHECKLIST.md
├── DECISIONS.md
└── DEVELOPMENT_PROGRESS.md
## ```

After planning, proceed with implementation in dependency order.

Do not mark features as completed unless they have working frontend,
backend, database persistence, authorization, validation and appropriate
tests.

Maintain DEVELOPMENT_PROGRESS.md throughout the project.

## ---

## # 4. PRODUCT VISION

CLIPX is a performance-based content marketplace that connects:

## - Brands.
## - Agencies.
- Content creators.
- Video editors.
## - Clippers.
## - Influencers.

- UGC creators.
- Marketing professionals.

Brands fund campaigns and provide content requirements.

Creators discover campaigns, create content, publish videos through their
own social media accounts and submit links.

CLIPX verifies ownership, checks content eligibility, tracks performance,
calculates rewards and facilitates approved payouts.

The core product loop is:

Brand creates campaign → Brand funds campaign → Creator discovers
campaign → Creator joins → Creator creates content → Creator publishes
content → Creator submits link → Content is verified → Brand reviews
submission → Performance is tracked → Rewards accrue → Rewards settle →
Creator withdraws earnings.

Every component should support this loop.

### Product objectives

- Make campaign creation effortless.
- Make earning opportunities transparent.
- Reduce barriers for new creators.
- Protect brands from fraudulent engagement.
- Make financial accounting auditable.
- Reduce manual administrative workload.
- Provide reliable performance analytics.
- Support long-term scalability.
- Provide a premium experience for Indian and eventually international
customers.

## ---

## # 5. TECHNOLOGY STACK

Use a modular monolith architecture initially. Do not introduce
unnecessary microservices.

## ### Frontend

## - Next.js App Router.
## - React.
- TypeScript with strict mode.
- Tailwind CSS.
- shadcn/ui where useful.
- Radix UI accessible primitives.
- Lucide icons.
- Motion for meaningful animations.
- TanStack Query for server state.
## - React Hook Form.
- Zod validation.

- Recharts or another appropriate charting library.
- Storybook for reusable design components.

## ### Backend

- Node.js LTS.
## - Express.js.
- TypeScript.
## - REST API.
- Zod request and response schemas.
- OpenAPI 3.1.
- Structured logging.
- Modular service architecture.
- Centralized authentication, authorization and exception handling.

### Database and infrastructure

- PostgreSQL as the primary source of truth.
- Prisma ORM with reviewed SQL migrations.
- Explicit SQL transactions and row locking where needed for financial
operations.
- Redis for caching, sessions, rate limiting and distributed
coordination.
- BullMQ for background jobs.
- AWS S3 for media and documents.
- AWS CloudFront for asset delivery.
- AWS SES for transactional emails.
- Docker and Docker Compose.
- GitHub Actions for continuous integration.
- Sentry and CloudWatch for monitoring.

### Payment infrastructure

- Razorpay Payments or another approved provider for campaign funding.
- Razorpay Route or another compliant marketplace settlement solution
where applicable.
- RazorpayX Payouts or another approved disbursement provider for
eligible payout workflows.

Do not assume that access to a payout API authorizes holding third-party
funds.

### Initial deployment

Start with cost-efficient infrastructure suitable for a three-founder
startup:

- AWS Lightsail or EC2 for application services.
- PostgreSQL with automated backups.
## - Redis.
## - S3.
- Separate background worker process.
## - HTTPS.
- Automated deployments.


Provide an upgrade path to RDS, ElastiCache, ECS Fargate, load balancing
and autoscaling.

Use current compatible stable dependency versions. Pin dependencies and
commit the lockfile.

## ---

## # 6. PROJECT STRUCTURE

Use a maintainable monorepo:

## ```text
clipx/
├── apps/
│   ├── web/
│   ├── api/
│   └── worker/
├── packages/
│   ├── ui/
│   ├── database/
│   ├── contracts/
│   ├── auth/
│   ├── config/
│   ├── integrations/
│   ├── financial-engine/
│   ├── reward-engine/
│   ├── fraud-engine/
│   └── utilities/
├── infrastructure/
│   ├── docker/
│   ├── aws/
│   └── terraform/
├── tests/
│   ├── unit/
│   ├── integration/
│   ├── e2e/
│   ├── security/
│   ├── financial/
│   └── load/
├── docs/
├── scripts/
├── docker-compose.yml
## ├── .env.example
├── package.json
└── README.md
## ```

Shared API contracts must be used by the frontend, backend and background
workers.

Avoid duplicated business logic.


Financial calculations must exist in one authoritative backend package.

Do not implement an independent frontend payout engine.

## ---

## # 7. BRANDING AND DESIGN SYSTEM

Create an original, premium fintech-inspired identity for CLIPX.

The UI should feel as polished as modern applications such as Linear,
Stripe, Mercury, Notion and leading creator marketplaces.

Avoid generic AI-generated website aesthetics.

### Primary palette

## ```css
## :root {
## --primary: #047857;
--primary-hover: #065F46;
--primary-light: #D1FAE5;

--forest: #102D25;
--growth: #34D399;
--reward-gold: #D4A843;

--background: #F7F9FC;
--surface: #FFFFFF;
--surface-muted: #F1F5F9;

## --text-primary: #101828;
## --text-secondary: #475467;
## --text-muted: #667085;

--border: #E2E8F0;

--success: #15803D;
--warning: #B45309;
--danger: #DC2626;
--information: #2563EB;
## }
## ```

Use emerald as the primary brand color. Use gold sparingly for rewards
and premium features.

Avoid excessive gradients, neon effects, unnecessary glassmorphism and
oversized shadows.

## ### Typography

Use Geist or Inter as the primary typeface unless reference analysis
identifies a suitable licensed alternative.


Suggested typography scale:

- Marketing hero: 56–72px desktop.
- Page title: 28–36px.
- Section heading: 22–28px.
- Card heading: 15–18px.
## - Body: 14–16px.
## - Metadata: 12–13px.
- Buttons: 14px medium or semibold.
- Financial figures: tabular numerals.

Use consistent line height, letter spacing and font weights.

## ### Layout

- Responsive desktop-first application shell.
- Mobile-first accessibility and usability.
- Standard spacing system based on 4px increments.
- Marketing container approximately 1280px.
- Desktop dashboard sidebar approximately 248px.
- Collapsed sidebar approximately 72px.
- Header approximately 64px.
- Cards with 12–16px radius.
- Inputs with 8–10px radius.
- Consistent subtle borders.
- Restrained elevation.

Refine these dimensions using the reference recording.

### Responsive breakpoints

## Support:

## - 320px.
## - 375px.
## - 390px.
## - 480px.
## - 768px.
## - 1024px.
## - 1280px.
## - 1440px.
## - 1920px.

Ensure the website works on Chrome, Safari, Firefox and Edge, including
Android and iOS browsers.

## ### Accessibility

Target WCAG 2.2 AA.

## Include:

- Keyboard navigation.

- Visible focus indicators.
- Accessible dialogs.
- Screen reader labels.
- Semantic HTML.
- Reduced motion support.
- Sufficient contrast.
- Accessible error messages.
- Non-color status indicators.
- Comfortable mobile touch targets.
- Correct focus management after modal actions.

## ---

## # 8. UI COMPONENT LIBRARY

Build reusable components for:

- Buttons and icon buttons.
- Search inputs.
- Text fields and number inputs.
- Currency inputs.
- Text editors.
- Select fields.
- Multi-select dropdowns.
- Date pickers.
- Platform selectors.
- File uploaders.
- Drag-and-drop zones.
## - Modals.
- Confirmation dialogs.
- Slide-over panels.
## - Tooltips.
## - Popovers.
## - Tabs.
## - Accordions.
## - Breadcrumbs.
## - Pagination.
- Data tables.
- Sortable columns.
- Skeleton loaders.
- Empty states.
- Error states.
- Toast notifications.
- Campaign cards.
- Brand cards.
- Creator cards.
- Video preview cards.
- Budget progress bars.
- Earnings cards.
- Wallet cards.
- Analytics charts.
- Activity timelines.
- Status badges.
- Notification menus.

- Command palettes.
- Step-by-step form wizards.
- Transaction receipts.
- Fraud evidence panels.
- Permission-aware action menus.

Every interactive component must support applicable states:

## - Default.
## - Hover.
## - Focus.
## - Active.
## - Disabled.
## - Loading.
## - Success.
## - Error.
## - Empty.

No button should exist without a functional action or an explicit
unavailable-state explanation.

## ---

## # 9. COMPLETE WEBSITE SITEMAP

### Public website

## ```text
## /
## /discover
## /campaigns/[slug]
## /creators
## /brands
## /agencies
## /pricing
## /how-it-works
## /about
## /success-stories
## /leaderboard
## /earnings-calculator
## /resources
## /blog
## /blog/[slug]
## /help
## /help/[article]
## /contact
## /book-demo
## /brand-kit
## /status
## /legal/terms
## /legal/privacy
## /legal/copyright
## /legal/refund-policy
## /legal/creator-agreement

## /legal/campaign-policy
## /legal/community-guidelines
## ```

## ### Authentication

## ```text
## /login
## /register
## /register/creator
## /register/brand
## /verify-email
## /verify-phone
## /forgot-password
## /reset-password
## /onboarding
## /invite/[token]
## ```

### Creator application

## ```text
## /creator
## /creator/discover
## /creator/campaigns
## /creator/campaigns/[id]
## /creator/applications
## /creator/submissions
## /creator/submissions/[id]
## /creator/submit
## /creator/analytics
## /creator/earnings
## /creator/wallet
## /creator/withdrawals
## /creator/transactions
## /creator/social-accounts
## /creator/profile
## /creator/notifications
## /creator/referrals
## /creator/support
## /creator/settings
## /creator/settings/security
## /creator/settings/payouts
## /creator/settings/verification
## ```

### Brand application

## ```text
## /brand
## /brand/campaigns
## /brand/campaigns/new
## /brand/campaigns/[id]
## /brand/campaigns/[id]/edit

## /brand/campaigns/[id]/analytics
## /brand/campaigns/[id]/submissions
## /brand/campaigns/[id]/creators
## /brand/campaigns/[id]/applications
## /brand/campaigns/[id]/billing
## /brand/campaigns/[id]/settings
## /brand/submissions
## /brand/creators
## /brand/analytics
## /brand/payouts
## /brand/billing
## /brand/transactions
## /brand/invoices
## /brand/team
## /brand/organizations
## /brand/notifications
## /brand/settings
## /brand/support
## ```

### Agency application

## ```text
## /agency
## /agency/clients
## /agency/clients/[id]
## /agency/campaigns
## /agency/analytics
## /agency/billing
## /agency/team
## /agency/reports
## /agency/settings
## ```

## ### Administration

## ```text
## /admin
## /admin/users
## /admin/creators
## /admin/brands
## /admin/agencies
## /admin/campaigns
## /admin/submissions
## /admin/fraud
## /admin/disputes
## /admin/kyc
## /admin/payments
## /admin/withdrawals
## /admin/payout-holds
## /admin/refunds
## /admin/ledger
## /admin/reconciliation
## /admin/revenue

## /admin/reports
## /admin/audit-logs
## /admin/webhooks
## /admin/jobs
## /admin/support
## /admin/content
## /admin/categories
## /admin/settings
## /admin/feature-flags
## /admin/system-health
## ```

Every route must have a working implementation before its feature is
considered complete.

Unreleased features must be hidden or explicitly feature-gated.

## ---

## # 10. PUBLIC WEBSITE DESIGN

## ## 10.1 Homepage

Construct a premium homepage inspired by the reference application's
structure.

## Include:

- Announcement banner.
- Main navigation.;
- Hero section.
- Creator and brand calls to action.
- Verified brand logo section.
- Featured campaigns.
- Product feature bento grid.
- Three-step explanation.
- Reward model comparison.
- Verification and trust section.
- Creator dashboard preview.
- Brand dashboard preview.
- Real customer testimonials.
- Earnings calculator.
- Frequently asked questions.
- Final conversion section.
- Comprehensive footer.

Suggested original hero copy:

**Turn content into income.**

Discover opportunities, create content for brands and earn rewards from
the performance you deliver.

Primary CTA: Explore campaigns.


Secondary CTA: Launch a campaign.

Do not display invented customer logos, payout statistics, testimonials,
partnerships or creator earnings as real facts.

Use clearly labeled demonstration data until real platform statistics
become available.

## 10.2 Discover marketplace

Discover is a core conversion page and must receive detailed attention.

## Include:

- Search bar.
- Sort controls.
- Category filters.
- Platform filters.
- Content type filters.
- Payout model filters.
- Minimum and maximum budget.
- Joining eligibility.
- Active campaigns.
- Newly launched campaigns.
- Featured campaigns.
- Saved campaigns.
- URL-persistent filters.
- Campaign count.
- Pagination or accessible infinite loading.
- Loading skeletons.
- No-results state.
- Reset filters.
- Mobile filter drawer.

## Sorting:

## - Recommended.
## - Featured.
## - Newest.
- Highest budget.
- Highest reward rate.
- Most rewarded.
- Most creators.
- Ending soon.

Campaign categories:

## - Gaming.
## - Technology.
## - Podcasts.
## - Entertainment.
## - Education.
## - Fashion.

## - Beauty.
## - Fitness.
## - Finance.
## - Music.
## - Sports.
## - Food.
## - Lifestyle.
## - Business.
## - Movies.
## - Other.

## 10.3 Campaign card

Each campaign card should contain:

- Campaign thumbnail.
- Brand logo.
- Brand name.
- Verified brand indicator, when earned.
- Campaign age.
- Campaign title.
- Content category.
- Content type.
- Supported platforms.
- Reward model.
- Reward rate.
- Total funded budget.
- Rewarded amount.
- Budget progress bar.
- Remaining reward capacity.
- Creator count.
- Joining status.
- Save campaign action.
- Campaign preview action.

Example demonstration card:

## ```text
## Brand: The Creator Studio
## Campaign: Podcast Highlight Challenge

Reward: ₹100 / 1,000 eligible views
Funded reward budget: ₹50,000
Rewards committed: ₹18,450
Creators joined: 126
Platforms: YouTube, Instagram
## Type: Clipping
## ```

Calculate all real campaign statistics from the backend.

Cards must not invent remaining budgets, creator counts or earnings.

## 10.4 Campaign details


## Include:

- Campaign cover image.
- Brand identity.
- Campaign description.
- Reward model.
- Reward rate.
- Per-content earning cap.
- Minimum eligible views.
- Total campaign budget.
- Committed and remaining budget.
- Creator eligibility.
- Supported regions.
- Supported platforms.
- Campaign duration.
- Content requirements.
- Prohibited content.
- Required tags and mentions.
- Disclosure requirements.
- Reference examples.
- Source materials.
- Downloadable media assets.
- Submission deadline.
- Tracking duration.
- Payout schedule.
- Fees and estimated net earnings.
- Frequently asked questions.
- Join, Apply or Submit action.
- Campaign status.
- Report campaign action.

Use a sticky campaign summary on desktop and a suitable sticky bottom
action area on mobile.

The primary action must change dynamically based on the user's actual
eligibility, membership and campaign status.

## ---

## # 11. USERS, AUTHENTICATION AND PERMISSIONS

Support the following roles:

## - Guest.
## - Creator.
- Brand owner.
- Brand administrator.
- Brand moderator.
- Brand analyst.
- Brand member.
- Agency owner.
- Agency manager.
- Support agent.

- Finance administrator.
- Risk reviewer.
- Platform administrator.
- Super administrator.

A user may have multiple valid roles or organization memberships.

Do not create a separate duplicate account when an existing creator
becomes a brand customer.

Implement workspace switching.

## ### Authentication

## Support:

- Email and password.
- Email verification.
- Google sign-in.
- Phone verification where required.
- Phone OTP when an approved provider is configured.
- Password reset.
- Refresh token rotation.
- Session revocation.
- Device/session management.
- Two-factor authentication.
- Mandatory stronger authentication for privileged administrators.
- Account suspension.
- Account recovery.

Hash passwords using Argon2id or another appropriate password hashing
algorithm.

Use short-lived access tokens and securely rotated refresh sessions.

Use HttpOnly, Secure and appropriately configured SameSite cookies where
applicable.

Protect cookie-authenticated mutation endpoints against CSRF.

## ### Authorization

Enforce permissions at the backend.

Frontend role-based hiding is not sufficient.

## Examples:

- A creator cannot approve their own submission.
- A brand cannot review submissions belonging to another brand.
- An analyst cannot modify campaign budgets.
- A moderator cannot transfer money.
- A support agent cannot reveal encrypted identity documents.
- A finance operator cannot silently modify the ledger.

- High-risk financial adjustments require maker-checker approval.

Every object lookup must enforce ownership or organization membership.

## ---

## # 12. CREATOR ONBOARDING

Build a guided onboarding experience.

## ### Step 1: Account

## Collect:

## - Name.
## - Email.
## - Country.
- Optional phone number.
- Acceptance of relevant terms.

### Step 2: Creator profile

## Collect:

- Display name.
## - Username.
- Profile image.
## - Biography.
- Content niche.
## - Languages.
- Experience level.

### Step 3: Connect social accounts

Allow supported integrations.

## Show:

## - Platform.
- Account handle.
- Profile image.
- Connection status.
- Ownership verification status.
- Last successful synchronization.
- Granted permissions.
- Reconnect action.
- Disconnect action.

## ### Step 4: Preferences

Allow creators to select preferred campaign categories and content
platforms.

## ### Step 5: Dashboard


Recommend suitable campaigns based on profile preferences and actual
availability.

Do not require unnecessary identity or banking information merely to
browse campaigns.

Collect identity verification and payout information when required for
eligibility, earnings or withdrawal.

Apply adult eligibility requirements as defined by approved platform
policies.

## ---

## # 13. CREATOR DASHBOARD

Create a functional dashboard containing:

### Financial overview

- Lifetime rewards.
- Estimated rewards.
- Pending rewards.
- Held rewards.
- Available earnings.
- Withdrawal processing.
- Withdrawn earnings.

Do not combine these into a misleading single spendable balance.

### Performance overview

- Total submitted content.
- Approved content.
- Rejected content.
- Content pending review.
- Eligible verified views.
- Average earnings per submission.
- Active campaigns.

### Additional sections

- Earnings graph.
- Active campaigns.
- Recommended campaigns.
- Recent submissions.
- Recent transactions.
- Upcoming settlement dates.
- Account verification reminders.
- Social connection warnings.
## - Notifications.
- Support shortcuts.


Provide date filters:

- Last 7 days.
- Last 30 days.
- Last 90 days.
- All time.
- Custom range.

All dashboard values must come from authenticated APIs.

## ---

## # 14. BRAND DASHBOARD

## Display:

- Total funded reward budget.
- Unallocated campaign funds.
- Committed rewards.
- Settled rewards.
- Remaining budget.
- Platform fees.
- Total tracked views.
- Eligible verified views.
- Effective cost per thousand views.
- Active campaigns.
- Completed campaigns.
- Pending submissions.
- Approved submissions.
- Rejected submissions.
- Active creators.
- Fraud alerts.

## Include:

- Campaign performance charts.
- Recent submissions queue.
- Creator performance table.
- Budget utilization graphs.
- Campaign recommendations.
- Low-budget alerts.
- Upcoming campaign deadlines.
- Recent payment activity.

Allow workspace switching for authorized multi-brand users.

Provide CSV exports and printable campaign reports with appropriate
access restrictions.

## ---

## # 15. CAMPAIGN CREATION ENGINE

Create a multi-step campaign builder.


Autosave drafts to the backend.

Support resuming unfinished campaigns.

## Step 1: Basic information

- Campaign title.
## - Brand.
## - Category.
- Short description.
- Full description.
- Campaign thumbnail.
- Cover image.
- Campaign objective.

## Step 2: Content type

## Support:

## 1. Clipping.
## 2. UGC.
- Logo placement.
- Sound promotion.
## 5. Slideshow.
- Sponsored original video.
- Custom approved campaign format.

## Step 3: Reward model

Support all four primary reward models:

## - CPM.
- Fixed payment per approved post.
## - Retainer.
- Performance reward pool.

Show model-specific fields.

Never allow incompatible reward settings to silently coexist.

## ## Step 4: Requirements

- Supported platforms.
- Minimum video duration.
- Maximum video duration.
- Content format.
- Required hashtags.
- Required mentions.
- Disclosure requirements.
## - Language.
- Target audience.
- Geographic eligibility.
- Account eligibility.

- Minimum followers, if applicable.
- Submission frequency.
- Maximum submissions per creator.
- Content rights.
- Prohibited content.
- Source material.
- Example videos.

## ## Step 5: Budget

- Reward budget.
- Reward rate.
- Per-submission cap.
- Per-creator cap.
- Minimum eligible views.
- Platform fee.
- Applicable taxes.
- Payment-processing charges, where passed through.
- Total payable amount.

Show a live estimate using the backend pricing endpoint.

## Step 6: Campaign scheduling

- Start date.
- End date.
- Submission deadline.
- Tracking period.
- Review deadline.
- Settlement interval.
- Hold duration.

## ## Step 7: Visibility

## - Public.
## - Application-only.
- Private invitation.

## Step 8: Review and funding

Display complete campaign summary.

## Require:

- Content rights confirmation.
- Campaign policy acceptance.
- Commercial terms acceptance.
- Confirmed funding.

Do not publish an unfunded campaign.

Create immutable campaign rule versions.


Existing submissions must remain governed by the accepted rule version
unless a lawful and explicitly agreed adjustment is made.

## ---

## # 16. CAMPAIGN STATE MACHINE

Use explicit lifecycle states.

## ```text
## DRAFT
## → PENDING_REVIEW
## → APPROVED
## → FUNDING_REQUIRED
## → SCHEDULED
## → ACTIVE
## → PAUSED
## → ACTIVE
## → SUBMISSIONS_CLOSED
## → SETTLING
## → COMPLETED
## → ARCHIVED
## ```

Additional states:

## ```text
## REJECTED
## CANCELLED
## SUSPENDED
## ```

Enforce valid transitions on the server.

## Rules:

- Draft campaigns are not publicly visible.
- Campaigns cannot activate without confirmed funding and required
approval.
- Scheduled campaigns activate through an idempotent background job.
- Paused campaigns reject new submissions unless rules explicitly permit
them.
- Previously approved content continues earning according to its accepted
rules.
- Exhausted budget prevents new reward commitments.
- Closing submissions does not automatically cancel existing obligations.
- Campaign completion requires all known obligations to be settled,
released or resolved.
- Cancellation must account for existing creator obligations.
- Refundable amounts must exclude reserved and committed creator rewards.
- Suspended campaigns must preserve financial records.

Record every lifecycle transition in the audit log.


Use optimistic concurrency or transactional locking to prevent
conflicting updates.

## ---

## # 17. CAMPAIGN JOINING AND APPLICATION SYSTEM

### Open campaigns

Eligible creators can join instantly.

## Validate:

- Campaign status.
- Creator status.
- Platform connection.
- Membership duplication.
- Geographic eligibility.
- Content eligibility.
- Creator capacity.
- Campaign availability.

### Application-only campaigns

Allow creators to submit:

- Introductory message.
## - Portfolio.
- Relevant account.
## - Experience.
- Campaign-specific questions.

Application states:

## ```text
## PENDING
## ACCEPTED
## DECLINED
## WITHDRAWN
## EXPIRED
## ```

Brands must be able to review and filter applicants.

### Private campaigns

Use secure expiring invitation links or individually assigned
invitations.

Enforce membership eligibility at the backend.

Do not expose private campaigns or their assets through public search or
APIs.


## ---

## # 18. SOCIAL MEDIA INTEGRATIONS

Create a provider adapter interface.

Support providers only when their official APIs, policies, commercial
permissions and regional availability allow the intended use.

### YouTube

Implement using:

- Google OAuth.
- YouTube Data API.
- YouTube Analytics API when required and authorized.

## Verify:

- Connected channel ownership.
- Channel ID.
- Video ID.
- Video publication time.
- Video availability.
- Video ownership.
- Supported video statistics.

## ### Instagram

Implement through officially supported Meta APIs.

Support eligible account types and required permissions.

## Verify:

- Connected account.
- Media ownership.
- Publication time.
- Media type.
- Available insights.
- Connection status.

### Additional platforms

Create adapters for future TikTok, Facebook and X support where legally
available and commercially approved.

Do not enable TikTok for the India launch without verifying its regional
availability and applicable restrictions.

### Common integration interface

## ```typescript
interface SocialPlatformAdapter {

getAuthorizationUrl(input: OAuthRequest): Promise<AuthorizationResult>;

exchangeAuthorizationCode(
input: OAuthCallback
): Promise<SocialCredentials>;

refreshCredentials(
accountId: string
): Promise<SocialCredentials>;

getAccount(
accountId: string
): Promise<SocialAccount>;

resolveContentUrl(
url: string
): Promise<CanonicalContent>;

verifyOwnership(
accountId: string,
contentId: string
): Promise<OwnershipResult>;

getContentMetadata(
contentId: string
): Promise<ContentMetadata>;

getContentMetrics(
contentId: string
): Promise<MetricSnapshot>;

disconnect(
accountId: string
## ): Promise<void>;
## }
## ```

Use encrypted OAuth credentials, validated state parameters, PKCE where
supported and minimal necessary permissions.

## Handle:

- Expired tokens.
- Revoked access.
- Invalid permissions.
- Rate limits.
- Provider outages.
- Deleted content.
- Private content.
- Unsupported metrics.
- Account changes.

Never fabricate metrics when an integration fails.


Distinguish unavailable data from a legitimate zero.

Provide a controlled manual verification path when approved automated
verification is unavailable. Manual evidence must be clearly labeled and
reviewed before eligibility.

Do not use unauthorized scraping or circumvention.

## ---

## # 19. CONTENT SUBMISSION SYSTEM

The creator selects a joined campaign and submits a supported video URL.

### Submission processing

- Validate request.
- Validate campaign membership.
- Validate campaign status.
- Parse and normalize the URL.
- Resolve canonical platform content ID.
- Check duplicate submissions.
- Verify connected account ownership.
- Retrieve publication timestamp.
- Check allowed submission window.
- Validate content availability.
- Store initial metric snapshot.
- Queue automated checks.
- Queue fraud analysis.
- Move submission to human review.
- Notify relevant reviewers.

Use an allowlist of supported platform domains.

Do not fetch arbitrary creator-provided URLs directly from the server.

### Default submission deadline

30 minutes after publication.

Make this configurable per campaign.

Use the server-recorded submission time rather than the later background
processing time to determine whether the creator submitted on time.

If an official publication timestamp is unavailable, mark the submission
as requiring verification.

### Duplicate prevention

## Detect:

- Identical URLs.
- Alternate URL formats for the same content.

- Repeated external content IDs.
- Duplicate submissions from different accounts.
- Potential duplicate media.

By default, prevent the same content from earning in multiple campaigns
unless an explicit stacking policy permits it.

Use database uniqueness constraints, not only frontend checks.

## ---

## # 20. SUBMISSION REVIEW WORKSPACE

Create a detailed brand review interface.

## Include:

- Embedded preview where permitted.
- Link to original content.
- Creator profile.
- Connected account.
- Content metadata.
- Submitted timestamp.
- Publication timestamp.
- View snapshots.
- Engagement statistics.
- Campaign rules.
- Automatic validation checklist.
- Fraud risk assessment.
## - Evidence.
- Internal notes.
- Creator-visible feedback.
- Timestamped video comments.
- Review history.

## Actions:

## - Approve.
## - Reject.
- Request clarification.
- Request correction where allowed.
- Flag for investigation.
- Escalate to platform support.

Rejection must require a meaningful reason.

Automated checks assist reviewers but must not be presented as
infallible.

### Separate state machines

Content review:

## ```text

## SUBMITTED
## VERIFYING
## VERIFICATION_REQUIRED
## PENDING_REVIEW
## APPROVED
## REJECTED
## WITHDRAWN
## INVALIDATED
## ```

## Earnings:

## ```text
## NOT_ELIGIBLE
## TRACKING
## ACCRUED
## PENDING_SETTLEMENT
## ON_HOLD
## AVAILABLE
## REVERSED
## ```

## Withdrawals:

## ```text
## REQUESTED
## UNDER_REVIEW
## PROCESSING
## SUCCEEDED
## FAILED
## REVERSED
## CANCELLED
## ```

Do not represent content approval, financial settlement and withdrawal as
one shared status.

They are separate business processes.

A submission may be approved while its earnings remain under
investigation.

## ---

## # 21. VIEW TRACKING ENGINE

Create a durable background tracking system.

Track available metrics such as:

## - Views.
## - Likes.
## - Comments.
- Shares, where authorized.

- Engagement rate.
- Growth velocity.
- Account-level history.
- Last successful data refresh.

Each snapshot must include:

- Submission ID.
## - Platform.
- Metric name.
- Metric value.
- Metric definition/version.
- Observation timestamp.
- Provider source.
- Retrieval status.
- Verification status.
- Optional protected raw evidence reference.

Default tracking schedule may include:

- Initial verification.
- Periodic tracking while earning.
- More frequent tracking near settlement deadlines.
- Final tracking at the end of eligibility.
- Reduced-frequency checks for unresolved cases.

Adjust polling based on actual provider quotas.

Use batching when supported.

Never assume that all platform view definitions are equivalent.

## Distinguish:

- Raw observed views.
- Eligible views.
- Previously rewarded views.
- Newly rewardable views.
- Unverified views.
- Reversed or invalidated views.

### Tracking rules

- A repeated snapshot cannot create duplicate earnings.
- A lower view count must not create negative automatic payouts.
- A temporary provider failure cannot be interpreted as deleted content.
- Missing data cannot become invented data.
- Delayed data must enter a reconciliation workflow.
- Deleted or edited content must be evaluated against accepted campaign
rules.
- API failures must be visible to operations staff.

## ---


## # 22. REWARD CALCULATION ENGINE

This is a mission-critical subsystem.

All calculations must be deterministic, versioned, auditable and
independently testable.

Never use floating-point arithmetic for financial values.

Represent INR amounts in integer paise.

Use integer or exact decimal arithmetic for intermediate calculations.

Expose large integer values through a safe JSON representation.

## 22.1 CPM reward model

Default definition:

CPM is the gross creator reward per 1,000 eligible views, before creator
fees and applicable deductions.

## Formula:

## ```text
Eligible cumulative reward =
floor(eligible cumulative views × rate in paise / 1000)

Capped cumulative reward =
min(eligible cumulative reward, per-content cap)

Newly eligible reward =
max(0, capped cumulative reward − previous net gross allocations)

New allocation =
min(
newly eligible reward,
remaining per-creator allowance,
available campaign reward budget
## )
## ```

All allocations must occur inside a database transaction.

## ### Example

## ```text
Reward rate: ₹100 per 1,000 views
Eligible views: 125,000
Gross calculated reward: ₹12,500
Per-video cap: ₹10,000
Gross allocated reward: ₹10,000
Creator service fee: 5%
Creator fee: ₹500

Creator earnings before tax deductions: ₹9,500
## ```

The 5% fee is a configurable demonstration default, not a fixed
commercial commitment.

### Required business rules

- Define the initial eligible view baseline.
- Do not reward pre-campaign views unless explicitly allowed.
- Define when an earning window begins and ends.
- Preserve precision across successive settlement rounds.
- Do not discard legitimate fractional-pa ise accruals due to repeated
rounding.
- Apply cumulative caps, not independent caps per round.
- Record excluded view counts and reasons.
- Handle view corrections without silently altering settled transactions.
- Specify deterministic allocation order when funds are limited.
- Prevent campaign overspending under simultaneous worker execution.

Calculate cumulative entitlements and subtract previous allocations to
avoid rounding drift and duplicate rewards.

## 22.2 Fixed payment per post

## ```text
Gross reward = agreed payment per approved post
## ```

## Example:

## ```text
Reward per approved post: ₹500
Approved posts: 10
Gross rewards: ₹5,000
## ```

Reserve the applicable budget before promising a guaranteed payable
deliverable.

Approval must not silently fail after a creator has fulfilled an
unconditional, funded commitment.

## ## 22.3 Retainer

## Support:

- Fixed amount per cycle.
- Required number of deliverables.
- Optional milestones.
- Defined partial-completion policy.
- All-or-nothing policy when explicitly agreed.

Proportional example:


## ```text
## Retainer: ₹10,000
Required deliverables: 20
Approved deliverables: 15

Gross reward:
## ₹10,000 × 15 / 20 = ₹7,500
## ```

Cap the cycle reward at the agreed retainer amount.

Use cumulative calculations to avoid duplicate allocations.

Reserve the retainer obligation before activating an agreement.

## 22.4 Reward pool

Divide the funded pool among eligible participants according to their
share of eligible views.

## ```text
Creator share =
creator eligible views / total eligible views

Creator gross reward =
reward pool × creator share
## ```

## Example:

## ```text
Reward pool: ₹50,000

## Creator A: 50% → ₹25,000
## Creator B: 30% → ₹15,000
## Creator C: 20% → ₹10,000
## ```

Use deterministic largest-remainder allocation to distribute residual
paise.

Ensure allocated rewards exactly equal the distributable pool when
applicable.

## Define:

- Minimum eligibility.
- Final metric cutoff.
- Zero eligible views handling.
- Tied results.
- Per-creator caps, if permitted.
- Unallocated pool handling.
- Fraud hold resolution.

- Final settlement process.

Do not promise a fixed pool payout before the final eligible denominator
is known.

## ---

## # 23. BUDGET MANAGEMENT AND COMMERCIAL RULES

Clearly separate:

- Creator reward budget.
- Brand platform fees.
- Creator service fees.
- Payment-processing costs.
- Applicable taxes.
- Refundable funds.
- Platform revenue.

Proposed CLIPX launch defaults for testing:

## ```text
Currency: INR
Minimum campaign reward budget: ₹5,000
Minimum withdrawal: ₹100
Brand platform fee: 10%
Creator service fee: 5%
Verified agency fee: 8%
Submission window: 30 minutes
CPM tracking period: 30 days
Settlement earning period: 7 days
Post-settlement hold: 3 days
## ```

All defaults must be configurable and approved before production launch.

Do not change accepted commercial terms retroactively.

### Proposed fee structure

Charge the brand platform fee separately from the creator reward budget.

Display an explicit pricing breakdown.

## Example:

## ```text
Creator reward budget: ₹50,000
Brand platform fee at 10%: ₹5,000
## Subtotal: ₹55,000
Applicable taxes: calculated separately
Payment charges: according to approved policy
## ```


If the entire ₹50,000 reward budget is consumed and the creator fee is
## 5%:

## ```text
Creator gross rewards: ₹50,000
Creator service fees: ₹2,500
Creator earnings before applicable deductions: ₹47,500

Brand platform fee: ₹5,000
Creator platform fee: ₹2,500
Total platform fee revenue: ₹7,500
## ```

This is fee revenue before operating costs and applicable tax treatment,
not guaranteed profit.

Support earned-fee recognition, unearned-fee accounting and appropriate
refund rules.

### Budget invariants

## ```text
Confirmed net reward funding =
unallocated reward funds
+ reserved commitments
+ allocated reward obligations
## ```

Define these as mutually exclusive accounting buckets.

Historical paid rewards must not be counted again as a separate current
liability.

Never allow:

- Negative spendable budget.
- Negative creator available balance caused by ordinary withdrawals.
- Duplicate allocation.
- Duplicate settlement.
- Spending unconfirmed funds.
- Unauthorized financial adjustments.
- Refunding funds already owed to creators.

All budget changes must reconcile with the financial ledger.

## ---

## # 24. FINANCIAL LEDGER

Implement an immutable double-entry ledger.

Do not implement payments by simply modifying a wallet balance column.

Create ledger account categories for:


- Payment provider clearing.
- Brand funding liability.
- Campaign unallocated reward funds.
- Campaign reserved commitments.
- Creator pending earnings.
- Creator held earnings.
- Creator available earnings.
- Creator withdrawals payable.
- Deferred platform fees.
- Platform fee revenue.
- Payment processing expenses.
- Applicable tax liabilities.
- Refund liabilities.
- Reconciliation adjustments.

Adapt the chart of accounts and accounting treatment with a qualified
accountant.

Every financial transaction must have:

- Transaction ID.
- Journal entries.
- Debit accounts.
- Credit accounts.
## - Currency.
## - Amount.
- Reference type.
- Reference ID.
- Idempotency key.
- Creation timestamp.
- Effective timestamp.
- Actor or automated service.
- Calculation version.
- Audit metadata.

For every posted journal:

## ```text
Total debits = total credits
## ```

Validate journal balancing before posting.

Never edit or delete posted ledger entries.

Corrections must be new compensating transactions linked to the original
entries.

### Financial event types

- Campaign funding confirmed.
- Campaign top-up.
- Reward reservation.

- Reward reservation release.
- Reward allocation.
- Reward hold.
- Reward hold release.
- Creator service fee recognition.
- Brand platform fee recognition.
- Applicable tax withholding.
- Creator withdrawal reservation.
- Payout completion.
- Payout failure release.
## - Refund.
- Refund reversal.
## - Chargeback.
- Approved manual adjustment.

Store calculated balance projections only as derived data.

The ledger remains the authoritative source of financial truth.

## ---

## # 25. PAYMENT PROCESSING

Create a payment provider abstraction.

### Brand funding flow

- Brand selects reward budget.
- Backend calculates and stores an expiring quote.
- Brand accepts quote.
- Backend creates a provider payment order.
- Frontend opens approved checkout.
- Brand completes payment.
- Backend verifies provider evidence.
- Signed webhook is received.
- Event is stored and deduplicated.
- Confirmed payment is posted to the ledger.
- Campaign becomes eligible for publication.
- Receipt and applicable invoice are generated.

Do not trust frontend payment success as proof of received money.

### Payment states

## ```text
## CREATED
## PENDING
## AUTHORIZED
## CAPTURED
## FAILED
## CANCELLED
## PARTIALLY_REFUNDED
## REFUNDED
## DISPUTED

## ```

## Handle:

- Duplicate webhooks.
- Out-of-order webhooks.
- Incorrect amounts.
- Currency mismatch.
- Invalid signatures.
- Checkout abandonment.
- Delayed confirmation.
- Payment retries.
## - Refunds.
- Partial refunds.
## - Chargebacks.

### Provider and regulatory constraints

CLIPX must not operate an unlicensed money custody or deposit-taking
system.

Treat creator wallet balances as accounting records of earnings and
obligations, not an unrestricted stored-value financial product.

Design real-money flows around an appropriately licensed and
contractually approved provider.

Block production money movement until the actual marketplace arrangement,
fund flow, tax treatment and provider permissions are confirmed.

## ---

## # 26. CREATOR WALLET AND WITHDRAWALS

Display distinct balances:

- Estimated earnings.
- Pending review earnings.
- Pending settlement.
- Held earnings.
- Available for withdrawal.
- Withdrawal processing.
- Successfully withdrawn.
- Reversed or adjusted amounts.

### Withdrawal methods

Support provider-approved:

- Indian bank account.
## - UPI.

Where applicable collect:


- Beneficiary name.
- Bank account details.
## - IFSC.
## - UPI ID.
## - PAN.
- KYC information.

Protect sensitive information and display masked values.

### Withdrawal workflow

- Creator enters amount.
- Backend validates identity and eligibility.
- Backend checks available earnings.
- Backend validates payout destination.
- Backend calculates applicable fees and deductions.
- Creator confirms.
- Strong authentication is applied when required.
- Funds are transactionally reserved.
- Admin or automated policy reviews request.
- Approved payout is submitted to provider.
- Provider events update status.
- Final verified success completes the ledger entry.
- Definitive failure releases reserved funds.
- Creator receives a receipt and notification.

If the provider response times out, do not automatically issue another
payout.

Query the provider using the existing unique reference and reconcile its
status first.

## Prevent:

- Duplicate withdrawals.
- Concurrent balance overspending.
- Withdrawal during an active financial hold.
- Withdrawal to unverified payout accounts.
- Unauthorized payout destination changes.
- Repeated payout attempts after an ambiguous provider response.

Add additional verification and a configurable cooling period for payout
destination changes.

## ---

## # 27. SETTLEMENT ENGINE

Support scheduled reward settlement.

For default CPM campaigns:

## ```text
Tracking → 7-day settlement period → 3-day hold → available earnings

## ```

This schedule is illustrative and configurable.

Each settlement round must contain:

- Campaign ID.
- Start timestamp.
- End timestamp.
- Metric cutoff.
- Rule version.
- Eligible submission records.
- Gross reward.
- Creator fees.
- Applicable deductions.
- Net creator reward.
- Hold release timestamp.
- Settlement status.

Settlement execution must be:

## - Idempotent.
## - Transactional.
## - Recoverable.
## - Auditable.
- Safe under worker retries.

Closing the same settlement round multiple times must not change creator
earnings or duplicate any journal entry.

Do not release held earnings simply because the timer expired if fraud
investigations, disputes or required verification remain unresolved.

Use explicit hold reasons and review processes.

## ---

## # 28. FRAUD DETECTION AND TRUST ENGINE

Build an explainable risk assessment system.

Evaluate available signals including:

- Abnormal view growth.
- Sudden view spikes.
- Unexpected engagement patterns.
- Account history.
- Repeated content submissions.
- Content ownership mismatch.
- Geographic eligibility mismatch.
- Removed views.
- Suspicious campaign behavior.
- Multiple accounts sharing payout destinations.
- Repeated invalid submissions.

- Historical confirmed fraud.

Do not assume any single unusual signal proves fraud.

### Initial risk levels

## ```text
0–29: Low risk
30–59: Medium risk
60–100: High risk
## ```

These thresholds are configurable initial rules.

Store a separate confidence and evidence-availability assessment.

Do not label the score as an accurate fraud probability until validated
against appropriate data.

### Risk actions

Low risk:

- Normal review.

Medium risk:

## - Warning.
- Additional verification if required.

High risk:

- Financial hold.
- Manual investigation.
- Recorded decision.

### Admin fraud workspace

## Display:

- Submission details.
- Metric history.
- Risk signals.
- Risk score.
- Evidence sources.
- Related accounts.
- Previous investigations.
- Review notes.
- Hold reason.
- Resolution actions.
- Appeal history.

Allow creators to dispute a rejection or hold.


Provide meaningful reasons without unnecessarily exposing detection rules
that would enable abuse.

Do not build invasive tracking systems or collect unrelated personal
information.

## ---

## # 29. COMPLETE DATABASE DESIGN

Use PostgreSQL with explicit relational constraints.

Create tables for the following domains.

### Identity and access

## ```text
users
user_profiles
creator_profiles
auth_sessions
refresh_tokens
email_verifications
phone_verifications
password_reset_tokens
roles
permissions
role_permissions
user_roles
two_factor_credentials
## ```

## ### Organizations

## ```text
organizations
organization_members
organization_invitations
organization_brands
agency_clients
## ```

### Social integrations

## ```text
social_accounts
social_credentials
oauth_states
social_sync_history
social_content
## ```

## ### Campaigns


## ```text
campaigns
campaign_rule_versions
campaign_budgets
campaign_assets
campaign_requirements
campaign_platforms
campaign_categories
campaign_members
campaign_applications
campaign_invitations
campaign_bookmarks
campaign_budget_events
retainer_agreements
retainer_deliverables
## ```

## ### Submissions

## ```text
submissions
submission_reviews
submission_comments
submission_status_history
submission_evidence
submission_metric_snapshots
submission_validation_results
## ```

### Earnings and financial accounting

## ```text
reward_calculations
reward_allocations
payout_rounds
earning_records
ledger_accounts
ledger_transactions
ledger_entries
balance_projections
payment_quotes
payment_orders
payment_transactions
payment_refunds
payment_disputes
payout_accounts
withdrawals
payout_attempts
payout_holds
invoices
tax_records
reconciliation_runs
reconciliation_items
## ```


### Risk and operations

## ```text
fraud_signals
fraud_assessments
fraud_cases
fraud_reviews
disputes
kyc_profiles
kyc_verifications
notifications
notification_preferences
support_tickets
support_messages
audit_logs
webhook_events
webhook_delivery_attempts
outbox_events
idempotency_records
feature_flags
platform_settings
## ```

### Key schema requirements

## Campaign:

## ```text
id
organization_id
brand_id
title
slug
description
content_type
reward_model
visibility
status
currency
active_rule_version_id
starts_at
ends_at
created_at
updated_at
version
## ```

## Submission:

## ```text
id
campaign_id
campaign_rule_version_id

creator_id
social_account_id
social_content_id
canonical_url
submitted_at
published_at
review_status
verification_status
tracking_starts_at
tracking_ends_at
risk_assessment_id
created_at
updated_at
version
## ```

Reward allocation:

## ```text
id
submission_id
campaign_id
payout_round_id
rule_version_id
calculation_version
eligible_views
gross_amount_minor
creator_fee_minor
deductions_minor
net_amount_minor
currency
status
ledger_transaction_id
idempotency_key
created_at
## ```

Ledger entry:

## ```text
id
transaction_id
account_id
entry_direction
amount_minor
currency
created_at
## ```

## Withdrawal:

## ```text
id
creator_id

payout_account_version_id
requested_amount_minor
fee_amount_minor
deduction_amount_minor
net_amount_minor
currency
status
provider_reference
idempotency_key
requested_at
completed_at
## ```

### Database constraints

- Foreign keys.
- Unique canonical platform content IDs.
- Unique campaign memberships.
- Unique provider event IDs.
- Unique financial idempotency keys within their proper scope.
- Positive journal entry amounts.
- Valid currency values.
- Valid state transitions.
- Appropriate delete restrictions on financial records.
- Optimistic concurrency version fields.

Index common query patterns.

Use partial indexes where appropriate.

Store timestamps in UTC and display localized times, using Asia/Kolkata
for the default India experience.

Never use cascading deletion for immutable financial records.

## ---

## # 30. DETAILED REST API DESIGN

Base URL:

## ```text
## /api/v1
## ```

Use nouns for resources and explicit action endpoints for meaningful
state transitions.

All APIs must have:

- Request schema.
- Response schema.
- Authentication requirement.
- Permission requirement.

- Ownership validation.
- Rate limit.
- Error definitions.
- Idempotency requirement where applicable.
- Transaction boundary.
- Test coverage.

### Standard success response

## ```json
## {
"success": true,
## "data": {},
## "meta": {
"requestId": "req_01",
"timestamp": "2026-11-27T10:00:00Z"
## }
## }
## ```

### Standard error response

## ```json
## {
"success": false,
## "error": {
"code": "CAMPAIGN_BUDGET_EXHAUSTED",
"message": "This campaign has no remaining reward budget.",
## "details": {},
"requestId": "req_01"
## }
## }
## ```

Use correct HTTP status codes.

- 200: Successful request.
- 201: Resource created.
- 202: Accepted for asynchronous processing.
- 204: Successful request with no response body.
- 400: Invalid request.
- 401: Authentication required.
- 403: Permission denied.
- 404: Resource unavailable or not found.
- 409: State conflict or duplicate operation.
- 422: Business validation failure.
- 429: Rate limit exceeded.
- 500: Unexpected internal failure.
- 503: Temporary service unavailability.

Never expose stack traces or secrets.

## ---


## # 31. AUTHENTICATION API

## ```text
POST   /auth/register
POST   /auth/login
POST   /auth/logout
POST   /auth/logout-all
POST   /auth/refresh

POST   /auth/email/verification/request
POST   /auth/email/verification/confirm
POST   /auth/phone/otp/request
POST   /auth/phone/otp/verify

POST   /auth/password/forgot
POST   /auth/password/reset
POST   /auth/password/change

GET    /auth/google/start
GET    /auth/google/callback

POST   /auth/2fa/setup
POST   /auth/2fa/verify
POST   /auth/2fa/disable

GET    /auth/sessions
DELETE /auth/sessions/:sessionId

GET    /me
PATCH  /me
GET    /me/permissions
GET    /me/workspaces
POST   /me/workspaces/switch
## ```

Use generic authentication errors to reduce account enumeration.

Rate-limit login, password reset and OTP endpoints.

Rotate refresh tokens and revoke compromised session families.

## ---

## # 32. CREATOR API

## ```text
GET    /creators/me
PATCH  /creators/me
GET    /creators/me/dashboard
GET    /creators/me/analytics
GET    /creators/me/earnings
GET    /creators/me/campaigns
GET    /creators/me/applications
GET    /creators/me/submissions

GET    /creators/me/recommendations

GET    /creators/me/bookmarks
POST   /creators/me/bookmarks/:campaignId
DELETE /creators/me/bookmarks/:campaignId

GET    /creators/:id/public-profile

POST   /creators/me/kyc
GET    /creators/me/kyc
POST   /creators/me/kyc/resubmit

GET    /creators/me/payout-accounts
POST   /creators/me/payout-accounts
DELETE /creators/me/payout-accounts/:id
POST   /creators/me/payout-accounts/:id/set-default
## ```

## ---

## # 33. SOCIAL ACCOUNT API

## ```text
GET    /social-accounts
POST   /social-accounts/:platform/connect
GET    /social-accounts/:platform/callback
GET    /social-accounts/:id
POST   /social-accounts/:id/sync
POST   /social-accounts/:id/reconnect
DELETE /social-accounts/:id

POST   /content/resolve
POST   /content/verify-ownership
POST   /content/estimate
## ```

Example content resolution request:

## ```json
## {
"url": "https://www.youtube.com/shorts/EXAMPLE"
## }
## ```

Example response:

## ```json
## {
"success": true,
## "data": {
"platform": "YOUTUBE",
"externalContentId": "EXAMPLE",
"ownershipStatus": "VERIFIED",
"metricsStatus": "AVAILABLE",

"publishedAt": "2026-11-27T09:00:00Z"
## }
## }
## ```

Use actual provider data in production.

An earnings estimation endpoint must clearly distinguish hypothetical
earnings from allocated or guaranteed earnings.

## ---

## # 34. ORGANIZATION AND AGENCY API

## ```text
POST   /organizations
GET    /organizations
GET    /organizations/:id
PATCH  /organizations/:id

GET    /organizations/:id/members
POST   /organizations/:id/invitations
PATCH  /organizations/:id/members/:memberId
DELETE /organizations/:id/members/:memberId

POST   /invitations/:token/accept
POST   /invitations/:token/decline

GET    /organizations/:id/brands
POST   /organizations/:id/brands
PATCH  /organizations/:id/brands/:brandId

GET    /organizations/:id/dashboard
GET    /organizations/:id/analytics
GET    /organizations/:id/activity

GET    /agencies/:id/clients
POST   /agencies/:id/client-invitations
GET    /agencies/:id/reports
GET    /agencies/:id/analytics
## ```

Enforce tenant isolation on all endpoints.

## ---

## # 35. CAMPAIGN API

## ```text
GET    /campaigns
GET    /campaigns/:id
GET    /campaigns/by-slug/:slug
POST   /campaigns
PATCH  /campaigns/:id

DELETE /campaigns/:id

POST   /campaigns/:id/submit-for-review
POST   /campaigns/:id/publish
POST   /campaigns/:id/schedule
POST   /campaigns/:id/pause
POST   /campaigns/:id/resume
POST   /campaigns/:id/close-submissions
POST   /campaigns/:id/end
POST   /campaigns/:id/cancel
POST   /campaigns/:id/archive
POST   /campaigns/:id/duplicate

GET    /campaigns/:id/rules
GET    /campaigns/:id/rule-versions
GET    /campaigns/:id/assets
POST   /campaigns/:id/assets
DELETE /campaigns/:id/assets/:assetId

GET    /campaigns/:id/analytics
GET    /campaigns/:id/budget
GET    /campaigns/:id/budget-history
GET    /campaigns/:id/creators
GET    /campaigns/:id/activity
GET    /campaigns/:id/export

POST   /campaigns/:id/funding/quote
POST   /campaigns/:id/funding/order
POST   /campaigns/:id/topups/quote
POST   /campaigns/:id/topups/order

POST   /campaigns/:id/join
POST   /campaigns/:id/leave
GET    /campaigns/:id/membership
## ```

Delete operations are restricted to eligible drafts.

Funded campaign records must be preserved.

### Discovery query

## ```text
GET /campaigns?search=gaming
&platform=YOUTUBE
&rewardModel=CPM
&contentType=CLIPPING
&minBudgetMinor=500000
## &sort=newest
## &limit=24
## &cursor=...
## ```


Use validated query parameters, cursor pagination and stable sorting with
unique tie-breakers.

### Campaign creation request

## ```json
## {
"organizationId": "org_001",
"title": "Podcast Highlight Challenge",
"contentType": "CLIPPING",
"rewardModel": "CPM",
"currency": "INR",
"rewardBudgetMinor": "5000000",
"rewardRules": {
"ratePerThousandViewsMinor": "10000",
"maximumPerSubmissionMinor": "1000000",
"minimumEligibleViews": 1000,
"submissionWindowMinutes": 30,
"trackingPeriodDays": 30
## },
"platforms": ["YOUTUBE", "INSTAGRAM"],
"visibility": "PUBLIC"
## }
## ```

All financial amounts in this example are represented in paise.

The server validates and persists the draft without treating its proposed
budget as confirmed funding.

## ---

## # 36. APPLICATION AND SUBMISSION API

## ```text
POST   /campaigns/:id/applications
GET    /campaigns/:id/applications
GET    /applications/:id
POST   /applications/:id/accept
POST   /applications/:id/decline
POST   /applications/:id/withdraw

POST   /campaigns/:id/submissions
GET    /campaigns/:id/submissions
GET    /submissions
GET    /submissions/:id

POST   /submissions/:id/approve
POST   /submissions/:id/reject
POST   /submissions/:id/request-clarification
POST   /submissions/:id/withdraw
POST   /submissions/:id/report

GET    /submissions/:id/comments

POST   /submissions/:id/comments

GET    /submissions/:id/metrics
GET    /submissions/:id/reviews
GET    /submissions/:id/history
GET    /submissions/:id/earnings

POST   /submissions/:id/appeals
GET    /submissions/:id/appeals
## ```

### Submission request

## ```json
## {
"url": "https://www.youtube.com/shorts/EXAMPLE",
"socialAccountId": "social_001",
"acceptedRuleVersionId": "rules_003"
## }
## ```

The backend derives creator identity from authentication.

Do not accept an arbitrary creator ID as proof of ownership.

### Submission response

## ```json
## {
"success": true,
## "data": {
## "id": "submission_001",
"reviewStatus": "VERIFYING",
"verificationStatus": "PENDING",
"submittedAt": "2026-11-27T09:12:00Z"
## }
## }
## ```

Return HTTP 202 or 201 as appropriate to the documented asynchronous
behavior.

### Review request

## ```json
## {
"expectedVersion": 3,
"note": "Content satisfies the campaign requirements."
## }
## ```

### Rejection request

## ```json

## {
"expectedVersion": 3,
"reasonCode": "MISSING_REQUIRED_HASHTAG",
"reason": "The required campaign hashtag is missing."
## }
## ```

Use concurrency checks to prevent simultaneous conflicting reviews.

## ---

## # 37. PAYMENTS, WALLET AND SETTLEMENT API

## ```text
GET    /payments/:id
GET    /organizations/:id/payments
GET    /organizations/:id/transactions
GET    /organizations/:id/invoices
GET    /invoices/:id
GET    /invoices/:id/download

POST   /payments/:id/confirm
POST   /payments/:id/refund-requests

GET    /wallet
GET    /wallet/transactions
GET    /wallet/earnings
GET    /wallet/holds
GET    /wallet/summary

POST   /withdrawals/quote
POST   /withdrawals
GET    /withdrawals
GET    /withdrawals/:id
POST   /withdrawals/:id/cancel

GET    /campaigns/:id/settlement-rounds
GET    /settlement-rounds/:id
GET    /settlement-rounds/:id/summary

POST   /webhooks/razorpay/payments
POST   /webhooks/razorpay/payouts
## ```

Require idempotency keys for money-moving operations.

### Withdrawal request

## ```http
POST /api/v1/withdrawals
Idempotency-Key: withdrawal-unique-client-key
## ```

## ```json

## {
"amountMinor": "500000",
"currency": "INR",
"payoutAccountId": "payout_001",
"quoteId": "quote_001"
## }
## ```

The requested amount is ₹5,000.

### Withdrawal response

## ```json
## {
"success": true,
## "data": {
## "id": "withdrawal_001",
"status": "UNDER_REVIEW",
"requestedAmountMinor": "500000",
"availableBalanceAfterReservationMinor": "1500000",
"currency": "INR"
## }
## }
## ```

The transaction must reserve funds before returning a successful
reservation response.

## ---

## # 38. ADMINISTRATION API

## ```text
GET    /admin/dashboard
GET    /admin/users
GET    /admin/users/:id
POST   /admin/users/:id/suspend
POST   /admin/users/:id/reactivate

GET    /admin/campaigns
POST   /admin/campaigns/:id/approve
POST   /admin/campaigns/:id/reject
POST   /admin/campaigns/:id/suspend

GET    /admin/kyc
POST   /admin/kyc/:id/approve
POST   /admin/kyc/:id/reject

GET    /admin/fraud-cases
GET    /admin/fraud-cases/:id
POST   /admin/fraud-cases/:id/assign
POST   /admin/fraud-cases/:id/resolve

GET    /admin/payout-holds

POST   /admin/payout-holds/:id/release
POST   /admin/payout-holds/:id/resolve

GET    /admin/withdrawals
POST   /admin/withdrawals/:id/approve
POST   /admin/withdrawals/:id/reject
POST   /admin/withdrawals/:id/reconcile

GET    /admin/refunds
POST   /admin/refunds/:id/approve
POST   /admin/refunds/:id/reject

GET    /admin/ledger/accounts
GET    /admin/ledger/transactions
GET    /admin/ledger/transactions/:id

POST   /admin/ledger/adjustment-requests
POST   /admin/ledger/adjustment-requests/:id/approve

GET    /admin/reconciliation
POST   /admin/reconciliation/run

GET    /admin/revenue
GET    /admin/reports
GET    /admin/audit-logs

GET    /admin/webhooks
POST   /admin/webhooks/:id/reprocess

GET    /admin/jobs
GET    /admin/jobs/:id
POST   /admin/jobs/:id/retry

GET    /admin/settings
PATCH  /admin/settings
GET    /admin/feature-flags
PATCH  /admin/feature-flags/:id
## ```

Administrative actions must have recorded reasons and permission checks.

Require independent approval for configured high-risk financial
operations.

## ---

## # 39. API RELIABILITY AND IDEMPOTENCY

For sensitive mutation requests:

- Validate authentication.
- Validate request schema.
- Validate permissions.
- Check idempotency key.

- Check request fingerprint.
- Begin transaction.
- Lock necessary records.
- Validate current business state.
- Perform domain operation.
- Post financial records where applicable.
- Store audit and outbox events.
- Store idempotency result.
## 13. Commit.
- Return response.

Repeated requests with the same key and same payload must return the
previous result.

Reusing a key with a different payload must return a conflict.

Do not hold database transactions open while waiting for slow external
APIs.

Use a durable transactional outbox for external side effects.

Use idempotent consumer processing.

### Domain-specific error codes

## ```text
## AUTH_REQUIRED
## INVALID_CREDENTIALS
## PERMISSION_DENIED
## ACCOUNT_SUSPENDED
## ORGANIZATION_ACCESS_DENIED

## CAMPAIGN_NOT_ACTIVE
## CAMPAIGN_NOT_FUNDED
## CAMPAIGN_BUDGET_EXHAUSTED
## CAMPAIGN_VERSION_CONFLICT

## ALREADY_JOINED
## APPLICATION_REQUIRED
## CREATOR_NOT_ELIGIBLE

## UNSUPPORTED_PLATFORM
## INVALID_CONTENT_URL
## SOCIAL_ACCOUNT_NOT_CONNECTED
## SOCIAL_OWNERSHIP_MISMATCH
## SOCIAL_METRICS_UNAVAILABLE
## SUBMISSION_WINDOW_EXPIRED
## DUPLICATE_SUBMISSION
## INVALID_SUBMISSION_TRANSITION

## INSUFFICIENT_AVAILABLE_BALANCE
## KYC_REQUIRED
## PAYOUT_ACCOUNT_UNVERIFIED
## PAYOUT_ON_HOLD

## WITHDRAWAL_ALREADY_PROCESSED

## PAYMENT_AMOUNT_MISMATCH
## INVALID_WEBHOOK_SIGNATURE
## IDEMPOTENCY_CONFLICT
## PROVIDER_UNAVAILABLE
## ```

Translate errors into clear user-facing messages.

## ---

## # 40. BACKGROUND JOBS

Use BullMQ with Redis and separately managed workers.

## Queues:

## ```text
social-account-sync
submission-verification
content-metadata-sync
content-view-tracking
content-availability-check
fraud-assessment
campaign-scheduling
campaign-expiration
reward-calculation
settlement-round-close
reward-hold-release
pool-settlement
retainer-evaluation
withdrawal-processing
payment-reconciliation
payout-reconciliation
refund-processing
notification-delivery
email-delivery
invoice-generation
report-generation
outbox-dispatch
## ```

Each job must support:

- Unique business operation ID.
- Structured input validation.
- Retry policy.
- Exponential backoff with jitter.
- Execution timeout.
- Idempotent processing.
- Failure logging.
- Dead-letter handling.
## - Monitoring.

- Manual retry where authorized.
- Safe shutdown.

Never retry a financial operation blindly after an ambiguous external
provider result.

Use distributed coordination where necessary, but rely on database
constraints and transactional correctness for financial integrity.

Queue execution is not guaranteed to happen exactly once. Design every
job to tolerate duplicate delivery.

## ---

## # 41. NOTIFICATION SYSTEM

## Support:

- In-app notifications.
## - Email.
- Optional SMS for important security events.
- Future push notifications.

Notification types:

## - Welcome.
- Account verification.
- New campaign recommendation.
- Campaign application received.
- Application accepted.
- Application declined.
- Submission received.
- Submission approved.
- Submission rejected.
- Clarification requested.
- Reward accrued.
- Settlement completed.
- Earnings available.
- Fraud hold.
- Hold resolved.
- Withdrawal requested.
- Withdrawal completed.
- Withdrawal failed.
- Campaign budget low.
- Campaign ending.
- Campaign paused.
- Campaign completed.
- Security alert.
- Support ticket update.

## API:

## ```text
GET    /notifications

GET    /notifications/unread-count
POST   /notifications/:id/read
POST   /notifications/read-all
DELETE /notifications/:id
GET    /notification-preferences
PATCH  /notification-preferences
## ```

Deduplicate notifications.

Do not send private financial information to inappropriate channels.

Use real-time events or efficient polling to update unread counts.

The database remains the source of truth.

## ---

## # 42. ANALYTICS AND REPORTING

Define all analytics formulas explicitly.

### Brand metrics

## ```text
Approval rate =
approved submissions / reviewed submissions × 100

Reward utilization =
committed gross rewards / confirmed reward funding × 100

Effective CPM =
defined campaign cost / eligible verified views × 1000
## ```

Display whether effective CPM includes platform fees and processing
charges.

Use null or an unavailable state when a denominator is zero.

### Creator metrics

- Gross rewards.
- Net rewards.
- Available earnings.
- Payout history.
- Verified eligible views.
- Earnings per submission.
- Approval rate.
- Campaign participation.
- Platform-level performance.

### Admin business metrics


- Gross marketplace volume.
- Funded campaign amounts.
- Settled reward amounts.
- Brand fee revenue.
- Creator fee revenue.
- Refunded fees.
- Payment-processing expenses.
- Payout expenses.
- Outstanding creator obligations.
- Revenue by campaign.
- Revenue by brand.
- Revenue by model.
- Revenue by date.
- Contribution margin when expense data is available.
- Active brands.
- Active creators.
- Creator retention.
- Campaign completion rate.
- Fraud losses.
- Reconciliation discrepancies.

Do not confuse marketplace transaction volume with platform revenue or
company profit.

## ---

## # 43. ADMIN CONTROL PANEL

Build a comprehensive operational control center for LIMAT.

## ### Dashboard

## Show:

- Registered creators.
- Verified creators.
- Registered brands.
- Active campaigns.
- Campaign reward funding.
- Platform fee revenue.
- Pending creator obligations.
- Pending withdrawals.
- Fraud cases.
- Failed provider transactions.
- Reconciliation alerts.
- Background job failures.
- Integration health.

## ### Configuration

Allow authorized administrators to configure:

- Campaign minimum budgets.
- Withdrawal minimums.

- Brand commission.
- Creator commission.
- Agency commission.
- Fee waivers.
- Supported platforms.
- Reward models.
- Submission window defaults.
- Settlement schedules.
- Hold durations.
- Fraud thresholds.
- Campaign categories.
- Maintenance mode.
- Feature flags.

Version financial configurations.

Changes must apply prospectively unless an explicitly approved adjustment
is required.

Include a preview of the financial impact before publishing fee changes.

## ---

## # 44. ADDITIONAL MARKETPLACE FEATURES

Implement these after the core earning and payment system is reliable.

### Agency tools

- Multi-client workspaces.
- Client invitations.
- Agency verification.
- Configurable agency fee tiers.
- Cross-campaign analytics.
- Client-level reports.
- Agency directory.
- Team permissions.

### Creator growth

- Public creator profiles with privacy controls.
## - Portfolio.
- Campaign bookmarks.
- Personalized recommendations.
- Opt-in leaderboard.
- Verified achievements.
- Referral links.
- Creator education resources.
- Community integration.

Referral rewards must have defined eligibility, anti-abuse controls,
payout rules and budget backing.

### Brand growth


- Featured campaign placement.
- Verified brand programs.
- Campaign duplication.
- Campaign templates.
- Saved creator lists.
- Private creator invitations.
- Advanced reporting.
- Managed campaign services.
- Optional subscription tiers.

Feature-gate any service that requires pricing or operational decisions
before activation.

## ### Support

- Help center.
- Searchable FAQs.
- Ticket creation.
- Ticket status.
- Conversation history.
## - Attachments.
- Internal support notes.
- Complaint escalation.
- Dispute management.
- Copyright reporting.
- Administrative resolution history.

## ---

## # 45. SECURITY REQUIREMENTS

Use OWASP-aligned security practices.

Protect against:

- SQL injection.
- Cross-site scripting.
- Cross-site request forgery.
- Broken access control.
- Insecure direct object references.
- Mass assignment.
- Server-side request forgery.
- Open redirects.
- Credential stuffing.
- Brute-force authentication.
- OAuth callback attacks.
- Session fixation.
- Token theft.
- Webhook replay.
- Financial race conditions.
- Malicious file uploads.
- Tenant data leakage.
- Excessive API usage.


## Implement:

## - HTTPS.
- Strict request validation.
- Secure cookies.
## - Content Security Policy.
- CORS allowlists.
- Rate limits.
- Password hashing.
- Secret management.
- Encrypted OAuth credentials.
- Restricted database access.
- Least-privilege IAM.
- Restricted administrative permissions.
- Dependency security scanning.
- Structured security audit logs.

### File storage

Use private S3 buckets where appropriate.

Support controlled presigned uploads and downloads.

## Validate:

- File size.
- Allowed MIME type.
- Actual file signature.
- Filename safety.
- Malware scanning status.

Do not expose sensitive documents through permanent public URLs.

### Data protection

Collect only necessary personal data.

## Implement:

- Privacy settings.
- Data export.
- Account deletion requests.
- Retention schedules.
- Token revocation.
- Protected financial record retention.
- Redacted logs.

Never log:

## - Passwords.
- Access tokens.
- Refresh tokens.
- Full bank account details.

- Full identity document numbers.
- Payment credentials.
- Private provider secrets.

## ---

## # 46. INDIA-SPECIFIC REQUIREMENTS

Design for:

## - INR.
## - UPI.
- Indian bank transfers.
- Indian currency formatting.
- India-standard phone numbers.
- Asia/Kolkata display timezone.
- GST-compatible billing.
- Applicable TDS handling.
- PAN verification when required.
- Appropriate KYC.
- Indian advertising disclosures.
- Creator content rights.
- Applicable data protection requirements.

Use a configurable tax engine.

Do not hardcode GST or TDS assumptions without qualified professional
approval.

## Determine:

- Who supplies the creator service.
- Who invoices whom.
- Applicable marketplace tax obligations.
- Whether withholding is required.
- Fee tax treatment.
- Refund credit note requirements.
- Whether registration or reporting obligations apply.

Provide invoice-grade records.

Do not claim legal compliance merely because the software contains these
features.

Real-money launch requires approved business registration, banking,
provider onboarding and appropriate legal and accounting review.

## ---

## # 47. TESTING STRATEGY

## Use:

- Vitest or Jest.

## - Supertest.
## - Testcontainers.
## - Playwright.
- Property-based testing.
- Visual regression testing.
- k6 or another suitable load testing framework.

Use a real isolated PostgreSQL instance for transaction and concurrency
tests.

Do not test financial logic exclusively through mocks.

## Mandatory financial tests

| Test scenario | Expected result |
## |---|---|
| Same payment webhook arrives twice | Funding recorded once |
| Duplicate withdrawal request | One reservation |
| Same payout job executes twice | One payout instruction |
| Two withdrawals compete for insufficient funds | No overspending |
| Two submissions compete for final campaign funds | Valid deterministic
allocation |
| Campaign budget exhausted | No additional commitments |
| CPM cap reached | No reward above cap |
| View count decreases | Correction workflow, no duplicate payout |
| Settlement round executes twice | No duplicate earnings |
| Provider response times out | Reconcile before retrying |
| Payout definitively fails | Reserved funds safely released |
| Duplicate payment refund | One valid refund |
| Pool produces fractional paise | Deterministic exact distribution |
| Campaign fee changes mid-cycle | Existing rule version preserved |
| Brand payment is disputed | Risk workflow and financial reconciliation
## |
| Manual ledger adjustment | Authorized balanced compensating journal |

### Additional functional tests

- Signup and login.
- Email verification.
- Password recovery.
- Session revocation.
- Account suspension.
- Workspace switching.
- Tenant isolation.
- OAuth token expiration.
- Social ownership verification.
- Campaign creation.
- Draft recovery.
- Invalid campaign settings.
- Campaign scheduling.
- Campaign pause and resume.
- Public, private and application-only campaigns.
- Creator eligibility.
- Duplicate joining.

- Duplicate submission.
- Submission deadline boundaries.
- Invalid video ownership.
- Content deletion.
- Conflicting submission reviews.
- Notification deduplication.
- Refund eligibility.
- Fraud appeals.
- Mobile navigation.
- Keyboard accessibility.
- Error and empty states.
- Browser compatibility.

### Property-based financial tests

Generate randomized valid and invalid financial scenarios.

## Verify:

- Every posted journal balances.
- No allocation exceeds available budget.
- Caps are never exceeded.
- Retries do not duplicate financial effects.
- Increasing valid cumulative views does not reduce cumulative
entitlement before authorized corrections.
- Pool distributions conserve money.
- Withdrawal reservations cannot exceed available earnings.
- Financial totals reconcile after reversals.
- Fee calculations preserve approved rule versions.

Target very high coverage for the financial engine, reward engine and
authorization logic.

Coverage percentage alone is not evidence of correctness.

## ---

## # 48. END-TO-END ACCEPTANCE SCENARIO

Create a reproducible automated scenario covering the complete business
workflow.

### Test configuration

## ```text
Reward budget: ₹50,000
Brand fee: 10%
Creator fee: 5%
CPM: ₹100 per 1,000 eligible views
Per-video cap: ₹10,000
## ```

Use a simulated tax configuration explicitly designated for testing.


### End-to-end flow

- Create a brand account.
- Verify email.
- Create organization.
- Create CPM campaign.
- Generate pricing quote.
- Create sandbox payment order.
- Simulate valid signed provider confirmation.
- Verify payment and ledger.
- Publish campaign.
- Create creator account.
- Connect sandbox or test social account.
- Discover campaign.
- Join campaign.
- Submit valid content.
- Verify content ownership.
- Review and approve.
- Ingest an eligible metric snapshot of 125,000 views.
- Calculate capped gross reward of ₹10,000.
- Calculate creator fee of ₹500.
- Calculate creator earnings of ₹9,500 before additional deductions.
- Close settlement round.
- Apply configured hold.
- Release hold when eligible.
- Confirm available balance.
- Request ₹5,000 withdrawal.
- Approve withdrawal where required.
- Simulate verified successful payout.
- Confirm remaining available balance of ₹4,500.
- Confirm remaining campaign reward capacity of ₹40,000.
- Run full ledger reconciliation.
- Replay all relevant payment and payout events.
- Confirm balances and financial records remain unchanged.

The scenario passes only when frontend displays, API responses, database
records and financial ledger agree.

Repeat equivalent end-to-end scenarios for fixed post, retainer and pool
campaigns.

## ---

## # 49. PERFORMANCE AND SCALABILITY

Optimize for low-bandwidth and mobile users.

## Implement:

- Server-side rendering for public pages.
- Appropriate caching.
- Image optimization.
- Lazy-loaded media.
- Route-level code splitting.

- Cursor pagination.
- Efficient database queries.
- Batch social API requests.
- Background analytics processing.
- Redis caching of non-authoritative read data.
- CDN asset delivery.

Never use cached wallet or budget values as authority for financial
writes.

### Initial performance targets

- Mobile LCP at or below 2.5 seconds at the 75th percentile.
- INP at or below 200 milliseconds at the 75th percentile.
- CLS at or below 0.1.
- Internal standard API reads targeting p95 below 300 milliseconds under
a documented representative load.
- Predictable degradation during third-party outages.

Measure rather than invent performance results.

Provide a scalability plan for:

- 1,000 creators.
- 10,000 creators.
- 100,000 creators.
- 1,000,000 creators.

Estimate capacity based on actual active users, campaign counts,
submission volume and provider quota requirements.

Do not claim million-user readiness without load testing.

## ---

## # 50. OBSERVABILITY AND OPERATIONS

## Implement:

- Structured JSON logs.
- Request correlation IDs.
- Error reporting.
- API latency metrics.
- Database connection metrics.
- Queue depth metrics.
- Job failure monitoring.
- Payment event tracking.
- Provider rate limit monitoring.
- Reconciliation alerts.

Create operational endpoints:

## ```text
GET /health/live

GET /health/ready
## ```

Protect detailed internal health information.

Alert operations staff when:

- Payment confirmation remains unresolved.
- A payout is stuck.
- Financial reconciliation fails.
- Ledger invariant validation fails.
- Social API quotas are nearing exhaustion.
- OAuth synchronization fails repeatedly.
- Queue backlogs exceed limits.
- Database resources are constrained.

Document incident response and recovery procedures.

When a material financial inconsistency is detected, block affected
money-moving workflows until investigated.

## ---

## # 51. DEVELOPMENT ENVIRONMENTS

Support three isolated environments:

## - Development.
## - Staging.
## - Production.

Use distinct:

## - Databases.
- Redis instances.
- Provider credentials.
- S3 buckets.
- Encryption keys.
- OAuth applications where applicable.
- Webhook endpoints.

Never allow staging or development to accidentally send real payouts.

### Mock integration policy

Local development must support working deterministic sandbox adapters
for:

## - Payments.
## - Payouts.
- Social platform metrics.
## - Email.
- Identity verification.


Clearly identify simulated data and sandbox operations.

Do not silently fall back to mocked results when a production integration
fails.

Real production integrations must be explicitly enabled and validated.

Provide `.env.example` with documented variables but no real secrets.

## ---

## # 52. UI QUALITY ASSURANCE

After implementing each page:

- Compare it against the reference inventory.
- Check typography.
- Check spacing.
- Check layout.
- Check component dimensions.
- Check visual consistency.
- Check responsive behavior.
- Check accessibility.
- Test all navigation.
- Test all buttons.
- Test all inputs.
- Test API integrations.
- Test loading states.
- Test empty states.
- Test error states.

Use Playwright screenshots and visual regression tests.

Do not consider a screen complete merely because it renders successfully.

### Prohibited UI defects

- Broken links.
- Non-functional buttons.
- Placeholder text in released screens.
- Fake statistics.
- Overlapping elements.
- Horizontal mobile overflow.
- Inconsistent font sizes.
- Random padding.
- Excessive animations.
- Misleading progress bars.
- Financial totals that disagree between pages.
- Duplicate form submission.
- Destructive operations without confirmation.
- Unhandled provider errors.

## ---


## # 53. IMPLEMENTATION ROADMAP

## Phase 0 — Reference analysis and product planning

## Deliver:

- Reference inventory.
## - PRD.
- Design system.
## - Architecture.
- ER diagram.
- API contracts.
- Financial rules.
- Permission matrix.
- Security and test plans.

## Phase 1 — Application foundations

## Build:

## - Monorepo.
## - Database.
## - Authentication.
## - Authorization.
## - Organizations.
- Shared design system.
- Public website.
- Application shells.
- CI/CD foundations.

## Phase 2 — Core marketplace

## Build:

## - Discover.
- Campaign details.
- Campaign creation.
## - Joining.
## - Applications.
## - Bookmarks.
- Creator dashboard.
- Brand dashboard.

## Phase 3 — Content and social integrations

## Build:

- YouTube integration.
- Instagram integration where approved.
- Content submission.
- Ownership verification.
- Review tools.
- Metric snapshots.
- Background workers.


## Phase 4 — Rewards and financial accounting

## Build:

- CPM engine.
- Fixed-post engine.
- Retainer engine.
- Pool engine.
- Budget management.
- Double-entry ledger.
- Settlement rounds.
- Financial reconciliation.

## Phase 5 — Payments and withdrawals

## Build:

- Campaign funding.
- Sandbox checkout.
- Webhook verification.
- Creator wallet.
## - KYC.
- Payout integration.
## - Refunds.
- Receipts and invoices.

## Phase 6 — Risk and operations

## Build:

- Fraud detection.
## - Holds.
## - Disputes.
- Admin approval workflows.
- Revenue dashboard.
## - Monitoring.
- Audit logs.

## Phase 7 — Extended features

## Build:

## - Agencies.
- Multi-client reporting.
- Creator referrals.
## - Leaderboards.
- Premium placements.
- Support system.
- Advanced analytics.

## Phase 8 — Production hardening

## Complete:


- End-to-end testing.
- Financial property tests.
- Concurrency testing.
- Load testing.
- Accessibility testing.
- Security assessment.
- Backup and restore testing.
- Production provider validation.
- Compliance review.

Each phase must have documented acceptance criteria.

Do not proceed to production real-money operations merely because the
application compiles.

## ---

## # 54. FINAL DEVELOPMENT DELIVERABLES

## Provide:

- Complete source code.
- Working frontend application.
- Working backend API.
- PostgreSQL schema.
- Database migrations.
- Development seed data.
- Background workers.
- API documentation.
- OpenAPI specification.
- Architecture diagrams.
- ER diagrams.
- Reusable design system.
- Authentication system.
- Permissions system.
- Campaign marketplace.
- Campaign builder.
- Creator application.
- Brand application.
- Agency application.
- Admin control panel.
- Reward calculation engine.
- Financial ledger.
- Sandbox and approved payment integrations.
- Withdrawal engine.
- Fraud review engine.
## 26. Analytics.
## 27. Notifications.
- Test suites.
- Docker configuration.
- Deployment instructions.
- Backup and recovery procedures.
- Environment configuration documentation.

- External integration setup guide.
- Security and compliance checklist.
- Known limitations and unresolved dependency report.

Provide development test accounts for each applicable role.

Generate credentials through a safe development seed mechanism.

Do not include production default passwords.

## ---

## # 55. DEFINITION OF DONE

A feature is completed only if:

- Its UI is implemented.
- Its API is implemented.
- Its database persistence is implemented.
- Business logic is correct according to documented rules.
- Authorization is enforced.
- Input validation is implemented.
- Error handling is implemented.
- Loading states exist.
- Empty states exist.
- Audit logging exists where required.
- Relevant tests pass.
- The feature works across supported screen sizes.
- Documentation is updated.
- External dependencies are clearly identified.

A production payment feature additionally requires:

- Verified provider integration.
- Approved commercial use.
## - Reconciliation.
## - Idempotency.
- Appropriate transaction boundaries.
- Concurrent operation safety.
- Failure recovery.
## - Auditability.
- Approved financial and regulatory arrangements.

Never declare that the platform has zero bugs or is fully secure without
evidence.

Document what was actually tested, what passed, what failed and what
remains blocked.

## ---

## # 56. FINAL INSTRUCTIONS TO THE DEVELOPMENT AGENT

Do not take shortcuts.


Do not replace complex business logic with temporary hardcoded values.

Do not use localStorage as the financial database.

Do not implement an attractive frontend while leaving its backend
disconnected.

Do not fabricate API integrations.

Do not simulate production payment success.

Do not create dummy buttons.

Do not ignore error handling.

Do not leave core features as TODO comments.

Do not trust calculations submitted by clients.

Do not expose sensitive credentials.

Do not allow unverified payouts.

Do not silently modify financial records.

Do not silently remove features because they are difficult.

Do not create unnecessary architectural complexity.

If a feature requires unavailable external credentials, approval or
business decisions, implement its tested integration boundary, clearly
label its current state and keep production activation disabled.

If a requirement is ambiguous, propose a sensible default, record the
decision and identify any production approval needed.

If an existing codebase is supplied, inspect it before making changes.
Preserve working functionality and avoid destructive migrations.

Build CLIPX as an independent, original, commercially viable product that
achieves the functionality and professional experience of the reference
platform.

Prioritize in this order:

- Financial correctness.
## 2. Security.
- Reliable business logic.
- Complete functionality.
- User experience.
## 6. Performance.
## 7. Scalability.
## 8. Maintainability.


Begin by analyzing the supplied screen recording and technical document.

Produce the complete planning package first.

Then implement the application in the specified phases, maintaining the
feature completion matrix and verifying every implemented workflow.

The final result must be a fully functioning creator rewards marketplace
suitable for a controlled pilot launch, with a documented path to
production once all real-money, security and compliance gates are
satisfied.  Creator Rewards Platform: Full Design Specification
Prepared 27 November 2026 · Source: your screen recording of
contentrewards.com (marketing site, creator app, brand-app preview, brand
kit) · Built for: Next.js, Tailwind, a swappable color-token system
- Scope and honesty notes
- [Observed] = seen in your recording. [Inferred] = reconstructed from
what was shown. [Proposed] = our own design decision.
- Seen in the recording: homepage (brands), Creators page, Agencies page,
Pricing, Brand Kit, the whole logged-in creator app (dark): Home,
Discover, Submissions, Earnings, Analytics, Settings, Partners, account
menu. Also the brand app as shown in the homepage product preview
(campaign review screen and creators grid).
- Not seen: the campaign creation wizard, the creator-side campaign
detail page, the brand Finance, Payouts and Applications screens, the
checkout, mobile layouts and the admin panel. Those are [Proposed] below,
designed to match the system.
- Use this as a reference, not a copy. Their logo, name, copy,
photography and brand kit rules (which forbid recoloring their logo) are
theirs. We copy the structure and quality bar, and build our own
identity, copy and assets.
- Hex values marked "sampled" were measured from video frames and are
approximate; the orange values are from their public Brand Kit page.
- Overall look and feel
One-line summary: a clean, bright, premium marketing site with big
confident headlines and soft warm gradients, and a dark, dense,
dashboard-style app for creators.
- Two surfaces, two moods. Public site and brand preview are light (warm
off-white, orange accent). The logged-in creator app is dark (near-black
panels, orange accent), with a theme switch in the account menu.
- Single accent color. Orange is used for primary buttons, active states
and highlights; everything else is neutral (black, white, greys). Color
is otherwise reserved for meaning: green for positive and approved, red
for negative, and four distinct colors for the four payout models.
- Soft and rounded. Large radii on cards, pill-shaped buttons and inputs,
subtle borders instead of heavy shadows.
- Content is the decoration. Real campaign thumbnails, creator videos and
brand logos provide the color and energy, set against a calm neutral UI.
- Plain-English copy. Short headlines, short descriptions, no jargon.
- Design tokens (palette is swappable)
Every color in the product comes from a CSS variable, so changing the
palette means changing a few lines. Components never use raw hex values.
3.1 Reference palette
## Token

Light value
Dark value
## Note
## --brand
## #FF6207
## #FF6207
Primary accent (Brand Kit orange)
## --brand-2
## #F87F2F
## #F87F2F
Gradient partner
## --brand-ink
## #FFFFFF
## #FFFFFF
Text on brand buttons
## --bg
## #FEFDFB
## #151515
Page background (sampled)
## --bg-sunken
## #F8F7F5
## #070606
Behind cards, sidebars (sampled)
## --surface
## #FFFFFF
## #1B1A1C
Cards and panels (sampled)
## --surface-2
## #F4F4F3
## #181818
Nested cards, inputs (sampled)
## --border
## #E3E1E0
## #2B282A
## Hairlines (sampled)
## --text
## #252525
## #F5F4F2
Main text (charcoal from Brand Kit)
## --text-muted
## #6E6360
## #6C676D
Secondary text (sampled)
## --success
## #16A34A
## #22C55E
Approved, paid, positive deltas
## --danger
## #DC2626
## #EF4444
Rejected, clawed back, flagged
## --warning
## #F59E0B
## #FBBF24

Pending, review due, attention
Brand Kit also defines tints of each color at 70%, 50%, 30% and 10%
opacity over white. Generate these in code from --brand using color-mix.
3.2 Payout-model colors (consistent everywhere)
## Model
## Color
Used on
## CPM
Blue #2F5BEA
Cards, badges, charts
## Retainer
## Orange (brand)
Cards, badges
Per post
Green #22C55E
Cards, badges
## Pool
Purple #8B5CF6
Cards, badges, pool table
3.3 Starter CSS
## :root {
--brand: #FF6207; --brand-2: #F87F2F; --brand-ink: #fff;
--bg: #FEFDFB; --bg-sunken: #F8F7F5; --surface: #fff; --surface-2:
## #F4F4F3;
--border: #E3E1E0; --text: #252525; --text-muted: #6E6360;
--success: #16A34A; --danger: #DC2626; --warning: #F59E0B;
--brand-10: color-mix(in srgb, var(--brand) 10%, white);
--brand-30: color-mix(in srgb, var(--brand) 30%, white);
## --radius-sm: 10px; --radius-md: 16px; --radius-lg: 24px; --radius-pill:
## 999px;
--shadow-card: 0 1px 2px rgb(0 0 0 / .04), 0 8px 24px rgb(0 0 0 / .06);
## }
## [data-theme="dark"] {
--bg: #151515; --bg-sunken: #070606; --surface: #1B1A1C; --surface-2:
## #181818;
--border: #2B282A; --text: #F5F4F2; --text-muted: #6C676D;
--success: #22C55E; --danger: #EF4444; --warning: #FBBF24;
--shadow-card: none;
## }
3.4 Alternative palettes (change only the brand variables)
## Preset
## --brand
## --brand-2
## Feel
## A. Ember (reference)
## #FF6207
## #F87F2F
Energetic, creator-economy
B. Black and champagne gold
## #C9A24B
## #E6C878
Premium, editorial
C. Electric violet
## #6D4AFF

## #9B7BFF
Techy, modern
## D. Emerald
## #10B981
## #34D399
Money, growth, trust
## E. Crimson
## #E11D48
## #FB7185
Bold, entertainment
Rules when swapping: check text contrast on the brand button (use dark
ink on light brands like gold), keep green, red and amber for status, and
keep the four payout colors distinct from the new brand color.
## 4. Typography
- UI and headings [Observed]: a clean geometric/neo-grotesque sans
(Inter-style) in regular, medium, semibold and bold. Hero headlines are
very large, bold and tightly tracked, centered, usually 2 lines.
- Quote display [Observed]: testimonial quotes are set in a serif (warm,
editorial) at large size, in dark brown-charcoal, with the person's name
in sans below.
- Data and timers [Observed]: a monospaced face for video durations
("01:13s") and small technical labels.
- Suggested stack [Proposed]: Inter (or Geist) for UI, a serif such as
Newsreader or Fraunces for quotes, and a mono such as JetBrains Mono for
numbers and timers. All free via Google Fonts.
## Role
Size / weight
## Example
## Hero H1
56–72px / 700, tracking -0.03em
"The Marketplace for Virality"
## Section H2
## 36–48px / 700
"Get verified, grow faaaster."
Card title
## 18–20px / 600
Bento card names
## Body
16px / 400, muted
## Descriptions
UI label
## 13–14px / 500
Tabs, table headers
Big stat
## 32–40px / 600
"$0.00" lifetime earned
## Micro
11–12px / 500, muted
Meta text, badges
- Layout, spacing, shape, depth
- Grid: content max width about 1200px, centered; generous vertical
rhythm (80–120px between marketing sections); 8px spacing base.
- Radius: inputs and small chips 10px, cards 16–24px, the big CTA band
32px, buttons and nav pills fully rounded.

- Borders over shadows: 1px hairlines in app panels; very soft shadows
only on floating cards (dropdowns, campaign card previews, tilted cards
on the marketing site).
- Backgrounds on marketing: warm off-white page with large blurred
orange/peach/yellow gradient glows behind heroes and the CTA band; cards
sit on light grey tiles.
- Dark app: near-black page, slightly lighter panels, borders just
visible, muted grey for secondary text, orange only on actions.
- Component library
Navigation and shell
- Top nav (marketing): logo left; Discover, Solutions (dropdown),
Resources (dropdown); right side: orange pill "Book a Call" and a user
chip (name + avatar). Sticky, white, no border until scrolled.
- Announcement bar: thin full-width orange strip, "Are you a creator?
Click here to start earning", dismissible with an X.
- Solutions dropdown: floating card titled "By role" with three rows
(icon, title, subtitle): For Creators (get paid to post), For Brands (run
creator campaigns at scale), For Agencies (manage campaigns for clients).
- App sidebar (dark): logo + collapse button; groups labelled Discover,
My work, Account; active item has a filled lighter pill; a promo card at
the bottom ("Link your Discord", icons, "Connect Discord →").
- App top bar: page title left; info icon and user chip (name + avatar)
right, which opens the account menu.
- Account menu: Profile, Notifications, Partners, Switch to brand, Theme
(submenu), Language (submenu, shows current), Discord, Legal (submenu:
Privacy, Terms), Log out in red.
Buttons and inputs
- Primary: orange pill, white text, 40–44px tall. Secondary: light grey
pill (marketing) or outlined (app). Dark: black pill used for the main
CTA on light bands ("Launch a campaign"). Ghost: text only.
- Pill input with attached button: "What's your work email?" + orange
"Get started for free" inside one rounded container; same pattern for
"Paste your video" + "See your earnings".
- Toggle switch, underline tabs (marketing), segmented pills (app),
dropdown filter chips, search field with magnifier and keyboard hint.
## Cards
- Campaign card: 16:9 thumbnail, brand logo and name with verified tick,
age ("1w"), title, budget used/total ("$54/$1.7K"), creator count, rate
badge (green pill "$1/1K", or purple "$9K pool"), platform icons,
progress bar at the bottom, "Preview" on hover.
- Featured banner: wide rounded card with full-bleed artwork, brand chip,
big title, small meta line (category · rate · budget), white "View
campaign" pill; carousel dots top-right.
- Row header: big title graphic or text, "28 live campaigns, $90.1K
left", "See all", left/right arrows.
- Stat tile: icon in a rounded square, big number, label (Balance, Views,
## Campaigns, Submissions).
- Bento card: light-grey tile, title + one-line description, a small live
mini-UI illustration inside.
- Creator card: avatar (gradient ring), handle, join date, platform
icons, three numbers (Paid views, Spend incl. fees, Approved x/y).
- Submission review card: see section 9.
Feedback and overlays

- FAQ accordion: rounded rows, chevron, one open at a time, muted answer
text.
- Badges: verified tick (gold/orange), status pills (Approved green,
Pending amber, Rejected red, Deleted grey).
- Empty state: centered round icon in brand color, bold line ("No
approved clips yet"), muted help line.
- Chat/support launcher: round dark button fixed bottom-right.
- Video lightbox: dimmed + blurred page, centered title and duration,
close X.
- Toasts and confirm dialogs [Proposed]: same radius, brand primary
button.
- Marketing site: screen by screen
7.1 Home (for brands)
-  Announcement bar, then nav.
-  Hero: centered H1 "The Marketplace for Virality", one-line subhead,
large rounded video card (billboard-ad still, big play button, title
"Content Rewards: experiment #1", mono duration), below it the pill email
field with orange button. Warm yellow-to-peach gradient behind.
-  Brand wall: greyscale logos in a row (M&M's, Netflix, Coinbase,
DoorDash, eBay, Gymshark), slow marquee on mobile.
-  "The best by design" bento grid: Review (comment bubble, "Comment at
00:21"), Flexible (four fanned colored cards: blue CPM, orange Retainer,
green Per post, purple Pool, each with mini data), Bot detection (dark
popover checklist: Fraud score, Verified views, Demographics, Creator
trust with green/red/grey dots), Teams (role chips: Member, Admin,
## Moderator).
-  Three-step cards: Launch your campaign / Creators make the content /
We handle everything else, each with a mini-UI (budget fields; creator
photos; payout summary with Paid out, Pending, Clawed back, Net spend and
cost-per-action rows).
-  Verification section: four-layer diagram (Platform data, Independent
verification, Fraud analysis, Verified reporting) with platform
"Connected" chips and a "0 flagged for review" counter; four benefit
lines beneath.
-  Orbit/network visual: a large soft orange circle with a faint grid,
creator avatars and brand logos orbiting, chat bubbles ("Let's go!",
"Who's ready?"), an arc with a floating "$1.6k" tag, showing the
marketplace in motion.
-  Testimonial: huge serif quote on a glowing orange gradient, avatar +
name + title.
-  Product preview: the full brand dashboard in a browser-style frame
## (section 9).
-  CTA band: big orange-gradient rounded panel, headline "Run your next
campaign with the best tech", four small facts (200 agencies, 3M+
creators, 24/7 support, real-time analytics), black "Launch a campaign"
and soft "Book a call" buttons.
-  FAQ, final CTA, footer (socials, Creators, Agencies, Brand Kit,
Pricing, legal links, about line).
7.2 Creators page
- Hero "Get paid to clip videos and create content", tabs Discover / Post
/ Earn that swap the panel below: a carousel of campaign cards; a "paste
your video link and see estimated earnings" box with platform icons; an
earnings preview ticket ("Net payout $40.59").
- Brand wall ("Work with the biggest brands alongside 3M+ creators").

- Feature bento: Easy (withdraw card with orange Withdraw button),
Flexible (filter dropdown mock), Fast (orange check/100% ring), Limitless
(rising orange bars), Transparent (scrolling stat chips: eCPM, CPM,
107.2M views, $56,675 payouts).
- Campaign types list: each type (Clipping, Sound, Logo, UGC) with icon +
one sentence, with a stack of tilted campaign cards animating alongside
as each is highlighted.
- "See how creators are winning": video testimonial cards that open a
lightbox, then written testimonial cards with earnings in the subtitle,
and a "You can be the next one" card with two buttons.
- Stats band, FAQ, CTA.
7.3 Agencies page
- Huge centered headline with hand-drawn orange underline/squiggle
accents on key words.
- "Get verified, grow faaaster." with a three-point checklist (lower
fees, more deal flow, featured on Discover with 2M monthly visits) and a
row of verified agency logos each with a gold tick.
- Analytics preview, FAQ (cost, who approves, can I get unspent budget
back, more than one client), CTA.
## 7.4 Pricing
- "Pricing for clipping and UGC campaigns", toggle For Businesses / For
## Creators.
- "Get verified and save" comparison table: Standard vs a raised orange
Verified column (platform fee 10% vs 8%, minimum budget, subscription
none, processor fees at checkout).
- FAQ accordion.
## 7.5 Brand Kit
- Title, short line, black "Download everything (4.6 MB)" button.
- Logo section with light and dark tiles and SVG/PNG download links;
colour section with swatches (HEX/RGB copy buttons), gradient swatch with
CSS copy, and opacity shades; Do / Don't grid with green and red tick
headers.
- [Proposed for us]: same page for our own brand, useful for press and
agencies.
7.6 Articles/guides [Observed from sitemap]
- Clean reading layout: breadcrumb, title, date and read time, short
summary, TOC ("On this page"), "Read next" cards, and a call-to-action
card.
- Creator app (dark): screen by screen
Shell: left sidebar (Home, Campaigns, Discover; My work: Analytics,
Submissions, Drafts, Earnings; Account: Settings, Support), Discord promo
card, top bar with page title and account chip.
-  Home: "Lifetime earned $0.00" with a grey Withdraw button; row of
four stat tiles (Balance, Views, Campaigns, Submissions); Active
campaigns list, each row with thumbnail, source badge (Bounty, Reach),
title, rate badge (CPM or Pool), paid/pending/submissions counts or "700K
views to qualify", a Submit button and a three-dot menu.
-  Discover: large carousel of featured banners with dots; horizontal
rails by theme ("GTA 6 campaigns — 28 live campaigns, $90.1K left" with
See all and arrows); "All campaigns" grid of campaign cards (brand logo,
title, "$0/$1K", creator count, green rate pill, platform icons); and a
floating AI search bar at the bottom whose placeholder cycles through
prompts ("Show me gaming campaigns", "New campaigns on TikTok") with a
Tab key hint.

-  Campaigns: the creator's joined campaigns (same list rows as Home
with status filters) [Inferred].
-  Submissions: title "Your submissions"; tabs Clips / Retainer; sub-
tabs Approved, Pending, Rejected, Deleted with counts; sort "Newest
first"; empty state with orange icon and help line.
-  Drafts: campaigns the creator started applying to or began
submitting, resumable [Inferred].
-  Earnings: "Lifetime earned", time tiles (Today, This week, This
month, Balance), period filter ("All time"), and a vertical timeline:
Queued → Arriving → Received, each with a count and total ("Still
accumulating").
-  Analytics: platform filter icons (TikTok, Instagram, YouTube, X,
Facebook), date range ("Last 30 days"), four metric tiles (Views, Earned,
Submissions, Approved), big "0 Views" figure, metric tabs (Views, Likes,
Comments, Shares), mode tabs (Cumulative, Daily), area/line chart with
date axis.
-  Settings: tabs Profile / Accounts / Notifications. Profile: avatar
with edit badge and "Change photo", username, email (locked), bio
(0/300), language; right column: "Show me on public leaderboards" toggle
and Connect rows for Discord and Whop (orange Connect buttons).
-  Partners (referrals): "Get paid when the people you bring get paid",
two benefit lines (share of what each creator you bring earns for 12
months, never from their pay; share of what the platform makes on
campaigns a business you introduce funds), Apply button, "How it works"
1–2–3 steps, FAQ accordion.
-  Account menu: as in section 6, including Switch to brand to jump
into the brand workspace.
- Brand app (light): screen by screen
Observed through the homepage product preview (demo brand "Northwind
Granola"); items beyond the preview are [Proposed].
Shell [Observed]: left sidebar with a workspace switcher at top; groups
Overview (Home, Campaigns), Manage (Analytics, Payouts, Applications,
Creators), Brand (Finance, Settings); top bar with Share, help and user
chip.
-  Campaign page, tabbed [Observed]: Details, Submissions, Analytics,
## Finance, Creators.
-  Submissions review [Observed]: header filter "Review due" with search
and view toggles. Each submission is a wide card:
◦ left: vertical video player with timer and controls;
◦ middle: Stats/Audience toggle, metric chips (views, likes,
comments, shares), a smooth growth chart with date axis, audience country
and engagement rate, and the payout amount ("$50.93");
◦ right: Content check panel ("5 of 5 checks passed") with expandable
rows (On screen, Caption, Format) and a green line "We recommend
approving this";
◦ bottom: Approve recommended black button and a red reject icon
button;
◦ footer line: "Live bot detection · In the normal range"; a corner
badge shows time left to review ("2h left").
-  Creators [Observed]: All / Active / Banned tabs with counts, search,
platform filter icons, grid or list switch, Export button. Creator cards
show handle, joined date, platform icons, Paid views, Spend (incl. fees),
## Approved.

-  Home [Proposed]: spend vs budget, views, approvals due, top creators,
live bot flags.
-  Campaign wizard [Proposed]: 5 steps with a live right-hand preview:
Type → Brief and rules → Payout model and rate → Budget and platforms →
Review and fund. Payout model picker uses the four colored cards.
-  Payouts, Applications, Finance, Settings [Proposed]: same table and
card patterns; Finance shows balance, escrow held, fees, invoices and
top-up; Applications shows creator profile, stats and Accept/Decline.
- Motion and interaction [Observed unless marked]
- Cursor-aware hero video card with play button; opens inline or
lightbox.
- Tabs (Discover/Post/Earn) crossfade and slide the panel; the active tab
has an orange underline.
- Fanned card stack in the Flexible bento tile separates slightly on
hover.
- Orbit animation: avatars and logos drift along arcs; chat bubbles pop
in and out.
- Tilted campaign cards float and shift as the feature list advances.
- Mini illustrations animate: bars rise in "Limitless", ring fills to
100% in "Fast", stat chips scroll in "Transparent".
- Carousels: dots, arrows, snap scrolling, drag.
- Accordions: smooth height animation, chevron flips.
- AI search bar: placeholder typewriter/cycle, Tab to accept a suggestion
[Observed], results filter the Discover grid [Inferred].
- Menus: fade and scale from the trigger, 150–200ms; hover rows use a
subtle fill.
- Gradient glows: very slow drift, low contrast; respect reduced-motion.
- Responsive and accessibility [Proposed]
- Breakpoints 640, 1024, 1280. Sidebar collapses to icons, then to a
bottom tab bar on mobile (Home, Discover, Submit, Earnings, Me).
- Bento grids become single-column stacks; campaign rails become swipe
carousels; tables become cards.
- Minimum touch target 44px, visible focus rings in --brand, WCAG AA text
contrast in both themes, all icons labelled, animations off under
prefers-reduced-motion, keyboard support for tabs, accordions, menus and
the search bar.
- Build mapping for our stack
## Area
## Tooling
## Framework
Next.js App Router, TypeScript
## Styling
Tailwind with the CSS variables above mapped as theme colors
## Components
shadcn/ui (Button, Tabs, Accordion, Dropdown, Dialog, Switch, Tooltip)
restyled with our tokens
## Icons
Lucide plus platform logos as SVG
## Charts
Recharts or visx for area/line/bar charts
## Motion
Framer Motion (orbit, tabs, cards), CSS for micro-interactions
## Video
A lightweight player with timestamped comments for review

## Theming
next-themes with data-theme, default light on marketing, dark in creator
app
## Fonts
next/font with Inter, a serif, and a mono
Route map [Proposed]: /, /creators, /agencies, /pricing, /brand-kit,
## /articles/[slug], /login, /c/home, /c/discover, /c/campaigns,
## /c/submissions, /c/drafts, /c/earnings, /c/analytics, /c/settings,
## /c/partner, /b/home, /b/campaigns/[id] (tabs), /b/creators, /b/payouts,
## /b/applications, /b/finance, /b/settings.
UI build order:
-  Tokens, fonts, theme switch, shell components (nav, sidebar, top bar,
account menu).
-  Core components: buttons, inputs, tabs, cards, badges, accordion,
empty state.
-  Creator app: Discover, Submissions, Earnings, Home.
-  Brand app: campaigns list, submission review card, creators grid.
-  Marketing home and Creators page with animations.
-  Pricing, Agencies, Brand Kit, articles.
-  Polish: responsive, accessibility pass, motion tuning.
- Things to make our own
- Distinct logo, name and illustration style; do not reuse their stars
mark or orange-on-white combination exactly if we ship an orange palette.
Choose preset B, C or D if you want clear separation.
- Original headline copy and microcopy written for our market (include
Tamil and Hindi variants later).
- Our own photography and creator video testimonials; never reuse theirs.
- Local touches: INR amounts, UPI payout icons, Indian creator and brand
examples on the home page.
- Suggested next steps
-  Choose a palette preset (section 3.4) and a name and logo direction.
-  Build the token file and the shell (sidebar, nav) first, so every
page inherits the look.
-  Build Discover and the submission review card first; they carry most
of the product feel.
-  Ask me for any screen as code (for example, the Discover page or the
review card) and I will generate it in Next.js with Tailwind using these
tokens.