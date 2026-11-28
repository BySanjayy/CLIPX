import { z } from 'zod';
import {
  PLATFORMS,
  type CampaignStatus,
  type CampaignVisibility,
  type ContentType,
  type Platform,
  type RewardModel,
} from './campaigns';
import { adminReasonSchema } from './envelope';

/**
 * Phase 2 marketplace contracts: discovery cards, joining (MS §17), applications
 * (STATE_MACHINES §2), private campaign invitations, bookmarks, featured placements,
 * categories and the simulated platform connection stub (D-023).
 */

export const APPLICATION_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'DECLINED',
  'WITHDRAWN',
  'EXPIRED',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const MEMBERSHIP_STATUSES = ['ACTIVE', 'LEFT', 'REMOVED'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const JOINED_VIA = ['OPEN_JOIN', 'APPLICATION', 'INVITATION'] as const;
export type JoinedVia = (typeof JOINED_VIA)[number];

export const CAMPAIGN_INVITATION_TYPES = ['LINK', 'ASSIGNED'] as const;
export type CampaignInvitationType = (typeof CAMPAIGN_INVITATION_TYPES)[number];
export const CAMPAIGN_INVITATION_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'DECLINED',
  'REVOKED',
  'EXPIRED',
] as const;
export type CampaignInvitationStatus = (typeof CAMPAIGN_INVITATION_STATUSES)[number];

/** Statistics that need Phase 3 tracking data are returned as null with this status (MS §10.3). */
export const PHASE3_AVAILABILITY = 'available_with_tracking_phase_3' as const;

/** Label every simulated platform connection carries (D-023). */
export const SIMULATED_CONNECTION_LABEL = 'Simulated connection - test only, no account data';

/** Invitation defaults (BR-306 decision, chosen): 7-day default lifetime, 30 days maximum. */
export const CAMPAIGN_INVITATION_DEFAULT_DAYS = 7;
export const CAMPAIGN_INVITATION_MAX_DAYS = 30;

/**
 * The viewer's primary action on a campaign (MS §10.4 "primary action changes with eligibility,
 * membership and status"), derived only from backend data.
 */
export const JOIN_STATUSES = [
  'joined',
  'application_pending',
  'eligible_to_join',
  'application_required',
  'invited',
  'not_eligible',
  'not_accepting',
  'sign_in_required',
] as const;
export type JoinStatus = (typeof JOIN_STATUSES)[number];

export interface JoinBlockerDto {
  /** The error code the join/apply request would fail with. */
  code: string;
  /** Machine-readable reason, e.g. geography, capacity, account_data_unavailable. */
  reason: string;
  message: string;
}

// ───────────── Requests ─────────────

const uuid = z.uuid();
const isoDate = z.iso.datetime({ offset: true });
const limit = z.coerce.number().int().min(1).max(100).default(20);
const cursor = z.string().max(300).optional();

export const joinCampaignSchema = z.strictObject({});

export const leaveCampaignSchema = z.strictObject({
  reason: z.string().trim().max(500).optional(),
});

/** MS §17 application: message, portfolio, relevant account, experience, campaign questions. */
export const createApplicationSchema = z.strictObject({
  message: z.string().trim().min(10).max(2000),
  portfolioUrls: z
    .array(z.url({ protocol: /^https?$/, error: 'Use an http or https link' }).max(500))
    .max(10)
    .default([]),
  relevantPlatform: z.enum(PLATFORMS).optional(),
  experience: z.string().trim().max(1000).optional(),
  /** One answer per campaign application question, in order. */
  answers: z.array(z.string().trim().min(1).max(2000)).max(10).default([]),
});
export type CreateApplicationRequest = z.infer<typeof createApplicationSchema>;

export const applicationDecisionSchema = z.strictObject({
  expectedVersion: z.number().int().min(1).max(2_147_483_647),
  reason: z.string().trim().max(500).optional(),
});

export const withdrawApplicationSchema = z.strictObject({
  expectedVersion: z.number().int().min(1).max(2_147_483_647).optional(),
});

export const applicationListQuerySchema = z.strictObject({
  status: z.enum(APPLICATION_STATUSES).optional(),
  limit,
  cursor,
});

export const membershipListQuerySchema = z.strictObject({
  status: z.enum(MEMBERSHIP_STATUSES).optional(),
  limit,
  cursor,
});

export const simpleListQuerySchema = z.strictObject({ limit, cursor });

export const invitationListQuerySchema = z.strictObject({
  status: z.enum(CAMPAIGN_INVITATION_STATUSES).optional(),
  limit,
  cursor,
});

const expiresInDays = z
  .number()
  .int()
  .min(1)
  .max(CAMPAIGN_INVITATION_MAX_DAYS)
  .default(CAMPAIGN_INVITATION_DEFAULT_DAYS);

export const createCampaignInvitationSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('LINK'),
    /** Omitted = unlimited uses until expiry. */
    maxUses: z.number().int().min(1).max(10_000).optional(),
    expiresInDays,
  }),
  z.strictObject({
    type: z.literal('ASSIGNED'),
    creatorHandle: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_]{3,40}$/, 'Enter a valid creator username'),
    expiresInDays,
  }),
]);
export type CreateCampaignInvitationRequest = z.infer<typeof createCampaignInvitationSchema>;

export const featuredPlacementCreateSchema = z.strictObject({
  campaignId: uuid,
  sortOrder: z.number().int().min(0).max(10_000).default(0),
  startsAt: isoDate.optional(),
  endsAt: isoDate.nullable().optional(),
  /** Paid placements are FEATURE_GATED (`placements.paid`, D-003); only `false` is accepted. */
  isPaid: z.boolean().optional(),
  /** MS §38: recorded in the audit log. */
  reason: adminReasonSchema,
});

/** DELETE /admin/featured-placements/:id body (MS §38 reason). */
export const featuredPlacementRemoveSchema = z.strictObject({ reason: adminReasonSchema });

export const featuredPlacementListQuerySchema = z.strictObject({
  include: z.enum(['live', 'all']).default('live'),
});

const categorySlug = z
  .string()
  .trim()
  .toLowerCase()
  .max(60)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and hyphens');

export const categoryCreateSchema = z.strictObject({
  slug: categorySlug,
  name: z.string().trim().min(2).max(80),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
  isActive: z.boolean().default(true),
  /** MS §38: recorded in the audit log, not stored on the category. */
  reason: adminReasonSchema,
});

/** Slugs are immutable (they appear in discovery URLs); name, order and activity can change. */
export const categoryUpdateSchema = z
  .strictObject({
    name: z.string().trim().min(2).max(80).optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
    isActive: z.boolean().optional(),
    /** MS §38: recorded in the audit log, not stored on the category. */
    reason: adminReasonSchema,
  })
  .refine(
    (v) => v.name !== undefined || v.sortOrder !== undefined || v.isActive !== undefined,
    'Provide at least one field to change',
  );

export const sandboxConnectionCreateSchema = z.strictObject({
  platform: z.enum(PLATFORMS),
});

// ───────────── Responses ─────────────

export interface CampaignCardDto {
  id: string;
  slug: string;
  title: string;
  shortDescription: string | null;
  thumbnailFileId: string | null;
  brand: { id: string | null; name: string; logoUrl: string | null; verified: boolean };
  category: { slug: string; name: string } | null;
  contentType: ContentType | null;
  rewardModel: RewardModel | null;
  /** Rate fields copied from the campaign's reward rules (paise strings); null when not set. */
  rewardRate: {
    ratePerThousandViewsMinor: string | null;
    amountPerPostMinor: string | null;
    cycleAmountMinor: string | null;
    maximumPerSubmissionMinor: string | null;
    minimumEligibleViews: number | null;
  };
  platforms: Platform[];
  currency: string;
  /** Requested reward budget in paise. Never confirmed funding (MS §35). */
  requestedBudgetMinor: string | null;
  funding:
    | { status: 'not_funded'; simulated: false }
    | { status: 'simulated_funded'; simulated: true; label: string; simulatedAmountMinor: string };
  visibility: CampaignVisibility;
  status: CampaignStatus;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  /** Real count of ACTIVE memberships. */
  memberCount: number;
  maxCreators: number | null;
  featured: boolean;
  saved: boolean;
  joinStatus: JoinStatus;
  joinBlocker: JoinBlockerDto | null;
  /** Phase 3 tracking data: never invented (MS §10.3). */
  stats: {
    rewardedMinor: null;
    remainingBudgetMinor: null;
    views: null;
    availability: typeof PHASE3_AVAILABILITY;
  };
}

export interface DiscoveryResultDto {
  items: CampaignCardDto[];
  /** Number of campaigns matching the filters (all pages). */
  total: number;
}

export interface MembershipDto {
  id: string;
  campaignId: string;
  status: MembershipStatus;
  joinedVia: JoinedVia;
  acceptedRuleVersionId: string | null;
  joinedAt: string;
  leftAt: string | null;
  /** Where the platform connection used at join time came from (D-023). */
  platformConnection: { source: string; simulated: boolean } | null;
  version: number;
}

export interface CampaignSummaryDto {
  id: string;
  slug: string;
  title: string;
  status: CampaignStatus;
  visibility: CampaignVisibility;
  brandName: string;
}

export interface ApplicationDto {
  id: string;
  campaignId: string;
  campaign: CampaignSummaryDto;
  creator: { id: string; handle: string | null; displayName: string | null };
  message: string;
  portfolioUrls: string[];
  relevantPlatform: Platform | null;
  experience: string | null;
  answers: { question: string; answer: string }[];
  status: ApplicationStatus;
  declineReason: string | null;
  decidedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface CampaignInvitationDto {
  id: string;
  campaignId: string;
  type: CampaignInvitationType;
  status: CampaignInvitationStatus;
  creator: { id: string; handle: string | null } | null;
  maxUses: number | null;
  useCount: number;
  expiresAt: string;
  createdAt: string;
  /** Raw LINK token: returned once, at creation only. Never stored (only its SHA-256). */
  token?: string;
}

/**
 * GET /creators/me/invitations item (R-1): one of the caller's own ASSIGNED invitations that is
 * still PENDING and unexpired, with the discovery card of its (private, joinable) campaign. The
 * creator accepts by joining (POST /campaigns/:id/join) or declines with
 * POST /campaign-invitations/:id/decline.
 */
export interface CreatorInvitationDto {
  id: string;
  type: 'ASSIGNED';
  status: 'PENDING';
  expiresAt: string;
  createdAt: string;
  campaign: CampaignCardDto;
}

export interface CategoryDto {
  id: string;
  slug: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}

export interface FeaturedPlacementDto {
  id: string;
  campaign: CampaignSummaryDto;
  sortOrder: number;
  startsAt: string;
  endsAt: string | null;
  isPaid: false;
  live: boolean;
  createdAt: string;
  removedAt: string | null;
}

export interface SandboxConnectionDto {
  platform: Platform;
  status: 'simulated_connected';
  simulated: true;
  label: string;
  createdAt: string;
}
