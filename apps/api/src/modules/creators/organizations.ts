import { brandFeedRows, PLATFORM_TEAM_NAME } from '../../lib/actors';
import type { Request } from 'express';
import type { BrandDto, createBrandSchema, updateBrandSchema } from '@clipx/contracts';
import type { Prisma, Tx } from '@clipx/database';
import type { z } from 'zod';
import type { AppContext } from '../../context';
import { audit } from '../../lib/audit';
import { AppError, iso } from '../../lib/http';
import type { OrgAccess } from '../../lib/org-access';
import { slugify } from '../organizations/service';
import { assertUsableFile, diff, invalidCursor, pageOf } from './shared';

// ───────────── Brands (MS §34, REQ-34.03) ─────────────

type BrandRow = {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description: string | null;
  websiteUrl: string | null;
  logoFileId: string | null;
  verifiedAt: Date | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
};

export function toBrandDto(b: BrandRow): BrandDto {
  return {
    id: b.id,
    organizationId: b.organizationId,
    name: b.name,
    slug: b.slug,
    description: b.description,
    websiteUrl: b.websiteUrl,
    logoFileId: b.logoFileId,
    verified: !!b.verifiedAt,
    archived: !!b.archivedAt,
    archivedAt: b.archivedAt ? iso(b.archivedAt) : null,
    createdAt: iso(b.createdAt),
    updatedAt: iso(b.updatedAt),
    version: b.version,
  };
}

export const brandSlugTaken = () =>
  new AppError('CONFLICT', 'Another brand in this organization already uses this URL name.', {
    fields: { slug: 'Already used in this organization' },
  });

export async function createBrand(
  tx: Tx,
  req: Request,
  organizationId: string,
  input: z.infer<typeof createBrandSchema>,
): Promise<BrandDto> {
  // Names without Latin letters or digits slugify to nothing: fall back to "brand".
  const slug = input.slug ?? (/[a-z0-9]/i.test(input.name) ? slugify(input.name) : 'brand');
  const taken = await tx.organizationBrand.findUnique({
    where: { organizationId_slug: { organizationId, slug } },
    select: { id: true },
  });
  if (taken) throw brandSlugTaken();
  if (input.logoFileId) {
    await assertUsableFile(tx, input.logoFileId, { organizationId }, 'brand_logo', 'logoFileId');
  }
  const brand = await tx.organizationBrand.create({
    data: {
      organizationId,
      name: input.name,
      slug,
      description: input.description ?? null,
      websiteUrl: input.websiteUrl ?? null,
      logoFileId: input.logoFileId ?? null,
    },
  });
  await audit(tx, req, {
    action: 'organization.brand_created',
    entityType: 'organization_brand',
    entityId: brand.id,
    organizationId,
    after: {
      name: brand.name,
      slug: brand.slug,
      description: brand.description,
      websiteUrl: brand.websiteUrl,
      logoFileId: brand.logoFileId,
    },
  });
  return toBrandDto(brand);
}

export async function updateBrand(
  ctx: AppContext,
  req: Request,
  organizationId: string,
  brandId: string,
  input: z.infer<typeof updateBrandSchema>,
  expectedVersion: number,
): Promise<BrandDto> {
  const conflict = (currentVersion: number) =>
    new AppError('VERSION_CONFLICT', undefined, { currentVersion });
  return ctx.db.$transaction(async (tx) => {
    const brand = await tx.organizationBrand.findFirst({ where: { id: brandId, organizationId } });
    if (!brand) throw new AppError('NOT_FOUND');
    // F13: a stale editor never overwrites a newer save (checked again in the guarded UPDATE).
    if (brand.version !== expectedVersion) throw conflict(brand.version);
    if (input.logoFileId) {
      await assertUsableFile(tx, input.logoFileId, { organizationId }, 'brand_logo', 'logoFileId');
    }
    const { archived, ...fields } = input;
    const next: Record<string, unknown> = { ...fields };
    if (archived !== undefined) {
      next.archivedAt = archived ? (brand.archivedAt ?? new Date()).toISOString() : null;
    }
    const current = { ...brand, archivedAt: brand.archivedAt?.toISOString() ?? null };
    const { before, after } = diff(current, next);
    if (Object.keys(after).length === 0) return toBrandDto(brand);
    const data: Prisma.OrganizationBrandUpdateInput = {
      ...(after as Prisma.OrganizationBrandUpdateInput),
      ...('archivedAt' in after
        ? { archivedAt: after.archivedAt ? new Date(after.archivedAt as string) : null }
        : {}),
      version: { increment: 1 },
    };
    const guarded = await tx.organizationBrand.updateMany({
      where: { id: brand.id, version: expectedVersion },
      data: data as Prisma.OrganizationBrandUpdateManyMutationInput,
    });
    if (guarded.count !== 1) {
      const now = await tx.organizationBrand.findUniqueOrThrow({ where: { id: brand.id } });
      throw conflict(now.version);
    }
    const updated = await tx.organizationBrand.findUniqueOrThrow({ where: { id: brand.id } });
    await audit(tx, req, {
      action:
        'archivedAt' in after
          ? after.archivedAt
            ? 'organization.brand_archived'
            : 'organization.brand_restored'
          : 'organization.brand_updated',
      entityType: 'organization_brand',
      entityId: brand.id,
      organizationId,
      before: before as never,
      after: after as never,
    });
    return toBrandDto(updated);
  });
}

// ───────────── Activity feed (MS §34 /organizations/:id/activity) ─────────────

/**
 * Audit rows of this organization, newest first. Snapshots (before/after/metadata) only for
 * the organization's own owners/admins (members holding org:update); IP and user agent never.
 * A delegated agency sees campaign work only (D-031), never member or settings events.
 * Actor names and snapshot contents follow lib/actors.ts brandFeedRows (never a creator's
 * private account name, never a platform staff member's user id).
 */
export async function listActivity(
  ctx: AppContext,
  access: OrgAccess,
  limit: number,
  cursor: string | undefined,
) {
  const showSnapshots = access.via === 'member' && access.permissions.has('org:update');
  const where: Prisma.AuditLogWhereInput = {
    organizationId: access.organizationId,
    ...(access.via === 'agency'
      ? { OR: [{ entityType: { startsWith: 'campaign' } }, { entityType: 'application' }] }
      : {}),
  };
  if (cursor && !(await ctx.db.auditLog.findFirst({ where: { ...where, id: cursor } }))) {
    throw invalidCursor();
  }
  const rows = await ctx.db.auditLog.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const { page, meta } = pageOf(rows, limit);
  // D-032 F2/F3, D-036 R-2/P-4: staff as "Platform team", creators by public profile name.
  // Snapshots never carry a staff user id: metadata.initiatedByUserId (P-6) is returned as
  // metadata.initiatedBy, resolved by the same rules.
  const viewOf = await brandFeedRows(ctx.db, access.organizationId, page, {
    snapshots: showSnapshots,
  });
  return {
    items: page.map((r) => {
      const view = viewOf(r);
      const a = view.actor;
      return {
        id: r.id,
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        actorType: r.actorType,
        actor:
          a.kind === 'none'
            ? null
            : a.kind === 'staff'
              ? { userId: null, displayName: PLATFORM_TEAM_NAME }
              : { userId: a.userId, displayName: a.displayName },
        createdAt: iso(r.createdAt),
        ...(showSnapshots
          ? { before: view.before, after: view.after, metadata: view.metadata }
          : {}),
      };
    }),
    meta,
  };
}

// ───────────── Saved creator lists (MS §44 brand growth) ─────────────

const MAX_LISTS_PER_ORG = 100;
const MAX_ITEMS_PER_LIST = 1000;

/**
 * Creators an organization may see in its lists: public profiles, or creators who are or were
 * members of one of the organization's campaigns. Others (private, unrelated) are invisible.
 */
async function visibleCreators(
  db: AppContext['db'],
  organizationId: string,
  creatorIds: string[],
): Promise<Map<string, { handle: string | null; displayName: string | null }>> {
  if (creatorIds.length === 0) return new Map();
  const [profiles, members] = await Promise.all([
    db.creatorProfile.findMany({
      where: { userId: { in: creatorIds }, user: { status: 'active' } },
      select: {
        userId: true,
        handle: true,
        displayName: true,
        profilePublic: true,
        user: { select: { emailVerifiedAt: true } },
      },
    }),
    db.campaignMember.findMany({
      where: { creatorId: { in: creatorIds }, campaign: { organizationId } },
      distinct: ['creatorId'],
      select: { creatorId: true },
    }),
  ]);
  const memberSet = new Set(members.map((m) => m.creatorId));
  return new Map(
    profiles
      // Same "public" rule as GET /creators/:id/public-profile (verified, opted in).
      .filter((p) => (p.profilePublic && !!p.user.emailVerifiedAt) || memberSet.has(p.userId))
      .map((p) => [p.userId, { handle: p.handle, displayName: p.displayName }]),
  );
}

export async function creatorVisibleToOrg(
  db: AppContext['db'],
  organizationId: string,
  creatorId: string,
): Promise<boolean> {
  return (await visibleCreators(db, organizationId, [creatorId])).has(creatorId);
}

type ListRow = {
  id: string;
  organizationId: string;
  name: string;
  createdById: string;
  createdAt: Date;
  items: { creatorId: string; addedAt: Date }[];
};

export async function toListDtos(db: AppContext['db'], organizationId: string, lists: ListRow[]) {
  const visible = await visibleCreators(db, organizationId, [
    ...new Set(lists.flatMap((l) => l.items.map((i) => i.creatorId))),
  ]);
  return lists.map((l) => ({
    id: l.id,
    organizationId: l.organizationId,
    name: l.name,
    createdById: l.createdById,
    createdAt: iso(l.createdAt),
    itemCount: l.items.length,
    items: l.items.map((i) => {
      const v = visible.get(i.creatorId);
      // A creator who later made their profile private and never worked with the org is hidden.
      return {
        creatorId: i.creatorId,
        addedAt: iso(i.addedAt),
        visible: !!v,
        handle: v?.handle ?? null,
        displayName: v?.displayName ?? null,
      };
    }),
  }));
}

export const listInclude = {
  items: {
    orderBy: { addedAt: 'asc' },
    take: MAX_ITEMS_PER_LIST,
    select: { creatorId: true, addedAt: true },
  },
} satisfies Prisma.SavedCreatorListInclude;

export async function createList(
  ctx: AppContext,
  req: Request,
  organizationId: string,
  name: string,
) {
  return ctx.db.$transaction(async (tx) => {
    // Serialise list creation per organization so the name check and the cap hold under races.
    await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId}::uuid FOR UPDATE`;
    const [count, sameName] = await Promise.all([
      tx.savedCreatorList.count({ where: { organizationId } }),
      tx.savedCreatorList.findFirst({
        where: { organizationId, name: { equals: name, mode: 'insensitive' } },
        select: { id: true },
      }),
    ]);
    if (sameName) {
      throw new AppError('CONFLICT', 'A list with this name already exists.', {
        fields: { name: 'Already used' },
      });
    }
    if (count >= MAX_LISTS_PER_ORG) {
      throw new AppError(
        'CONFLICT',
        `An organization can keep at most ${MAX_LISTS_PER_ORG} lists.`,
      );
    }
    const list = await tx.savedCreatorList.create({
      data: { organizationId, name, createdById: req.auth!.userId },
      include: listInclude,
    });
    await audit(tx, req, {
      action: 'organization.creator_list_created',
      entityType: 'saved_creator_list',
      entityId: list.id,
      organizationId,
      after: { name },
    });
    return list;
  });
}

export async function deleteList(
  ctx: AppContext,
  req: Request,
  organizationId: string,
  listId: string,
) {
  await ctx.db.$transaction(async (tx) => {
    const list = await tx.savedCreatorList.findFirst({
      where: { id: listId, organizationId },
      include: { _count: { select: { items: true } } },
    });
    if (!list) throw new AppError('NOT_FOUND');
    await tx.savedCreatorList.delete({ where: { id: list.id } });
    await audit(tx, req, {
      action: 'organization.creator_list_deleted',
      entityType: 'saved_creator_list',
      entityId: list.id,
      organizationId,
      before: { name: list.name, itemCount: list._count.items },
    });
  });
}

export async function addListItem(
  ctx: AppContext,
  req: Request,
  organizationId: string,
  listId: string,
  creatorId: string,
): Promise<{ created: boolean }> {
  const list = await ctx.db.savedCreatorList.findFirst({ where: { id: listId, organizationId } });
  if (!list) throw new AppError('NOT_FOUND');
  // Private creators unrelated to this organization are indistinguishable from unknown ids.
  if (!(await creatorVisibleToOrg(ctx.db, organizationId, creatorId))) {
    throw new AppError('NOT_FOUND', 'No creator with a public profile or campaign history found.');
  }
  return ctx.db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM saved_creator_lists WHERE id = ${list.id}::uuid FOR UPDATE`;
    const exists = await tx.savedCreatorListItem.findUnique({
      where: { listId_creatorId: { listId: list.id, creatorId } },
    });
    if (exists) return { created: false };
    if (
      (await tx.savedCreatorListItem.count({ where: { listId: list.id } })) >= MAX_ITEMS_PER_LIST
    ) {
      throw new AppError('CONFLICT', `A list can hold at most ${MAX_ITEMS_PER_LIST} creators.`);
    }
    await tx.savedCreatorListItem.create({ data: { listId: list.id, creatorId } });
    await audit(tx, req, {
      action: 'organization.creator_list_item_added',
      entityType: 'saved_creator_list',
      entityId: list.id,
      organizationId,
      metadata: { creatorId },
    });
    return { created: true };
  });
}

export async function removeListItem(
  ctx: AppContext,
  req: Request,
  organizationId: string,
  listId: string,
  creatorId: string,
): Promise<void> {
  await ctx.db.$transaction(async (tx) => {
    const list = await tx.savedCreatorList.findFirst({ where: { id: listId, organizationId } });
    if (!list) throw new AppError('NOT_FOUND');
    const r = await tx.savedCreatorListItem.deleteMany({ where: { listId: list.id, creatorId } });
    if (r.count === 0) throw new AppError('NOT_FOUND');
    await audit(tx, req, {
      action: 'organization.creator_list_item_removed',
      entityType: 'saved_creator_list',
      entityId: list.id,
      organizationId,
      metadata: { creatorId },
    });
  });
}
