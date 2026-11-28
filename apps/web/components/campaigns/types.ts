import type {
  BuilderStep,
  CampaignStatus,
  CampaignVisibility,
  ContentType,
  Platform,
  RewardModel,
} from '@clipx/contracts';

/**
 * Response shapes of the campaign API (apps/api/src/modules/campaigns). Money is paise as
 * decimal strings (D-012); dates are ISO strings in UTC. Values that need Phase 3 data are
 * null and must be shown as "Not available yet", never as zero.
 */

export interface StepError {
  field: string;
  message: string;
}

export interface StepStatus {
  step: BuilderStep;
  complete: boolean;
  errors: StepError[];
}

export interface BuilderStatusDto {
  campaignId: string;
  status: CampaignStatus;
  version: number;
  complete: boolean;
  steps: StepStatus[];
}

export type FundingDto =
  | { status: 'not_funded'; simulated: false }
  | {
      status: 'simulated_funded';
      simulated: true;
      simulatedAmountMinor: string;
      currency: 'INR';
      recordedAt: string;
      label: string;
    };

export interface RequirementsDto {
  minDurationSeconds: number | null;
  maxDurationSeconds: number | null;
  contentFormat: string | null;
  requiredHashtags: string[];
  requiredMentions: string[];
  disclosureRequirements: string | null;
  languages: string[];
  targetAudience: string | null;
  geoCountries: string[];
  accountEligibility: string | null;
  minFollowers: number | null;
  submissionFrequency: string | null;
  maxSubmissionsPerCreator: number | null;
  contentRights: string | null;
  prohibitedContent: string | null;
  sourceMaterialNote: string | null;
  exampleVideoUrls: string[];
}

export interface ScheduleDto {
  startsAt: string | null;
  endsAt: string | null;
  submissionDeadlineAt: string | null;
  reviewDeadlineAt: string | null;
  trackingPeriodDays: number | null;
  settlementIntervalDays: number | null;
  holdDurationDays: number | null;
}

/** GET /campaigns/:id for organization viewers and platform reviewers (full record). */
export interface CampaignDetail {
  id: string;
  slug: string;
  title: string;
  status: CampaignStatus;
  visibility: CampaignVisibility;
  brand: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
    verified: boolean;
  } | null;
  category: { id: string; slug: string; name: string } | null;
  shortDescription: string | null;
  description: string | null;
  objective: string | null;
  contentType: ContentType | null;
  customFormatNote: string | null;
  rewardModel: RewardModel | null;
  rewardRules: Record<string, unknown> | null;
  platforms: Platform[];
  requirements: RequirementsDto | null;
  schedule: ScheduleDto;
  maxCreators: number | null;
  applicationQuestions: string[];
  /**
   * D-035: `restricted` is true for organization viewers without analytics:read on a campaign
   * that is not publicly visible; requestedRewardBudgetMinor and funding are then null.
   */
  budget: {
    currency: string;
    requestedRewardBudgetMinor: string | null;
    funding: FundingDto | null;
    committedMinor: string | null;
    rewardedMinor: string | null;
    remainingMinor: string | null;
    availability: string;
    restricted: boolean;
  };
  stats: {
    activeCreators: number;
    views: number | null;
    rewardedMinor: string | null;
    availability: string;
  };
  activeRuleVersion: { id: string; versionNumber: number; createdAt: string } | null;
  viewer: {
    access: 'organization' | 'reviewer' | 'public';
    isCreatorMember: boolean;
    permissions?: string[];
  };
  organizationId: string;
  version: number;
  thumbnailFileId: string | null;
  coverFileId: string | null;
  statusBeforeSuspension: CampaignStatus | null;
  submittedForReviewAt: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdById: string;
  createdAt: string;
  updatedAt: string;
  builder: StepStatus[] | null;
}

/** GET /organizations/:id/campaigns row. */
export interface OrgCampaignRow {
  id: string;
  slug: string;
  title: string;
  status: CampaignStatus;
  visibility: CampaignVisibility;
  rewardModel: RewardModel | null;
  brandName: string | null;
  /** Null when budgetRestricted (D-035: the viewer's role has no analytics:read). */
  requestedRewardBudgetMinor: string | null;
  budgetRestricted: boolean;
  startsAt: string | null;
  endsAt: string | null;
  activeMembers: number;
  updatedAt: string;
  version: number;
}

/** GET /admin/campaigns row. */
export interface AdminCampaignRow {
  id: string;
  slug: string;
  title: string;
  status: CampaignStatus;
  visibility: CampaignVisibility;
  contentType: ContentType | null;
  rewardModel: RewardModel | null;
  requestedRewardBudgetMinor: string | null;
  currency: string;
  organization: { id: string; name: string };
  brand: { id: string; name: string } | null;
  submittedForReviewAt: string | null;
  reviewedAt: string | null;
  version: number;
}

/** GET /campaigns/:id/budget. */
export interface BudgetDto {
  campaignId: string;
  currency: string;
  requestedRewardBudgetMinor: string | null;
  funding: FundingDto;
  committedMinor: string | null;
  rewardedMinor: string | null;
  remainingMinor: string | null;
  availability: string;
}

interface Unconfigured {
  status: 'unconfigured' | string;
  amountMinor: string | null;
}

/** GET /campaigns/:id/pricing-estimate (D-028: fee/tax values are never invented). */
export interface PricingEstimateDto {
  campaignId: string;
  currency: string;
  rewardModel: RewardModel | null;
  rewardRules: Record<string, unknown> | null;
  requestedRewardBudgetMinor: string | null;
  platformFee: Unconfigured;
  taxes: Unconfigured;
  processingCharges: Unconfigured;
  totalPayable: Unconfigured;
  note: string;
}

export interface FileDto {
  id: string;
  name: string;
  contentType: string;
  sizeBytes: number;
  scanStatus: 'pending' | 'clean' | 'rejected' | string;
  purpose: string;
  createdAt: string;
}

export interface AssetDto {
  id: string;
  kind: string;
  access: 'PUBLIC' | 'MEMBERS_ONLY';
  createdAt: string;
  file: FileDto;
}

export interface MemberDto {
  id: string;
  creatorId: string;
  displayName: string;
  handle: string | null;
  status: 'ACTIVE' | 'LEFT' | 'REMOVED';
  joinedVia: string;
  joinedAt: string;
  leftAt: string | null;
  acceptedRuleVersionNumber: number | null;
}

export interface ActivityDto {
  id: string;
  action: string;
  actor: { userId: string | null; displayName: string | null; type: string };
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

/**
 * Budget inside a frozen rule snapshot. For organization roles without analytics:read on a
 * campaign that is not publicly visible the API withholds the figure (D-035):
 * `{ currency, requestedRewardBudgetMinor: null, restricted: true }`.
 */
export interface RuleSnapshotBudget {
  currency: string | null;
  requestedRewardBudgetMinor: string | null;
  restricted?: boolean;
}

/** GET /campaigns/:id/rules and /rule-versions. */
export interface RuleVersionDto {
  id: string;
  campaignId: string;
  versionNumber: number;
  rewardModel: RewardModel;
  contentType: ContentType;
  visibility: CampaignVisibility;
  /** The frozen rules; budget may be restricted (see RuleSnapshotBudget). */
  snapshot?: (Record<string, unknown> & { budget?: RuleSnapshotBudget | null }) | null;
  createdAt: string;
}

export interface CategoryOption {
  id: string;
  slug: string;
  name: string;
  isActive: boolean;
}

export interface BrandOption {
  id: string;
  name: string;
  archived: boolean;
}
