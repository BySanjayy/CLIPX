import type { Request } from 'express';
import { z } from 'zod';
import {
  DISCOVERY_SORTS,
  ENABLED_PLATFORMS,
  JOINABLE_STATUSES,
  PHASE3_AVAILABILITY,
  PUBLIC_LISTED_STATUSES,
  SIMULATED_FUNDING_LABEL,
  type CampaignCardDto,
  type DiscoveryResultDto,
  type PageMeta,
  type Platform,
  type discoveryQuerySchema,
} from '@clipx/contracts';
import { Prisma } from '@clipx/database';
import type { AppContext } from '../../context';
import { fundingGate } from '../../lib/capabilities';
import { AppError, iso } from '../../lib/http';
import {
  connectedPlatforms,
  factsInclude,
  joinStatusFor,
  loadCreatorContext,
  toFacts,
  type CreatorContext,
} from './eligibility';
import { decodeCursor, encodeCursor } from './shared';

const { sql, join, empty } = Prisma;
type Sql = Prisma.Sql;
type DiscoveryQuery = z.infer<typeof discoveryQuerySchema>;
type Sort = (typeof DISCOVERY_SORTS)[number];

const and = (parts: Sql[]) => join(parts, ' AND ');
const enumList = (values: readonly string[], type: string) =>
  join(values.map((v) => sql`${v}::${Prisma.raw(type)}`));

// Keyset cursor: the sort's three numeric keys (as exact text) + the unique id tie-breaker.
const numText = z.string().regex(/^-?\d{1,30}(\.\d{1,30})?$/);
const discoveryCursorSchema = z.strictObject({
  s: z.enum(DISCOVERY_SORTS),
  k: z.tuple([numText, numText, numText]),
  id: z.uuid(),
});

/** Reward rate in paise for CPM / FIXED_PER_POST; other models have no comparable rate. */
const RATE = sql`(CASE c.reward_model
  WHEN 'CPM' THEN CASE WHEN (c.reward_rules->>'ratePerThousandViewsMinor') ~ '^[0-9]{1,18}$'
    THEN (c.reward_rules->>'ratePerThousandViewsMinor')::numeric END
  WHEN 'FIXED_PER_POST' THEN CASE WHEN (c.reward_rules->>'amountPerPostMinor') ~ '^[0-9]{1,18}$'
    THEN (c.reward_rules->>'amountPerPostMinor')::numeric END
END)`;
const NEWEST = sql`(-extract(epoch from c.created_at))`;
const ZERO = sql`0`;

/** Every sort is three ascending numeric keys (nulls mapped to an explicit "last" flag). */
function sortKeys(sort: Sort, recommendation: Sql): [Sql, Sql, Sql] {
  switch (sort) {
    case 'newest':
      return [NEWEST, ZERO, ZERO];
    case 'ending_soon':
      return [
        sql`(CASE WHEN c.ends_at IS NULL THEN 1 ELSE 0 END)`,
        sql`COALESCE(extract(epoch from c.ends_at), 0)`,
        NEWEST,
      ];
    case 'highest_budget':
      return [
        sql`(CASE WHEN c.requested_reward_budget_minor IS NULL THEN 1 ELSE 0 END)`,
        sql`(-COALESCE(c.requested_reward_budget_minor, 0))`,
        NEWEST,
      ];
    case 'highest_rate':
      return [
        sql`(CASE WHEN ${RATE} IS NULL THEN 1 ELSE 0 END)`,
        sql`(-COALESCE(${RATE}, 0))`,
        NEWEST,
      ];
    case 'most_creators':
      return [sql`(-mc.n)`, NEWEST, ZERO];
    case 'featured':
      return [
        sql`(CASE WHEN fpl.sort_order IS NULL THEN 1 ELSE 0 END)`,
        sql`COALESCE(fpl.sort_order, 0)`,
        NEWEST,
      ];
    case 'recommended':
      return [sql`(-(${recommendation}))`, NEWEST, ZERO];
    case 'most_rewarded':
      throw mostRewardedUnavailable();
  }
}

function mostRewardedUnavailable() {
  return new AppError(
    'FEATURE_DISABLED',
    'Sorting by most rewarded needs reward tracking data, which becomes available with tracking in Phase 3.',
    { sort: 'most_rewarded', availability: PHASE3_AVAILABILITY },
    422,
  );
}

/** Preference match score (MS §12 step 4); 0 for everyone without preferences = newest. */
function recommendationScore(viewer: CreatorContext | null): Sql {
  const p = viewer?.preferences;
  if (!p) return ZERO;
  const parts: Sql[] = [];
  if (p.contentTypes.length) {
    parts.push(
      sql`(CASE WHEN c.content_type IN (${enumList(p.contentTypes, 'content_type')}) THEN 1 ELSE 0 END)`,
    );
  }
  if (p.platforms.length) {
    parts.push(sql`(CASE WHEN EXISTS (SELECT 1 FROM campaign_platforms cpr
      WHERE cpr.campaign_id = c.id AND cpr.platform IN (${enumList(p.platforms, 'platform')}))
      THEN 1 ELSE 0 END)`);
  }
  if (p.categories.length) {
    const lowered = p.categories.map((x) => x.toLowerCase());
    parts.push(sql`(CASE WHEN lower(cat.slug) IN (${join(lowered)})
      OR cat.id::text IN (${join(p.categories)}) THEN 1 ELSE 0 END)`);
  }
  if (p.languages.length) {
    parts.push(sql`(CASE WHEN EXISTS (SELECT 1 FROM unnest(req.languages) AS rl(v)
      WHERE lower(rl.v) IN (${join(p.languages)})) THEN 1 ELSE 0 END)`);
  }
  return parts.length ? join(parts, ' + ') : ZERO;
}

/**
 * "Joinable now" for the viewer: mirrors `joinStatusFor(...) === 'eligible_to_join'`
 * (signed-in creator) or the campaign-level checks for anonymous visitors.
 */
function joinableSql(viewer: CreatorContext | null, viewerId: string | null): Sql {
  const parts: Sql[] = [
    sql`c.visibility = 'PUBLIC'::campaign_visibility`,
    sql`c.status IN (${enumList(JOINABLE_STATUSES, 'campaign_status')})`,
    sql`c.active_rule_version_id IS NOT NULL`,
    sql`(c.starts_at IS NULL OR c.starts_at <= now())`,
    sql`(c.ends_at IS NULL OR c.ends_at > now())`,
    sql`(c.submission_deadline_at IS NULL OR c.submission_deadline_at > now())`,
    sql`(c.max_creators IS NULL OR mc.n < c.max_creators)`,
    sql`(req.account_eligibility IS NULL OR btrim(req.account_eligibility) = '')`,
    sql`EXISTS (SELECT 1 FROM campaign_platforms cpe WHERE cpe.campaign_id = c.id
      AND cpe.platform IN (${enumList(ENABLED_PLATFORMS, 'platform')}))`,
  ];
  const connected = viewer ? connectedPlatforms(viewer) : [];
  const known = connected
    .map((p) => [p, viewer!.followers.get(p) ?? null] as const)
    .filter((e): e is readonly [Platform, number] => e[1] !== null);
  const followersOk = known.length
    ? sql` OR ${join(
        known.map(
          ([p, n]) => sql`EXISTS (SELECT 1 FROM campaign_platforms cpf WHERE cpf.campaign_id = c.id
            AND cpf.platform = ${p}::platform AND ${n}::bigint >= req.min_followers)`,
        ),
        ' OR ',
      )}`
    : empty;
  parts.push(sql`(req.min_followers IS NULL OR req.min_followers <= 0${followersOk})`);
  if (!viewerId) return and(parts);
  if (!viewer || !viewer.isCreator || !viewer.active) return sql`FALSE`;
  parts.push(
    connected.length
      ? sql`EXISTS (SELECT 1 FROM campaign_platforms cpc WHERE cpc.campaign_id = c.id
          AND cpc.platform IN (${enumList(connected, 'platform')}))`
      : sql`FALSE`,
  );
  parts.push(
    viewer.countryCode
      ? sql`(req.campaign_id IS NULL OR cardinality(req.geo_countries) = 0
          OR ${viewer.countryCode} = ANY(req.geo_countries))`
      : sql`(req.campaign_id IS NULL OR cardinality(req.geo_countries) = 0)`,
  );
  parts.push(
    viewer.languages.length
      ? sql`(req.campaign_id IS NULL OR cardinality(req.languages) = 0 OR EXISTS (
          SELECT 1 FROM unnest(req.languages) AS l(v) WHERE lower(btrim(l.v)) IN (${join(viewer.languages)})))`
      : sql`(req.campaign_id IS NULL OR cardinality(req.languages) = 0)`,
  );
  parts.push(sql`NOT EXISTS (SELECT 1 FROM campaign_members jm WHERE jm.campaign_id = c.id
    AND jm.creator_id = ${viewerId}::uuid AND jm.status IN ('ACTIVE', 'REMOVED'))`);
  parts.push(sql`NOT EXISTS (SELECT 1 FROM campaign_applications ja WHERE ja.campaign_id = c.id
    AND ja.creator_id = ${viewerId}::uuid AND ja.status = 'PENDING')`);
  return and(parts);
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/**
 * GET /campaigns (MS §35). Only PUBLIC and APPLICATION_ONLY campaigns in a publicly listed
 * state; PRIVATE campaigns and drafts never appear. Keyset pagination with a unique id
 * tie-breaker, so pages are stable even when sort keys tie.
 */
export async function discover(
  ctx: AppContext,
  req: Request,
  q: DiscoveryQuery,
): Promise<{ data: DiscoveryResultDto; meta: PageMeta }> {
  if (q.sort === 'most_rewarded') throw mostRewardedUnavailable();
  const viewerId = req.auth?.userId ?? null;
  if (q.saved === 'true' && !viewerId) {
    throw new AppError('AUTH_REQUIRED', 'Sign in to see your saved campaigns.');
  }
  if (q.minBudgetMinor && q.maxBudgetMinor && BigInt(q.minBudgetMinor) > BigInt(q.maxBudgetMinor)) {
    throw new AppError('VALIDATION_FAILED', undefined, {
      fields: { minBudgetMinor: 'Must not be greater than maxBudgetMinor' },
    });
  }
  const cursor = q.cursor ? decodeCursor(discoveryCursorSchema, q.cursor) : null;
  if (cursor && cursor.s !== q.sort) {
    throw new AppError('VALIDATION_FAILED', 'The page cursor belongs to a different sort order.', {
      fields: { cursor: 'Does not match sort' },
    });
  }
  const viewer = viewerId ? await loadCreatorContext(ctx, viewerId) : null;

  const where: Sql[] = [
    sql`c.deleted_at IS NULL`,
    sql`c.status IN (${enumList(PUBLIC_LISTED_STATUSES, 'campaign_status')})`,
    sql`c.visibility IN ('PUBLIC'::campaign_visibility, 'APPLICATION_ONLY'::campaign_visibility)`,
  ];
  if (q.search) {
    const pattern = `%${escapeLike(q.search)}%`;
    where.push(sql`(c.title ILIKE ${pattern} OR c.short_description ILIKE ${pattern})`);
  }
  if (q.category) where.push(sql`cat.slug = ${q.category.toLowerCase()}`);
  if (q.platform) {
    where.push(sql`EXISTS (SELECT 1 FROM campaign_platforms cp
      WHERE cp.campaign_id = c.id AND cp.platform = ${q.platform}::platform)`);
  }
  if (q.rewardModel) where.push(sql`c.reward_model = ${q.rewardModel}::reward_model`);
  if (q.contentType) where.push(sql`c.content_type = ${q.contentType}::content_type`);
  if (q.minBudgetMinor) {
    where.push(sql`c.requested_reward_budget_minor >= ${q.minBudgetMinor}::bigint`);
  }
  if (q.maxBudgetMinor) {
    where.push(sql`c.requested_reward_budget_minor <= ${q.maxBudgetMinor}::bigint`);
  }
  if (q.featured === 'true') where.push(sql`fpl.sort_order IS NOT NULL`);
  if (q.saved === 'true') {
    where.push(sql`EXISTS (SELECT 1 FROM campaign_bookmarks b
      WHERE b.campaign_id = c.id AND b.creator_id = ${viewerId}::uuid)`);
  }
  if (q.joinable === 'true') where.push(joinableSql(viewer, viewerId));

  const from = sql`FROM campaigns c
    LEFT JOIN campaign_categories cat ON cat.id = c.category_id
    LEFT JOIN campaign_requirements req ON req.campaign_id = c.id
    LEFT JOIN LATERAL (SELECT count(*) AS n FROM campaign_members m
      WHERE m.campaign_id = c.id AND m.status = 'ACTIVE'::membership_status) mc ON true
    LEFT JOIN LATERAL (SELECT min(fp.sort_order) AS sort_order FROM featured_placements fp
      WHERE fp.campaign_id = c.id AND fp.removed_at IS NULL AND fp.starts_at <= now()
        AND (fp.ends_at IS NULL OR fp.ends_at > now())) fpl ON true
    WHERE ${and(where)}`;

  const [k1, k2, k3] = sortKeys(q.sort, recommendationScore(viewer));
  const after = cursor
    ? sql`WHERE (s.k1, s.k2, s.k3, s.id) > (${cursor.k[0]}::numeric, ${cursor.k[1]}::numeric,
        ${cursor.k[2]}::numeric, ${cursor.id}::uuid)`
    : empty;
  const [rows, totals] = await Promise.all([
    ctx.db.$queryRaw<{ id: string; k1: string; k2: string; k3: string }[]>(sql`
      SELECT s.id::text AS id, s.k1::text AS k1, s.k2::text AS k2, s.k3::text AS k3 FROM (
        SELECT c.id, (${k1})::numeric AS k1, (${k2})::numeric AS k2, (${k3})::numeric AS k3
        ${from}
      ) s
      ${after}
      ORDER BY s.k1, s.k2, s.k3, s.id
      LIMIT ${q.limit + 1}`),
    ctx.db.$queryRaw<{ total: number }[]>(sql`SELECT count(*)::int AS total ${from}`),
  ]);
  const page = rows.slice(0, q.limit);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > q.limit && last
      ? encodeCursor({ s: q.sort, k: [last.k1, last.k2, last.k3], id: last.id })
      : null;
  const items = await buildCards(
    ctx,
    page.map((r) => r.id),
    viewer,
  );
  return {
    data: { items, total: totals[0]?.total ?? 0 },
    meta: { limit: q.limit, nextCursor },
  };
}

const MONEY = /^(0|[1-9][0-9]*)$/;
function moneyField(rules: unknown, key: string): string | null {
  const v = rules && typeof rules === 'object' ? (rules as Record<string, unknown>)[key] : null;
  return typeof v === 'string' && MONEY.test(v) ? v : null;
}
function intField(rules: unknown, key: string): number | null {
  const v = rules && typeof rules === 'object' ? (rules as Record<string, unknown>)[key] : null;
  return typeof v === 'number' && Number.isInteger(v) ? v : null;
}

/**
 * Campaign cards (MS §10.3) in the given order. Every number comes from the database;
 * Phase 3 figures (rewarded, remaining budget, views) are null with an availability status.
 */
export async function buildCards(
  ctx: AppContext,
  ids: string[],
  viewer: CreatorContext | null,
): Promise<CampaignCardDto[]> {
  if (!ids.length) return [];
  const now = new Date();
  const [campaigns, counts, featured, gate] = await Promise.all([
    ctx.db.campaign.findMany({
      where: { id: { in: ids } },
      include: {
        ...factsInclude,
        brand: true,
        organization: { select: { name: true } },
        category: true,
      },
    }),
    ctx.db.campaignMember.groupBy({
      by: ['campaignId'],
      where: { campaignId: { in: ids }, status: 'ACTIVE' },
      _count: { _all: true },
    }),
    ctx.db.featuredPlacement.findMany({
      where: {
        campaignId: { in: ids },
        removedAt: null,
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
      },
      select: { campaignId: true },
    }),
    fundingGate(ctx),
  ]);
  const uid = viewer?.userId;
  const [memberships, pending, invited, bookmarks] = uid
    ? await Promise.all([
        ctx.db.campaignMember.findMany({
          where: { creatorId: uid, campaignId: { in: ids } },
          select: { campaignId: true, status: true },
        }),
        ctx.db.campaignApplication.findMany({
          where: { creatorId: uid, campaignId: { in: ids }, status: 'PENDING' },
          select: { campaignId: true },
        }),
        ctx.db.campaignInvitation.findMany({
          where: {
            creatorId: uid,
            campaignId: { in: ids },
            type: 'ASSIGNED',
            status: 'PENDING',
            expiresAt: { gt: now },
          },
          select: { campaignId: true },
        }),
        ctx.db.campaignBookmark.findMany({
          where: { creatorId: uid, campaignId: { in: ids } },
          select: { campaignId: true },
        }),
      ])
    : [[], [], [], []];
  const countOf = new Map(counts.map((c) => [c.campaignId, c._count._all]));
  const featuredSet = new Set(featured.map((f) => f.campaignId));
  const memberOf = new Map(memberships.map((m) => [m.campaignId, m.status]));
  const pendingSet = new Set(pending.map((a) => a.campaignId));
  const invitedSet = new Set(invited.map((i) => i.campaignId));
  const savedSet = new Set(bookmarks.map((b) => b.campaignId));
  const funding = new Map(
    await Promise.all(
      campaigns.map(
        async (c) => [c.id, await gate.getStatus(c.id, c.requestedRewardBudgetMinor)] as const,
      ),
    ),
  );
  const byId = new Map(campaigns.map((c) => [c.id, c]));

  return ids.flatMap((id) => {
    const c = byId.get(id);
    if (!c) return [];
    const memberCount = countOf.get(id) ?? 0;
    const { joinStatus, joinBlocker } = joinStatusFor(
      toFacts(c),
      viewer,
      {
        membership: memberOf.get(id) ?? null,
        pendingApplication: pendingSet.has(id),
        assignedInvitation: invitedSet.has(id),
      },
      memberCount,
      now,
    );
    const f = funding.get(id);
    const card: CampaignCardDto = {
      id: c.id,
      slug: c.slug,
      title: c.title,
      shortDescription: c.shortDescription,
      thumbnailFileId: c.thumbnailFileId,
      brand: c.brand
        ? {
            id: c.brand.id,
            name: c.brand.name,
            logoUrl: c.brand.logoUrl,
            verified: !!c.brand.verifiedAt,
          }
        : { id: null, name: c.organization.name, logoUrl: null, verified: false },
      category: c.category ? { slug: c.category.slug, name: c.category.name } : null,
      contentType: c.contentType,
      rewardModel: c.rewardModel,
      rewardRate: {
        ratePerThousandViewsMinor:
          c.rewardModel === 'CPM' ? moneyField(c.rewardRules, 'ratePerThousandViewsMinor') : null,
        amountPerPostMinor:
          c.rewardModel === 'FIXED_PER_POST'
            ? moneyField(c.rewardRules, 'amountPerPostMinor')
            : null,
        cycleAmountMinor:
          c.rewardModel === 'RETAINER' ? moneyField(c.rewardRules, 'cycleAmountMinor') : null,
        maximumPerSubmissionMinor:
          c.rewardModel === 'CPM' ? moneyField(c.rewardRules, 'maximumPerSubmissionMinor') : null,
        minimumEligibleViews:
          c.rewardModel === 'CPM' ? intField(c.rewardRules, 'minimumEligibleViews') : null,
      },
      platforms: c.platforms.map((p) => p.platform),
      currency: c.currency,
      requestedBudgetMinor: c.requestedRewardBudgetMinor?.toString() ?? null,
      funding:
        f?.status === 'simulated_funded'
          ? {
              status: 'simulated_funded',
              simulated: true,
              label: SIMULATED_FUNDING_LABEL,
              simulatedAmountMinor: f.simulatedAmountMinor.toString(),
            }
          : { status: 'not_funded', simulated: false },
      visibility: c.visibility,
      status: c.status,
      startsAt: c.startsAt ? iso(c.startsAt) : null,
      endsAt: c.endsAt ? iso(c.endsAt) : null,
      createdAt: iso(c.createdAt),
      memberCount,
      maxCreators: c.maxCreators,
      featured: featuredSet.has(id),
      saved: savedSet.has(id),
      joinStatus,
      joinBlocker,
      stats: {
        rewardedMinor: null,
        remainingBudgetMinor: null,
        views: null,
        availability: PHASE3_AVAILABILITY,
      },
    };
    return [card];
  });
}
