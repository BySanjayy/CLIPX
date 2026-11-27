import type { AvailabilityStatus } from '@clipx/contracts';
import type { Prisma } from '@clipx/database';
import type { AppContext } from '../../context';
import { iso } from '../../lib/http';
import { onboardingState, socialConnectionStatus } from './profile';
import { PHASE3, nullsFor } from './shared';

export type MatchDimension = 'category' | 'content_type' | 'platform' | 'language';

export interface RecommendedCampaignDto {
  id: string;
  slug: string;
  title: string;
  shortDescription: string | null;
  contentType: string | null;
  rewardModel: string | null;
  visibility: string;
  category: { slug: string; name: string } | null;
  platforms: string[];
  brand: { name: string } | null;
  organizationName: string;
  startsAt: string | null;
  endsAt: string | null;
  submissionDeadlineAt: string | null;
  matchedOn: MatchDimension[];
}

export interface RecommendationsResult {
  items: RecommendedCampaignDto[];
  /** Why the list may be empty: recommendations come only from preferences + real campaigns. */
  basis: 'preferences' | 'preferences_not_set';
}

const CANDIDATE_LIMIT = 200;

/**
 * MS §12 step 5 / §13: campaigns that are ACTIVE, PUBLIC or APPLICATION_ONLY, still open
 * (not ended, deadline not passed, not full, geography allows the creator's country) and
 * match at least one preference. Ranked by how many preference dimensions match, then newest.
 * No amounts are returned here (requested budgets are not confirmed funding, MS §35).
 */
export async function recommendations(
  ctx: AppContext,
  userId: string,
  limit: number,
): Promise<RecommendationsResult> {
  const [pref, profile] = await Promise.all([
    ctx.db.creatorPreference.findUnique({ where: { userId } }),
    ctx.db.userProfile.findUnique({ where: { userId }, select: { countryCode: true } }),
  ]);
  const or: Prisma.CampaignWhereInput[] = [];
  if (pref?.categories.length) or.push({ category: { slug: { in: pref.categories } } });
  if (pref?.contentTypes.length) or.push({ contentType: { in: pref.contentTypes } });
  if (pref?.platforms.length) {
    or.push({ platforms: { some: { platform: { in: pref.platforms } } } });
  }
  if (pref?.languages.length) {
    or.push({ requirements: { is: { languages: { hasSome: pref.languages } } } });
  }
  if (!pref || or.length === 0) return { items: [], basis: 'preferences_not_set' };

  const now = new Date();
  const candidates = await ctx.db.campaign.findMany({
    where: {
      status: 'ACTIVE',
      visibility: { in: ['PUBLIC', 'APPLICATION_ONLY'] },
      deletedAt: null,
      organization: { status: 'active' },
      members: { none: { creatorId: userId, status: 'ACTIVE' } },
      AND: [
        { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        { OR: [{ submissionDeadlineAt: null }, { submissionDeadlineAt: { gt: now } }] },
        { OR: or },
      ],
    },
    include: {
      category: { select: { slug: true, name: true } },
      platforms: { select: { platform: true } },
      requirements: { select: { languages: true, geoCountries: true } },
      organization: { select: { name: true } },
      brand: { select: { name: true } },
      _count: { select: { members: { where: { status: 'ACTIVE' } } } },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: CANDIDATE_LIMIT,
  });

  const country = profile?.countryCode ?? null;
  const scored = candidates
    .filter((c) => {
      const geo = c.requirements?.geoCountries ?? [];
      if (geo.length && (!country || !geo.includes(country))) return false;
      return c.maxCreators === null || c._count.members < c.maxCreators;
    })
    .map((c) => {
      const matchedOn: MatchDimension[] = [];
      if (c.category && pref.categories.includes(c.category.slug)) matchedOn.push('category');
      if (c.contentType && pref.contentTypes.includes(c.contentType)) {
        matchedOn.push('content_type');
      }
      if (c.platforms.some((p) => pref.platforms.includes(p.platform))) matchedOn.push('platform');
      if ((c.requirements?.languages ?? []).some((l) => pref.languages.includes(l))) {
        matchedOn.push('language');
      }
      return { c, matchedOn };
    })
    // Stable sort: equal scores keep the newest-first order of the query.
    .sort((a, b) => b.matchedOn.length - a.matchedOn.length);

  return {
    basis: 'preferences',
    items: scored.slice(0, limit).map(({ c, matchedOn }) => ({
      id: c.id,
      slug: c.slug,
      title: c.title,
      shortDescription: c.shortDescription,
      contentType: c.contentType,
      rewardModel: c.rewardModel,
      visibility: c.visibility,
      category: c.category,
      platforms: c.platforms.map((p) => p.platform),
      brand: c.brand,
      organizationName: c.organization.name,
      startsAt: c.startsAt ? iso(c.startsAt) : null,
      endsAt: c.endsAt ? iso(c.endsAt) : null,
      submissionDeadlineAt: c.submissionDeadlineAt ? iso(c.submissionDeadlineAt) : null,
      matchedOn,
    })),
  };
}

/** MS §13 sections that need tracking/ledger data (Phase 3). Never a single spendable balance. */
const CREATOR_UNAVAILABLE = {
  financialOverview: PHASE3,
  performanceOverview: PHASE3,
  earningsGraph: PHASE3,
  recentSubmissions: PHASE3,
  recentTransactions: PHASE3,
  upcomingSettlementDates: PHASE3,
} satisfies Record<string, AvailabilityStatus>;

/** MS §13 creator dashboard, non-financial sections only, all from real rows. */
export async function creatorDashboard(ctx: AppContext, userId: string) {
  const live = { deletedAt: null };
  const [activeMemberships, pendingApplications, bookmarks, unread, onboarding, recs, social] =
    await Promise.all([
      ctx.db.campaignMember.count({
        where: { creatorId: userId, status: 'ACTIVE', campaign: live },
      }),
      ctx.db.campaignApplication.count({
        where: { creatorId: userId, status: 'PENDING', campaign: live },
      }),
      ctx.db.campaignBookmark.count({ where: { creatorId: userId, campaign: live } }),
      ctx.db.notification.count({ where: { userId, readAt: null, deletedAt: null } }),
      onboardingState(ctx, userId),
      recommendations(ctx, userId, 5),
      socialConnectionStatus(ctx, userId),
    ]);
  return {
    onboarding: {
      completed: onboarding.completed,
      completedAt: onboarding.completedAt,
      currentStep: onboarding.currentStep,
      canFinish: onboarding.canFinish,
    },
    activeCampaigns: { count: activeMemberships },
    applications: { pending: pendingApplications },
    bookmarks: { count: bookmarks },
    notifications: { unread },
    socialConnections: { status: social },
    recommendedCampaigns: recs.items,
    recommendationBasis: recs.basis,
    // BR-113: identity and payout details are not needed to browse; asked only when required.
    accountVerification: { requiredToBrowse: false },
    ...nullsFor(CREATOR_UNAVAILABLE),
    availability: CREATOR_UNAVAILABLE,
  };
}
