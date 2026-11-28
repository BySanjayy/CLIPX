import {
  PUBLIC_RESOLVABLE_STATUSES,
  SIMULATED_FUNDING_LABEL,
  type CampaignStatus,
  type OrgPermission,
} from '@clipx/contracts';
import type {
  CampaignGetPayload,
  CampaignRuleVersionModel,
  PrismaClient,
  SandboxFundingRecordModel,
  Tx,
} from '@clipx/database';
import type { FundingStatus } from '@clipx/integrations';
import type { StepStatus } from './builder';

/** Everything the detail DTO and the builder need, in one query. */
export const CAMPAIGN_INCLUDE = {
  requirements: true,
  platforms: { select: { platform: true }, orderBy: { platform: 'asc' } },
  brand: { select: { id: true, name: true, slug: true, logoUrl: true, verifiedAt: true } },
  category: { select: { id: true, slug: true, name: true } },
  activeRuleVersion: { select: { id: true, versionNumber: true, createdAt: true } },
} as const;

export type CampaignAggregate = CampaignGetPayload<{ include: typeof CAMPAIGN_INCLUDE }>;

type Db = Tx | PrismaClient;

export async function loadAggregate(db: Db, id: string): Promise<CampaignAggregate> {
  return db.campaign.findUniqueOrThrow({ where: { id }, include: CAMPAIGN_INCLUDE });
}

/**
 * Values that need Phase 3 tracking data (views, committed/rewarded/remaining budget) are
 * null with this availability status, never invented zeros (REQ-10.03, MS §10.3).
 */
export const PHASE3_AVAILABILITY = 'available_with_tracking_phase_3' as const;

/**
 * PERMISSIONS_MATRIX §4.1 row "campaign_analytics:read / campaign_budget:read" (D-035): budget
 * and funding figures belong to owners, admins, analysts and delegated agency owners/managers,
 * i.e. holders of analytics:read. Other organization roles (moderator, member) see them only
 * while the campaign is publicly visible, where any guest already sees the same figures.
 */
export const BUDGET_READ_PERMISSION: OrgPermission = 'analytics:read';

export function budgetVisibleTo(
  permissions: ReadonlySet<OrgPermission> | undefined,
  c: { status: string; visibility: string },
): boolean {
  if (permissions?.has(BUDGET_READ_PERMISSION)) return true;
  return (
    c.visibility !== 'PRIVATE' && PUBLIC_RESOLVABLE_STATUSES.includes(c.status as CampaignStatus)
  );
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const money = (v: bigint | null | undefined) => (v == null ? null : v.toString());

export type FundingDto =
  | { status: 'not_funded'; simulated: false }
  | {
      status: 'simulated_funded';
      simulated: true;
      simulatedAmountMinor: string;
      currency: 'INR';
      recordedAt: string;
      label: typeof SIMULATED_FUNDING_LABEL;
    };

/** D-022: simulated funding always carries `simulated: true` and the label. */
export function toFundingDto(f: FundingStatus): FundingDto {
  if (f.status === 'not_funded') return { status: 'not_funded', simulated: false };
  return {
    status: 'simulated_funded',
    simulated: true,
    simulatedAmountMinor: f.simulatedAmountMinor.toString(),
    currency: 'INR',
    recordedAt: f.recordedAt.toISOString(),
    label: SIMULATED_FUNDING_LABEL,
  };
}

export function toSandboxFundingDto(r: SandboxFundingRecordModel) {
  return {
    id: r.id,
    campaignId: r.campaignId,
    simulatedRewardBudgetMinor: r.simulatedRewardBudgetMinor.toString(),
    currency: r.currency,
    simulated: true as const,
    appEnv: r.appEnv,
    label: SIMULATED_FUNDING_LABEL,
    recordedAt: r.createdAt.toISOString(),
  };
}

export function toRequirementsDto(r: CampaignAggregate['requirements']) {
  if (!r) return null;
  return {
    minDurationSeconds: r.minDurationSeconds,
    maxDurationSeconds: r.maxDurationSeconds,
    contentFormat: r.contentFormat,
    requiredHashtags: r.requiredHashtags ?? [],
    requiredMentions: r.requiredMentions ?? [],
    disclosureRequirements: r.disclosureRequirements,
    languages: r.languages ?? [],
    targetAudience: r.targetAudience,
    geoCountries: r.geoCountries ?? [],
    accountEligibility: r.accountEligibility,
    minFollowers: r.minFollowers,
    submissionFrequency: r.submissionFrequency,
    maxSubmissionsPerCreator: r.maxSubmissionsPerCreator,
    contentRights: r.contentRights,
    prohibitedContent: r.prohibitedContent,
    sourceMaterialNote: r.sourceMaterialNote,
    exampleVideoUrls: r.exampleVideoUrls ?? [],
  };
}

export function scheduleOf(c: CampaignAggregate) {
  return {
    startsAt: iso(c.startsAt),
    endsAt: iso(c.endsAt),
    submissionDeadlineAt: iso(c.submissionDeadlineAt),
    reviewDeadlineAt: iso(c.reviewDeadlineAt),
    trackingPeriodDays: c.trackingPeriodDays,
    settlementIntervalDays: c.settlementIntervalDays,
    holdDurationDays: c.holdDurationDays,
  };
}

export type ViewerAccess = 'organization' | 'reviewer' | 'public';

export interface DetailOptions {
  access: ViewerAccess;
  funding: FundingStatus;
  activeCreators: number;
  isCreatorMember: boolean;
  permissions?: Set<OrgPermission>;
  builder?: StepStatus[];
}

/**
 * Campaign detail. Organization viewers and platform reviewers get the full record
 * (draft fields, review notes, builder status); everyone else gets the public subset.
 * Money is paise as decimal strings (D-012).
 */
export function toCampaignDto(c: CampaignAggregate, o: DetailOptions) {
  const full = o.access !== 'public';
  const budgetRestricted = o.access === 'organization' && !budgetVisibleTo(o.permissions, c);
  const base = {
    id: c.id,
    slug: c.slug,
    title: c.title,
    status: c.status,
    visibility: c.visibility,
    brand: c.brand
      ? {
          id: c.brand.id,
          name: c.brand.name,
          slug: c.brand.slug,
          logoUrl: c.brand.logoUrl,
          verified: !!c.brand.verifiedAt,
        }
      : null,
    category: c.category,
    shortDescription: c.shortDescription,
    description: c.description,
    objective: c.objective,
    contentType: c.contentType,
    customFormatNote: c.customFormatNote,
    rewardModel: c.rewardModel,
    rewardRules: c.rewardRules,
    platforms: c.platforms.map((p) => p.platform).sort(),
    requirements: toRequirementsDto(c.requirements),
    schedule: scheduleOf(c),
    maxCreators: c.maxCreators,
    applicationQuestions: c.applicationQuestions ?? [],
    // D-035: null figures with restricted=true for organization roles without budget access.
    budget: {
      currency: c.currency,
      requestedRewardBudgetMinor: budgetRestricted ? null : money(c.requestedRewardBudgetMinor),
      funding: budgetRestricted ? null : toFundingDto(o.funding),
      committedMinor: null,
      rewardedMinor: null,
      remainingMinor: null,
      availability: PHASE3_AVAILABILITY,
      restricted: budgetRestricted,
    },
    stats: {
      activeCreators: o.activeCreators,
      views: null,
      rewardedMinor: null,
      availability: PHASE3_AVAILABILITY,
    },
    activeRuleVersion: c.activeRuleVersion
      ? {
          id: c.activeRuleVersion.id,
          versionNumber: c.activeRuleVersion.versionNumber,
          createdAt: c.activeRuleVersion.createdAt.toISOString(),
        }
      : null,
    viewer: {
      access: o.access,
      isCreatorMember: o.isCreatorMember,
      ...(o.permissions ? { permissions: [...o.permissions].sort() } : {}),
    },
  };
  if (!full) return base;
  return {
    ...base,
    organizationId: c.organizationId,
    version: c.version,
    thumbnailFileId: c.thumbnailFileId,
    coverFileId: c.coverFileId,
    statusBeforeSuspension: c.statusBeforeSuspension,
    submittedForReviewAt: iso(c.submittedForReviewAt),
    reviewedAt: iso(c.reviewedAt),
    reviewNote: c.reviewNote,
    createdById: c.createdById,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
    builder: o.builder ?? null,
  };
}

/** The frozen snapshot without budget figures (D-035, organization roles without budget access). */
function withoutBudget(snapshot: unknown) {
  if (!snapshot || typeof snapshot !== 'object') return snapshot;
  const snap = snapshot as Record<string, unknown>;
  const budget = (snap.budget ?? {}) as Record<string, unknown>;
  return {
    ...snap,
    budget: {
      currency: budget.currency ?? null,
      requestedRewardBudgetMinor: null,
      restricted: true,
    },
  };
}

export function toRuleVersionDto(
  v: CampaignRuleVersionModel,
  includeAuthor: boolean,
  hideBudget = false,
) {
  return {
    id: v.id,
    campaignId: v.campaignId,
    versionNumber: v.versionNumber,
    rewardModel: v.rewardModel,
    contentType: v.contentType,
    visibility: v.visibility,
    snapshot: hideBudget ? withoutBudget(v.snapshot) : v.snapshot,
    createdAt: v.createdAt.toISOString(),
    ...(includeAuthor ? { createdById: v.createdById } : {}),
  };
}

/** Frozen copy of everything that governs creators' work (BR-208). */
export function ruleSnapshot(c: CampaignAggregate) {
  return {
    title: c.title,
    contentType: c.contentType,
    customFormatNote: c.customFormatNote,
    rewardModel: c.rewardModel,
    rewardRules: c.rewardRules,
    visibility: c.visibility,
    platforms: c.platforms.map((p) => p.platform).sort(),
    requirements: toRequirementsDto(c.requirements),
    schedule: scheduleOf(c),
    budget: {
      currency: c.currency,
      requestedRewardBudgetMinor: money(c.requestedRewardBudgetMinor),
    },
    maxCreators: c.maxCreators,
    applicationQuestions: c.applicationQuestions ?? [],
  };
}
