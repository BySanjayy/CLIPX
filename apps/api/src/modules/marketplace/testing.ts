/**
 * Integration-test fixtures for the marketplace (not imported by application code).
 * Campaigns are created directly in PostgreSQL so these tests do not depend on the
 * campaign builder endpoints; a published campaign gets a frozen rule version, as
 * publishing would create one (BR-208).
 */
import {
  CAMPAIGN_TRANSITIONS,
  type CampaignStatus,
  type CampaignVisibility,
  type ContentType,
  type Platform,
  type RewardModel,
} from '@clipx/contracts';
import type { Prisma } from '@clipx/database';
import type { ApiHarness, TestClient } from '../../test-helpers';

let seq = 0;
const unique = () => `${Date.now().toString(36)}${(++seq).toString(36)}`;

export interface Actor {
  client: TestClient;
  userId: string;
  email: string;
}

export interface BrandActor extends Actor {
  orgId: string;
}

export async function brand(h: ApiHarness, name = 'Brand'): Promise<BrandActor> {
  const email = `brand-${unique()}@example.com`;
  const client = await h.registerVerifiedUser(email, {
    intent: 'brand',
    organizationName: `${name} ${unique()}`,
  });
  const userId = await h.userId(email);
  const m = await h.db.organizationMember.findFirstOrThrow({ where: { userId } });
  return { client, userId, email, orgId: m.organizationId };
}

/** Add another member with the given org role (e.g. brand_analyst) to an organization. */
export async function orgMember(h: ApiHarness, orgId: string, role: string): Promise<Actor> {
  const email = `member-${unique()}@example.com`;
  const client = await h.registerVerifiedUser(email, {
    intent: 'brand',
    organizationName: `Own org ${unique()}`,
  });
  const userId = await h.userId(email);
  const r = await h.db.role.findUniqueOrThrow({ where: { key: role } });
  await h.db.organizationMember.create({ data: { organizationId: orgId, userId, roleId: r.id } });
  return { client, userId, email };
}

export interface CreatorOpts {
  handle?: string;
  country?: string;
  languages?: string[];
}

export async function creator(h: ApiHarness, opts: CreatorOpts = {}): Promise<Actor> {
  const email = `creator-${unique()}@example.com`;
  const client = await h.registerVerifiedUser(email);
  const userId = await h.userId(email);
  if (opts.handle || opts.languages) {
    await h.db.creatorProfile.update({
      where: { userId },
      data: {
        ...(opts.handle ? { handle: opts.handle } : {}),
        ...(opts.languages ? { languages: opts.languages } : {}),
      },
    });
  }
  if (opts.country) {
    await h.db.userProfile.update({ where: { userId }, data: { countryCode: opts.country } });
  }
  return { client, userId, email };
}

/** Simulated connection row (D-023): platform + status only. */
export async function connect(h: ApiHarness, userId: string, platform: Platform = 'YOUTUBE') {
  await h.db.sandboxPlatformConnection.createMany({
    data: [{ creatorId: userId, platform, appEnv: 'test' }],
    skipDuplicates: true,
  });
}

export interface CampaignOpts {
  title?: string;
  shortDescription?: string | null;
  status?: CampaignStatus;
  visibility?: CampaignVisibility;
  contentType?: ContentType;
  rewardModel?: RewardModel;
  rewardRules?: Record<string, unknown>;
  budget?: bigint | null;
  categoryId?: string | null;
  platforms?: Platform[];
  createdAt?: Date;
  startsAt?: Date | null;
  endsAt?: Date | null;
  submissionDeadlineAt?: Date | null;
  maxCreators?: number | null;
  applicationQuestions?: string[];
  requirements?: {
    geoCountries?: string[];
    languages?: string[];
    minFollowers?: number | null;
    accountEligibility?: string | null;
  };
  /** Default: published states get a frozen rule version. */
  ruleVersion?: boolean;
}

export async function makeCampaign(
  h: ApiHarness,
  owner: { orgId: string; userId: string },
  o: CampaignOpts = {},
) {
  const status = o.status ?? 'ACTIVE';
  const visibility = o.visibility ?? 'PUBLIC';
  const rewardModel = o.rewardModel ?? 'CPM';
  const contentType = o.contentType ?? 'CLIPPING';
  const rewardRules =
    o.rewardRules ?? (rewardModel === 'CPM' ? { ratePerThousandViewsMinor: '10000' } : {});
  const c = await h.db.campaign.create({
    data: {
      organizationId: owner.orgId,
      createdById: owner.userId,
      title: o.title ?? `Campaign ${unique()}`,
      slug: `mk-${unique()}`,
      shortDescription: o.shortDescription ?? null,
      status,
      visibility,
      contentType,
      rewardModel,
      rewardRules: rewardRules as object,
      requestedRewardBudgetMinor: o.budget === undefined ? 500_000n : o.budget,
      categoryId: o.categoryId ?? null,
      startsAt: o.startsAt ?? null,
      endsAt: o.endsAt ?? null,
      submissionDeadlineAt: o.submissionDeadlineAt ?? null,
      maxCreators: o.maxCreators ?? null,
      applicationQuestions: o.applicationQuestions ?? [],
      ...(o.createdAt ? { createdAt: o.createdAt } : {}),
      platforms: { create: (o.platforms ?? ['YOUTUBE']).map((platform) => ({ platform })) },
      ...(o.requirements
        ? {
            requirements: {
              create: {
                geoCountries: o.requirements.geoCountries ?? [],
                languages: o.requirements.languages ?? [],
                minFollowers: o.requirements.minFollowers ?? null,
                accountEligibility: o.requirements.accountEligibility ?? null,
              },
            },
          }
        : {}),
    },
  });
  if (o.ruleVersion === false || status === 'DRAFT') return c;
  const v = await h.db.campaignRuleVersion.create({
    data: {
      campaignId: c.id,
      versionNumber: 1,
      rewardModel,
      contentType,
      visibility,
      snapshot: { rewardRules: rewardRules as object, platforms: o.platforms ?? ['YOUTUBE'] },
      createdById: owner.userId,
    },
  });
  return h.db.campaign.update({ where: { id: c.id }, data: { activeRuleVersionId: v.id } });
}

/** Shortest path of valid transitions (CAMPAIGN_TRANSITIONS) from `from` to `to`, excluding `from`. */
function transitionPath(from: CampaignStatus, to: CampaignStatus): CampaignStatus[] {
  if (from === to) return [];
  const prev = new Map<CampaignStatus, CampaignStatus>();
  const queue: CampaignStatus[] = [from];
  while (queue.length > 0) {
    const s = queue.shift()!;
    for (const next of CAMPAIGN_TRANSITIONS[s]) {
      if (next === from || prev.has(next)) continue;
      prev.set(next, s);
      if (next === to) {
        const path: CampaignStatus[] = [to];
        for (let p = s; p !== from; p = prev.get(p)!) path.unshift(p);
        return path;
      }
      queue.push(next);
    }
  }
  throw new Error(`No valid path from ${from} to ${to} (STATE_MACHINES §1).`);
}

/**
 * Moves an existing campaign to `to` through valid transitions only, one UPDATE per step (the
 * campaigns_status_transition trigger refuses any jump), for lifecycle steps a test does not
 * exercise. `data` is written with the last step; entering SUSPENDED records the prior state as
 * the suspend action does. A state with no path from the current one (e.g. back to DRAFT from a
 * live state) throws: create the row in that state instead (makeCampaign).
 */
export async function walkCampaignTo(
  h: ApiHarness,
  id: string,
  to: CampaignStatus,
  data: Prisma.CampaignUncheckedUpdateInput = {},
) {
  const { status } = await h.db.campaign.findUniqueOrThrow({
    where: { id },
    select: { status: true },
  });
  const path = transitionPath(status, to);
  return h.db.$transaction(async (tx) => {
    let prev: CampaignStatus = status;
    let row = await tx.campaign.findUniqueOrThrow({ where: { id } });
    if (path.length === 0 && Object.keys(data).length > 0) {
      row = await tx.campaign.update({ where: { id }, data });
    }
    for (const [i, step] of path.entries()) {
      row = await tx.campaign.update({
        where: { id },
        data: {
          ...(i === path.length - 1 ? data : {}),
          status: step,
          ...(step === 'SUSPENDED' ? { statusBeforeSuspension: prev } : {}),
        },
      });
      prev = step;
    }
    return row;
  });
}

export async function category(h: ApiHarness, slug: string, isActive = true) {
  return h.db.campaignCategory.upsert({
    where: { slug },
    create: { slug, name: slug[0]!.toUpperCase() + slug.slice(1), isActive },
    update: { isActive },
  });
}
