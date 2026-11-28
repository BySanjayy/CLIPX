import type {
  ApplicationStatus,
  CampaignStatus,
  CampaignVisibility,
  ContentType,
  JoinBlockerDto,
  JoinStatus,
  MembershipDto,
  Platform,
  RewardModel,
  SandboxConnectionDto,
} from '@clipx/contracts';

/**
 * Response shapes that have no exported contract type yet. They mirror the API exactly:
 * campaign detail = apps/api/src/modules/campaigns/dto.ts `toCampaignDto` (public subset),
 * membership status = apps/api/src/modules/marketplace/joining.ts `membershipStatus`.
 */

export interface CampaignRequirementsView {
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

export type CampaignFundingView =
  | { status: 'not_funded'; simulated: false }
  | {
      status: 'simulated_funded';
      simulated: true;
      simulatedAmountMinor: string;
      currency: 'INR';
      recordedAt: string;
      label: string;
    };

export interface CampaignDetailView {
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
  /** Model-specific rules, paise as strings (validated server-side per model). */
  rewardRules: Record<string, unknown> | null;
  platforms: Platform[];
  requirements: CampaignRequirementsView | null;
  schedule: {
    startsAt: string | null;
    endsAt: string | null;
    submissionDeadlineAt: string | null;
    reviewDeadlineAt: string | null;
    trackingPeriodDays: number | null;
    settlementIntervalDays: number | null;
    holdDurationDays: number | null;
  };
  maxCreators: number | null;
  applicationQuestions: string[];
  /**
   * D-035: `restricted` is true only for organization viewers without analytics:read on a
   * campaign that is not publicly visible; the requested budget and funding are then null.
   */
  budget: {
    currency: string;
    requestedRewardBudgetMinor: string | null;
    funding: CampaignFundingView | null;
    committedMinor: null;
    rewardedMinor: null;
    remainingMinor: null;
    availability: string;
    restricted?: boolean;
  };
  stats: { activeCreators: number; views: null; rewardedMinor: null; availability: string };
  activeRuleVersion: { id: string; versionNumber: number; createdAt: string } | null;
  viewer: { access: 'organization' | 'reviewer' | 'public'; isCreatorMember: boolean };
}

export interface MembershipStatusView {
  campaignId: string;
  membership: MembershipDto | null;
  application: { id: string; status: ApplicationStatus; version: number; createdAt: string } | null;
  invitation: { id: string; expiresAt: string } | null;
  joinStatus: JoinStatus;
  joinBlocker: JoinBlockerDto | null;
}

export interface SandboxConnectionsView {
  simulated: true;
  label: string;
  connections: SandboxConnectionDto[];
}

export interface CampaignAssetView {
  id: string;
  kind: string;
  access: 'PUBLIC' | 'MEMBERS_ONLY';
  createdAt: string | null;
  file: { id: string; name: string; contentType: string; sizeBytes: number };
}
