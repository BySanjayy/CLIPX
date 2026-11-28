import { z } from 'zod';
import { adminReasonSchema, moneyStringSchema } from './envelope';

/** MS §18 platforms; only these are enabled for the India launch (TikTok/Facebook/X disabled, REQ-18.04). */
export const PLATFORMS = ['YOUTUBE', 'INSTAGRAM', 'TIKTOK', 'FACEBOOK', 'X'] as const;
export const ENABLED_PLATFORMS = ['YOUTUBE', 'INSTAGRAM'] as const;
export type Platform = (typeof PLATFORMS)[number];

export const CONTENT_TYPES = [
  'CLIPPING',
  'UGC',
  'LOGO_PLACEMENT',
  'SOUND_PROMOTION',
  'SLIDESHOW',
  'SPONSORED_ORIGINAL',
  'CUSTOM',
] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];

export const REWARD_MODELS = ['CPM', 'FIXED_PER_POST', 'RETAINER', 'REWARD_POOL'] as const;
export type RewardModel = (typeof REWARD_MODELS)[number];

export const VISIBILITIES = ['PUBLIC', 'APPLICATION_ONLY', 'PRIVATE'] as const;
export type CampaignVisibility = (typeof VISIBILITIES)[number];

/** MS §16 states (STATE_MACHINES §1). */
export const CAMPAIGN_STATUSES = [
  'DRAFT',
  'PENDING_REVIEW',
  'APPROVED',
  'FUNDING_REQUIRED',
  'SCHEDULED',
  'ACTIVE',
  'PAUSED',
  'SUBMISSIONS_CLOSED',
  'SETTLING',
  'COMPLETED',
  'ARCHIVED',
  'REJECTED',
  'CANCELLED',
  'SUSPENDED',
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

/**
 * Allowed transitions (STATE_MACHINES §1, ids C1..C22). Anything not listed is rejected
 * with 409. SUSPENDED → previous state (C18) is handled by the reinstate action.
 * SETTLING/COMPLETED transitions (C12, C13) need Phase 3 obligations and are not reachable yet.
 */
export const CAMPAIGN_TRANSITIONS: Record<CampaignStatus, readonly CampaignStatus[]> = {
  DRAFT: ['PENDING_REVIEW', 'CANCELLED'],
  // C4 enters FUNDING_REQUIRED from APPROVED only (approval then the automatic funding step).
  PENDING_REVIEW: ['APPROVED', 'REJECTED', 'CANCELLED', 'SUSPENDED'],
  // PENDING_REVIEW from APPROVED / FUNDING_REQUIRED / SCHEDULED: C22, a material asset change
  // after approval invalidates the approval (F5); it is a side effect, not a brand action.
  APPROVED: ['FUNDING_REQUIRED', 'SCHEDULED', 'CANCELLED', 'SUSPENDED', 'PENDING_REVIEW'],
  FUNDING_REQUIRED: ['SCHEDULED', 'CANCELLED', 'SUSPENDED', 'PENDING_REVIEW'],
  SCHEDULED: ['ACTIVE', 'CANCELLED', 'SUSPENDED', 'PENDING_REVIEW'],
  ACTIVE: ['PAUSED', 'SUBMISSIONS_CLOSED', 'CANCELLED', 'SUSPENDED'],
  PAUSED: ['ACTIVE', 'SUBMISSIONS_CLOSED', 'CANCELLED', 'SUSPENDED'],
  SUBMISSIONS_CLOSED: ['SETTLING', 'CANCELLED', 'SUSPENDED'],
  SETTLING: ['COMPLETED', 'SUSPENDED'],
  COMPLETED: ['ARCHIVED'],
  ARCHIVED: [],
  REJECTED: ['DRAFT', 'ARCHIVED'],
  CANCELLED: ['ARCHIVED'],
  SUSPENDED: ['CANCELLED'],
};

export function canTransition(from: CampaignStatus, to: CampaignStatus): boolean {
  return CAMPAIGN_TRANSITIONS[from].includes(to);
}

/** Editable by the brand (builder autosave). REJECTED edits move the campaign back to DRAFT (C20). */
export const EDITABLE_STATUSES: readonly CampaignStatus[] = ['DRAFT', 'REJECTED'];

/**
 * D-031 (chosen): which states are visible outside the owning organization.
 * Listed in public discovery: ACTIVE only. Resolvable by id/slug: ACTIVE, PAUSED,
 * SUBMISSIONS_CLOSED. PRIVATE campaigns are never public (MS §17).
 */
export const PUBLIC_LISTED_STATUSES: readonly CampaignStatus[] = ['ACTIVE'];
export const PUBLIC_RESOLVABLE_STATUSES: readonly CampaignStatus[] = [
  'ACTIVE',
  'PAUSED',
  'SUBMISSIONS_CLOSED',
];
/** States in which creators can join or apply (MS §17 "campaign availability"). */
export const JOINABLE_STATUSES: readonly CampaignStatus[] = ['ACTIVE'];
/** States a platform administrator or risk reviewer may suspend from (C17). */
export const SUSPENDABLE_STATUSES: readonly CampaignStatus[] = [
  'PENDING_REVIEW',
  'APPROVED',
  'FUNDING_REQUIRED',
  'SCHEDULED',
  'ACTIVE',
  'PAUSED',
  'SUBMISSIONS_CLOSED',
  'SETTLING',
];
/**
 * D-035: a holder of admin:campaigns:suspend without admin:campaigns:review (risk reviewer)
 * may see only campaigns it can suspend, plus suspended ones (to confirm the outcome).
 */
export const SUSPENSION_VISIBLE_STATUSES: readonly CampaignStatus[] = [
  ...SUSPENDABLE_STATUSES,
  'SUSPENDED',
];

// ───────────── Reward rules per model (MS §15 step 3/5; BR-202 exclusivity) ─────────────
// Strict objects: a field belonging to another model is rejected, never silently kept.
// R-9: refines run even when the format check failed, so never call BigInt on unchecked input
// (BigInt('1.5') throws, which surfaced as a 500). A malformed value already has its issue.
const positiveMoney = moneyStringSchema.refine(
  (v) => !/^-?\d+$/.test(v) || BigInt(v) > 0n,
  'Must be greater than 0',
);

export const cpmRulesSchema = z.strictObject({
  ratePerThousandViewsMinor: positiveMoney,
  maximumPerSubmissionMinor: positiveMoney.optional(),
  perCreatorCapMinor: positiveMoney.optional(),
  minimumEligibleViews: z.number().int().min(0).max(100_000_000).optional(),
});
export const fixedPerPostRulesSchema = z.strictObject({
  amountPerPostMinor: positiveMoney,
  maxPaidPostsPerCreator: z.number().int().min(1).max(10_000).optional(),
});
export const retainerRulesSchema = z.strictObject({
  cycleAmountMinor: positiveMoney,
  deliverablesPerCycle: z.number().int().min(1).max(1000),
  cycleLengthDays: z.number().int().min(1).max(365),
});
export const rewardPoolRulesSchema = z.strictObject({
  winnerCount: z.number().int().min(1).max(10_000),
  rankingBasis: z.string().trim().min(3).max(300),
});

export const REWARD_RULE_SCHEMAS = {
  CPM: cpmRulesSchema,
  FIXED_PER_POST: fixedPerPostRulesSchema,
  RETAINER: retainerRulesSchema,
  REWARD_POOL: rewardPoolRulesSchema,
} as const;

// ───────────── Builder (MS §15, 8 logical steps; D-027) ─────────────
const uuid = z.uuid();
const isoDate = z.iso.datetime({ offset: true });

/** PATCH body for autosave: every field optional; validated per field, completeness checked at submit. */
export const campaignDraftPatchSchema = z
  .strictObject({
    // Step 1: basic information
    title: z.string().trim().min(3).max(120),
    brandId: uuid.nullable(),
    categoryId: uuid.nullable(),
    shortDescription: z.string().trim().max(280).nullable(),
    description: z.string().trim().max(20_000).nullable(),
    objective: z.string().trim().max(500).nullable(),
    thumbnailFileId: uuid.nullable(),
    coverFileId: uuid.nullable(),
    // Step 2: content type
    contentType: z.enum(CONTENT_TYPES).nullable(),
    customFormatNote: z.string().trim().max(300).nullable(),
    // Step 3: reward model (rules validated against the model)
    rewardModel: z.enum(REWARD_MODELS).nullable(),
    rewardRules: z.record(z.string(), z.unknown()),
    // Step 4: requirements
    platforms: z.array(z.enum(PLATFORMS)).max(PLATFORMS.length),
    requirements: z.strictObject({
      minDurationSeconds: z.number().int().min(1).max(36_000).nullable().optional(),
      maxDurationSeconds: z.number().int().min(1).max(36_000).nullable().optional(),
      contentFormat: z.string().trim().max(200).nullable().optional(),
      requiredHashtags: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
      requiredMentions: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
      disclosureRequirements: z.string().trim().max(1000).nullable().optional(),
      languages: z.array(z.string().trim().min(2).max(40)).max(20).optional(),
      targetAudience: z.string().trim().max(500).nullable().optional(),
      geoCountries: z
        .array(z.string().regex(/^[A-Z]{2}$/))
        .max(250)
        .optional(),
      accountEligibility: z.string().trim().max(500).nullable().optional(),
      minFollowers: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
      submissionFrequency: z.string().trim().max(200).nullable().optional(),
      maxSubmissionsPerCreator: z.number().int().min(1).max(10_000).nullable().optional(),
      contentRights: z.string().trim().max(1000).nullable().optional(),
      prohibitedContent: z.string().trim().max(1000).nullable().optional(),
      sourceMaterialNote: z.string().trim().max(1000).nullable().optional(),
      exampleVideoUrls: z
        .array(z.url({ protocol: /^https?$/ }).max(500))
        .max(10)
        .optional(),
    }),
    // Step 5: budget (requested only; never confirmed funding, MS §35)
    requestedRewardBudgetMinor: positiveMoney.nullable(),
    // Step 6: scheduling
    startsAt: isoDate.nullable(),
    endsAt: isoDate.nullable(),
    submissionDeadlineAt: isoDate.nullable(),
    reviewDeadlineAt: isoDate.nullable(),
    trackingPeriodDays: z.number().int().min(1).max(365).nullable(),
    settlementIntervalDays: z.number().int().min(1).max(90).nullable(),
    holdDurationDays: z.number().int().min(0).max(180).nullable(),
    // Step 7: visibility
    visibility: z.enum(VISIBILITIES),
    applicationQuestions: z.array(z.string().trim().min(3).max(300)).max(10),
    maxCreators: z.number().int().min(1).max(1_000_000).nullable(),
  })
  .partial();
export type CampaignDraftPatch = z.infer<typeof campaignDraftPatchSchema>;

export const createCampaignSchema = z.strictObject({
  organizationId: uuid,
  title: z.string().trim().min(3).max(120),
});

/** Step 8 (MS §15): acceptances required to submit for review. */
export const submitForReviewSchema = z.strictObject({
  expectedVersion: z.number().int().min(1).max(2_147_483_647),
  acceptContentRights: z.literal(true, { error: 'Confirm the content rights to continue' }),
  acceptCampaignPolicy: z.literal(true, { error: 'Accept the campaign policy to continue' }),
  acceptCommercialTerms: z.literal(true, { error: 'Accept the commercial terms to continue' }),
});

export const transitionSchema = z.strictObject({
  expectedVersion: z.number().int().min(1).max(2_147_483_647),
  reason: z.string().trim().max(1000).optional(),
});

/**
 * Admin campaign decisions (approve, reject, suspend, reinstate): a reason is required for
 * every one of them (MS §38, D-035). Brand-side transitions keep transitionSchema.
 */
export const adminDecisionSchema = z.strictObject({
  expectedVersion: z.number().int().min(1).max(2_147_483_647),
  reason: adminReasonSchema,
});

export const BUILDER_STEPS = [
  'basics',
  'content_type',
  'reward_model',
  'requirements',
  'budget',
  'schedule',
  'visibility',
  'review',
] as const;
export type BuilderStep = (typeof BUILDER_STEPS)[number];

/** Discovery query (MS §35). Unknown parameters are rejected (400). */
export const DISCOVERY_SORTS = [
  'recommended',
  'featured',
  'newest',
  'highest_budget',
  'highest_rate',
  'ending_soon',
  'most_rewarded',
  'most_creators',
] as const;
export const discoveryQuerySchema = z.strictObject({
  search: z.string().trim().max(100).optional(),
  category: z.string().trim().max(60).optional(),
  platform: z.enum(PLATFORMS).optional(),
  rewardModel: z.enum(REWARD_MODELS).optional(),
  contentType: z.enum(CONTENT_TYPES).optional(),
  minBudgetMinor: moneyStringSchema.optional(),
  maxBudgetMinor: moneyStringSchema.optional(),
  joinable: z.enum(['true', 'false']).optional(),
  featured: z.enum(['true', 'false']).optional(),
  saved: z.enum(['true', 'false']).optional(),
  sort: z.enum(DISCOVERY_SORTS).default('newest'),
  limit: z.coerce.number().int().min(1).max(48).default(24),
  cursor: z.string().max(300).optional(),
});

/** Label every simulated amount carries (D-022). */
export const SIMULATED_FUNDING_LABEL = 'Simulated — test only, no money moved';
