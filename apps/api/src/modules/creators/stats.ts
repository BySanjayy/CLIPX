import {
  CAMPAIGN_STATUSES,
  CONTENT_TYPES,
  REWARD_MODELS,
  VISIBILITIES,
  type AvailabilityStatus,
  type CampaignStatus,
} from '@clipx/contracts';
import type { Prisma } from '@clipx/database';
import type { AppContext } from '../../context';
import { iso } from '../../lib/http';
import { PHASE3, PHASE4, nullsFor } from './shared';

type Db = AppContext['db'];
type CampaignWhere = Prisma.CampaignWhereInput;

/** Live campaigns of the given organizations (optionally one brand). */
export const campaignScope = (organizationIds: string[], brandId?: string): CampaignWhere => ({
  organizationId: { in: organizationIds },
  deletedAt: null,
  ...(brandId ? { brandId } : {}),
});

const zeroes = <K extends string>(keys: readonly K[]) =>
  Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;

export async function campaignsByStatus(db: Db, where: CampaignWhere) {
  const rows = await db.campaign.groupBy({ by: ['status'], where, _count: { _all: true } });
  const out = zeroes(CAMPAIGN_STATUSES);
  for (const r of rows) out[r.status as CampaignStatus] = r._count._all;
  return out;
}

/** Distinct creators with an ACTIVE membership in these campaigns. */
export async function activeCreatorCount(db: Db, where: CampaignWhere): Promise<number> {
  const rows = await db.campaignMember.groupBy({
    by: ['creatorId'],
    where: { status: 'ACTIVE', campaign: where },
  });
  return rows.length;
}

export function pendingApplicationCount(db: Db, where: CampaignWhere): Promise<number> {
  return db.campaignApplication.count({ where: { status: 'PENDING', campaign: where } });
}

const LIVE_STATUSES = ['SCHEDULED', 'ACTIVE', 'PAUSED', 'SUBMISSIONS_CLOSED'] as const;

export interface DeadlineDto {
  campaignId: string;
  organizationId: string;
  title: string;
  status: string;
  kind: 'starts' | 'submission_deadline' | 'review_deadline' | 'ends';
  at: string;
}

/** MS §14 "upcoming campaign deadlines": the next dated events of scheduled/live campaigns. */
export async function upcomingDeadlines(
  db: Db,
  where: CampaignWhere,
  now = new Date(),
  limit = 10,
): Promise<DeadlineDto[]> {
  const rows = await db.campaign.findMany({
    where: {
      AND: [
        where,
        { status: { in: [...LIVE_STATUSES] } },
        {
          OR: [
            { startsAt: { gt: now } },
            { endsAt: { gt: now } },
            { submissionDeadlineAt: { gt: now } },
            { reviewDeadlineAt: { gt: now } },
          ],
        },
      ],
    },
    select: {
      id: true,
      organizationId: true,
      title: true,
      status: true,
      startsAt: true,
      endsAt: true,
      submissionDeadlineAt: true,
      reviewDeadlineAt: true,
    },
    orderBy: [{ endsAt: 'asc' }, { id: 'asc' }],
    take: 100,
  });
  const events: DeadlineDto[] = [];
  for (const c of rows) {
    const dated: [DeadlineDto['kind'], Date | null][] = [
      ['starts', c.status === 'SCHEDULED' ? c.startsAt : null],
      ['submission_deadline', c.submissionDeadlineAt],
      ['review_deadline', c.reviewDeadlineAt],
      ['ends', c.endsAt],
    ];
    for (const [kind, at] of dated) {
      if (at && at > now) {
        events.push({
          campaignId: c.id,
          organizationId: c.organizationId,
          title: c.title,
          status: c.status,
          kind,
          at: iso(at),
        });
      }
    }
  }
  return events.sort((a, b) => a.at.localeCompare(b.at)).slice(0, limit);
}

/** MS §14 widgets that need tracking, ledger or real funding: null + availability, never invented. */
export const BRAND_UNAVAILABLE = {
  totalFundedRewardBudget: PHASE4,
  unallocatedCampaignFunds: PHASE4,
  committedRewards: PHASE3,
  settledRewards: PHASE3,
  remainingBudget: PHASE4,
  platformFees: PHASE4,
  totalTrackedViews: PHASE3,
  eligibleVerifiedViews: PHASE3,
  effectiveCpm: PHASE3,
  pendingSubmissions: PHASE3,
  approvedSubmissions: PHASE3,
  rejectedSubmissions: PHASE3,
  fraudAlerts: PHASE3,
} satisfies Record<string, AvailabilityStatus>;

export const BRAND_SECTIONS_UNAVAILABLE = {
  campaignPerformance: PHASE3,
  recentSubmissions: PHASE3,
  creatorPerformance: PHASE3,
  budgetUtilization: PHASE4,
  lowBudgetAlerts: PHASE4,
  recentPaymentActivity: PHASE4,
} satisfies Record<string, AvailabilityStatus>;

/** Analytics values that need tracking or ledger data. */
export const ANALYTICS_UNAVAILABLE = {
  totalTrackedViews: PHASE3,
  eligibleVerifiedViews: PHASE3,
  effectiveCpm: PHASE3,
  totalSubmissions: PHASE3,
  approvedSubmissions: PHASE3,
  rejectedSubmissions: PHASE3,
  committedRewards: PHASE3,
  settledRewards: PHASE3,
  spend: PHASE4,
} satisfies Record<string, AvailabilityStatus>;

/** MS §14 brand dashboard, non-financial values only. */
export async function brandDashboard(db: Db, where: CampaignWhere) {
  const [byStatus, activeCreators, pendingApplications, deadlines] = await Promise.all([
    campaignsByStatus(db, where),
    activeCreatorCount(db, where),
    pendingApplicationCount(db, where),
    upcomingDeadlines(db, where),
  ]);
  return {
    metrics: {
      totalCampaigns: Object.values(byStatus).reduce((a, b) => a + b, 0),
      activeCampaigns: byStatus.ACTIVE,
      completedCampaigns: byStatus.COMPLETED,
      pendingApplications,
      activeCreators,
      ...nullsFor(BRAND_UNAVAILABLE),
    },
    campaignsByStatus: byStatus,
    upcomingDeadlines: deadlines,
    ...nullsFor(BRAND_SECTIONS_UNAVAILABLE),
    availability: { ...BRAND_UNAVAILABLE, ...BRAND_SECTIONS_UNAVAILABLE },
  };
}

function countBy<K extends string>(
  keys: readonly K[],
  rows: { key: string | null; n: number }[],
): Record<K | 'NOT_SET', number> {
  const out = { ...zeroes(keys), NOT_SET: 0 } as Record<K | 'NOT_SET', number>;
  for (const r of rows) out[(r.key ?? 'NOT_SET') as K | 'NOT_SET'] += r.n;
  return out;
}

/** Non-financial analytics over a campaign scope (org analytics, agency analytics). */
export async function campaignAnalytics(db: Db, where: CampaignWhere) {
  const [byStatus, byContent, byModel, byVisibility, memberships, everJoined, apps, bookmarks] =
    await Promise.all([
      campaignsByStatus(db, where),
      db.campaign.groupBy({ by: ['contentType'], where, _count: { _all: true } }),
      db.campaign.groupBy({ by: ['rewardModel'], where, _count: { _all: true } }),
      db.campaign.groupBy({ by: ['visibility'], where, _count: { _all: true } }),
      db.campaignMember.groupBy({
        by: ['status'],
        where: { campaign: where },
        _count: { _all: true },
      }),
      db.campaignMember.groupBy({ by: ['creatorId'], where: { campaign: where } }),
      db.campaignApplication.groupBy({
        by: ['status'],
        where: { campaign: where },
        _count: { _all: true },
      }),
      db.campaignBookmark.count({ where: { campaign: where } }),
    ]);
  const membershipCounts = { ACTIVE: 0, LEFT: 0, REMOVED: 0 };
  for (const m of memberships) membershipCounts[m.status] = m._count._all;
  const applicationCounts = { PENDING: 0, ACCEPTED: 0, DECLINED: 0, WITHDRAWN: 0, EXPIRED: 0 };
  for (const a of apps) applicationCounts[a.status] = a._count._all;
  return {
    campaigns: {
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      byStatus,
      byContentType: countBy(
        CONTENT_TYPES,
        byContent.map((r) => ({ key: r.contentType, n: r._count._all })),
      ),
      byRewardModel: countBy(
        REWARD_MODELS,
        byModel.map((r) => ({ key: r.rewardModel, n: r._count._all })),
      ),
      byVisibility: countBy(
        VISIBILITIES,
        byVisibility.map((r) => ({ key: r.visibility, n: r._count._all })),
      ),
    },
    creators: { active: await activeCreatorCount(db, where), everJoined: everJoined.length },
    memberships: membershipCounts,
    applications: {
      total: Object.values(applicationCounts).reduce((a, b) => a + b, 0),
      byStatus: applicationCounts,
    },
    bookmarks: { total: bookmarks },
    metrics: nullsFor(ANALYTICS_UNAVAILABLE),
    availability: ANALYTICS_UNAVAILABLE,
  };
}
