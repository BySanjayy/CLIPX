import { hasOrgAffiliation } from '../../lib/org-access';
import type { Request } from 'express';
import type { z } from 'zod';
import {
  PUBLIC_LISTED_STATUSES,
  type CategoryDto,
  type FeaturedPlacementDto,
  type categoryCreateSchema,
  type categoryUpdateSchema,
  type featuredPlacementCreateSchema,
} from '@clipx/contracts';
import type { CampaignCategoryModel, Prisma } from '@clipx/database';
import type { AppContext } from '../../context';
import { audit } from '../../lib/audit';
import { AppError, iso } from '../../lib/http';
import { campaignSummary, isUniqueViolation, summaryInclude } from './shared';

// ───────────── Featured placements (admin-curated, unpaid; MS §44, D-019 recent auth) ─────────────

const placementInclude = { campaign: { include: summaryInclude } } as const;
type PlacementRow = Prisma.FeaturedPlacementGetPayload<{ include: typeof placementInclude }>;

function placementDto(p: PlacementRow, now = new Date()): FeaturedPlacementDto {
  return {
    id: p.id,
    campaign: campaignSummary(p.campaign),
    sortOrder: p.sortOrder,
    startsAt: iso(p.startsAt),
    endsAt: p.endsAt ? iso(p.endsAt) : null,
    isPaid: false,
    live: !p.removedAt && p.startsAt <= now && (!p.endsAt || p.endsAt > now),
    createdAt: iso(p.createdAt),
    removedAt: p.removedAt ? iso(p.removedAt) : null,
  };
}

export async function listFeatured(ctx: AppContext, include: 'live' | 'all') {
  const rows = await ctx.db.featuredPlacement.findMany({
    where: include === 'live' ? { removedAt: null } : {},
    include: placementInclude,
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }, { id: 'asc' }],
    take: 500,
  });
  const now = new Date();
  return rows.map((r) => placementDto(r, now));
}

export async function createFeatured(
  ctx: AppContext,
  req: Request,
  input: z.infer<typeof featuredPlacementCreateSchema>,
): Promise<FeaturedPlacementDto> {
  if (input.isPaid) {
    throw new AppError(
      'FEATURE_DISABLED',
      'Paid placements are not available. Featured placements are admin-curated and unpaid.',
      { flag: 'placements.paid' },
    );
  }
  const campaign = await ctx.db.campaign.findFirst({
    where: { id: input.campaignId, deletedAt: null },
  });
  if (!campaign) throw new AppError('NOT_FOUND');
  if (campaign.visibility === 'PRIVATE') {
    throw new AppError('VALIDATION_FAILED', 'Private campaigns cannot be featured.', {
      fields: { campaignId: 'Private campaign' },
    });
  }
  if (!PUBLIC_LISTED_STATUSES.includes(campaign.status)) {
    throw new AppError('CAMPAIGN_NOT_ACTIVE', 'Only active campaigns can be featured.');
  }
  // Conflict of interest (as D-026 for approvals): no featuring of your own organization's campaign.
  if (await hasOrgAffiliation(ctx.db, req.auth!.userId, campaign.organizationId)) {
    throw new AppError(
      'PERMISSION_DENIED',
      'You cannot feature a campaign of an organization you belong to.',
    );
  }
  const startsAt = input.startsAt ? new Date(input.startsAt) : new Date();
  const endsAt = input.endsAt ? new Date(input.endsAt) : null;
  if (endsAt && (endsAt <= startsAt || endsAt <= new Date())) {
    throw new AppError('VALIDATION_FAILED', undefined, {
      fields: { endsAt: 'Must be in the future and after startsAt' },
    });
  }
  return ctx.db.$transaction(async (tx) => {
    let created: PlacementRow;
    try {
      created = await tx.featuredPlacement.create({
        data: {
          campaignId: campaign.id,
          sortOrder: input.sortOrder,
          startsAt,
          endsAt,
          isPaid: false,
          createdById: req.auth!.userId,
        },
        include: placementInclude,
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw new AppError('CONFLICT', 'This campaign already has a featured placement.');
      }
      throw e;
    }
    await audit(tx, req, {
      action: 'featured_placement.created',
      entityType: 'featured_placement',
      entityId: created.id,
      organizationId: campaign.organizationId,
      actorType: 'admin',
      after: {
        campaignId: campaign.id,
        sortOrder: input.sortOrder,
        startsAt: iso(startsAt),
        endsAt: endsAt ? iso(endsAt) : null,
        isPaid: false,
      },
      metadata: { reason: input.reason },
    });
    return placementDto(created);
  });
}

export async function removeFeatured(
  ctx: AppContext,
  req: Request,
  id: string,
  reason: string,
): Promise<FeaturedPlacementDto> {
  const existing = await ctx.db.featuredPlacement.findUnique({
    where: { id },
    include: placementInclude,
  });
  if (!existing) throw new AppError('NOT_FOUND');
  return ctx.db.$transaction(async (tx) => {
    const r = await tx.featuredPlacement.updateMany({
      where: { id, removedAt: null },
      data: { removedAt: new Date() },
    });
    if (r.count !== 1) throw new AppError('CONFLICT', 'This placement was already removed.');
    await audit(tx, req, {
      action: 'featured_placement.removed',
      entityType: 'featured_placement',
      entityId: id,
      organizationId: existing.campaign.organizationId,
      actorType: 'admin',
      before: { campaignId: existing.campaignId, removedAt: null },
      after: { campaignId: existing.campaignId, removed: true },
      metadata: { reason },
    });
    return placementDto(
      await tx.featuredPlacement.findUniqueOrThrow({ where: { id }, include: placementInclude }),
    );
  });
}

// ───────────── Categories (MS §10.2 defaults are seeded; admin-configurable) ─────────────

export const categoryDto = (c: CampaignCategoryModel): CategoryDto => ({
  id: c.id,
  slug: c.slug,
  name: c.name,
  sortOrder: c.sortOrder,
  isActive: c.isActive,
});

export async function listCategories(ctx: AppContext, activeOnly: boolean) {
  const rows = await ctx.db.campaignCategory.findMany({
    where: activeOnly ? { isActive: true } : {},
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
    take: 500,
  });
  return rows.map(categoryDto);
}

export async function createCategory(
  ctx: AppContext,
  req: Request,
  input: z.infer<typeof categoryCreateSchema>,
): Promise<CategoryDto> {
  const { reason, ...data } = input;
  return ctx.db.$transaction(async (tx) => {
    let created: CampaignCategoryModel;
    try {
      created = await tx.campaignCategory.create({ data });
    } catch (e) {
      if (isUniqueViolation(e)) throw new AppError('CONFLICT', 'A category with this slug exists.');
      throw e;
    }
    await audit(tx, req, {
      action: 'campaign_category.created',
      entityType: 'campaign_category',
      entityId: created.id,
      actorType: 'admin',
      after: categoryDto(created) as unknown as Prisma.InputJsonObject,
      metadata: { reason },
    });
    return categoryDto(created);
  });
}

export async function updateCategory(
  ctx: AppContext,
  req: Request,
  id: string,
  input: z.infer<typeof categoryUpdateSchema>,
): Promise<CategoryDto> {
  const before = await ctx.db.campaignCategory.findUnique({ where: { id } });
  if (!before) throw new AppError('NOT_FOUND');
  const { reason, ...data } = input;
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.campaignCategory.update({ where: { id }, data });
    await audit(tx, req, {
      action: 'campaign_category.updated',
      entityType: 'campaign_category',
      entityId: id,
      actorType: 'admin',
      before: categoryDto(before) as unknown as Prisma.InputJsonObject,
      after: categoryDto(updated) as unknown as Prisma.InputJsonObject,
      metadata: { reason },
    });
    return categoryDto(updated);
  });
}
