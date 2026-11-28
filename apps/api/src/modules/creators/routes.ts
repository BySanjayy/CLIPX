import { Router, type RequestHandler } from 'express';
import {
  activityQuerySchema,
  addCreatorListItemSchema,
  agencyCampaignsQuerySchema,
  agencyClientsQuerySchema,
  brandListQuerySchema,
  CAMPAIGN_STATUSES,
  clientInvitationSchema,
  completeOnboardingStepSchema,
  createBrandSchema,
  createCreatorListSchema,
  orgDashboardQuerySchema,
  updateBrandSchema,
  updateCreatorPreferencesSchema,
  updateCreatorProfileSchema,
} from '@clipx/contracts';
import { z } from 'zod';
import type { AppContext } from '../../context';
import { AppError, parse, requireIfMatch, send } from '../../lib/http';
import { withIdempotency } from '../../lib/idempotency';
import { requireOrgAccess } from '../../lib/org-access';
import { budgetVisibleTo } from '../campaigns/dto';
import { requireAuth, requireVerifiedEmail } from '../../middleware/auth';
import * as agencies from './agencies';
import { creatorDashboard, recommendations } from './dashboard';
import * as orgs from './organizations';
import * as profile from './profile';
import { PHASE3, isUniqueViolation, requireCreator } from './shared';
import { brandDashboard, campaignAnalytics, campaignScope } from './stats';

const idParam = z.object({ id: z.uuid() });
const brandParam = z.object({ id: z.uuid(), brandId: z.uuid() });
const listParam = z.object({ id: z.uuid(), listId: z.uuid() });
const listItemParam = z.object({ id: z.uuid(), listId: z.uuid(), creatorId: z.uuid() });
const recommendationQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

/** Phase 3 endpoints exist as explicit "not available yet" contracts (MS §32). */
const phase3Disabled: RequestHandler = (_req, _res, next) =>
  next(
    new AppError(
      'FEATURE_DISABLED',
      'This becomes available with content tracking and rewards (Phase 3).',
      { availability: PHASE3 },
    ),
  );

/** /api/v1/creators (MS §32). /me routes are the creator's own workspace. */
export function creatorRoutes(ctx: AppContext): Router {
  const r = Router();

  const me = Router();
  me.use(requireAuth, requireCreator);

  me.get('/', async (req, res) => {
    send(req, res, 200, await profile.loadCreatorProfile(ctx, req.auth!.userId));
  });
  me.patch('/', async (req, res) => {
    const input = parse(updateCreatorProfileSchema, req.body);
    send(req, res, 200, await profile.updateCreatorProfile(ctx, req, input));
  });

  me.get('/preferences', async (req, res) => {
    send(req, res, 200, await profile.getPreferences(ctx, req.auth!.userId));
  });
  me.patch('/preferences', async (req, res) => {
    const input = parse(updateCreatorPreferencesSchema, req.body);
    send(req, res, 200, await profile.updatePreferences(ctx, req, input));
  });

  me.get('/onboarding', async (req, res) => {
    send(req, res, 200, await profile.onboardingState(ctx, req.auth!.userId));
  });
  me.post('/onboarding/complete-step', async (req, res) => {
    const { step, data } = parse(completeOnboardingStepSchema, req.body);
    send(req, res, 200, await profile.completeOnboardingStep(ctx, req, step, data));
  });
  me.post('/onboarding/finish', async (req, res) => {
    send(req, res, 200, await profile.finishOnboarding(ctx, req));
  });

  me.get('/dashboard', async (req, res) => {
    send(req, res, 200, await creatorDashboard(ctx, req.auth!.userId));
  });
  me.get('/recommendations', async (req, res) => {
    const { limit } = parse(recommendationQuery, req.query);
    send(req, res, 200, await recommendations(ctx, req.auth!.userId, limit));
  });
  me.get('/analytics', phase3Disabled);
  me.get('/earnings', phase3Disabled);
  me.get('/submissions', phase3Disabled);

  r.use('/me', me);

  /** Public (guests included): only opted-in profiles, never private data. */
  r.get('/:id/public-profile', async (req, res) => {
    const { id } = parse(idParam, req.params);
    send(req, res, 200, await profile.publicProfile(ctx, id));
  });

  return r;
}

/**
 * /api/v1/organizations extras (MS §34). The Phase 1 router owns /, /:id, members and
 * invitations. All access goes through requireOrgAccess: 404 to outsiders, 403 to members
 * without the permission; delegated agencies get campaign-work permissions only (D-031).
 */
export function organizationExtrasRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth);

  // ── Campaigns of this organization, drafts included (brand campaign list) ──
  r.get('/:id/campaigns', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const q = parse(
      z.strictObject({
        status: z.enum(CAMPAIGN_STATUSES).optional(),
        brandId: z.uuid().optional(),
        cursor: z.uuid().optional(),
        limit: z.coerce.number().int().min(1).max(100).default(25),
      }),
      req.query,
    );
    const access = await requireOrgAccess(ctx, req, id, 'campaign:read');
    const rows = await ctx.db.campaign.findMany({
      where: {
        organizationId: id,
        deletedAt: null,
        ...(q.status ? { status: q.status } : {}),
        ...(q.brandId ? { brandId: q.brandId } : {}),
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      include: {
        brand: { select: { name: true } },
        _count: { select: { members: { where: { status: 'ACTIVE' } } } },
      },
    });
    const page = rows.slice(0, q.limit);
    send(
      req,
      res,
      200,
      page.map((c) => ({
        id: c.id,
        slug: c.slug,
        title: c.title,
        status: c.status,
        visibility: c.visibility,
        rewardModel: c.rewardModel,
        brandName: c.brand?.name ?? null,
        // D-035: no budget figure for roles without budget access unless guests see it too.
        ...(budgetVisibleTo(access.permissions, c)
          ? {
              requestedRewardBudgetMinor: c.requestedRewardBudgetMinor?.toString() ?? null,
              budgetRestricted: false,
            }
          : { requestedRewardBudgetMinor: null, budgetRestricted: true }),
        startsAt: c.startsAt?.toISOString() ?? null,
        endsAt: c.endsAt?.toISOString() ?? null,
        activeMembers: c._count.members,
        updatedAt: c.updatedAt.toISOString(),
        version: c.version,
      })),
      { limit: q.limit, nextCursor: rows.length > q.limit ? page[page.length - 1]!.id : null },
    );
  });

  // ── Agency relationships where this org is the client ──
  r.get('/:id/agency-relationships', async (req, res) => {
    const { id } = parse(idParam, req.params);
    send(req, res, 200, await agencies.clientRelationships(ctx, req, id));
  });

  // ── Brands ──
  r.get('/:id/brands', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { includeArchived } = parse(brandListQuerySchema, req.query);
    await requireOrgAccess(ctx, req, id, 'org:read');
    const brands = await ctx.db.organizationBrand.findMany({
      where: { organizationId: id, ...(includeArchived === 'true' ? {} : { archivedAt: null }) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 500,
    });
    send(req, res, 200, brands.map(orgs.toBrandDto));
  });

  r.post('/:id/brands', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const input = parse(createBrandSchema, req.body);
    await requireOrgAccess(ctx, req, id, 'org:brands:manage');
    try {
      const result = await withIdempotency(ctx, req, async (tx) => ({
        status: 201,
        body: await orgs.createBrand(tx, req, id, input),
      }));
      if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
      send(req, res, result.status, result.body);
    } catch (e) {
      // Two concurrent creates with one slug: the unique index decides.
      if (isUniqueViolation(e)) throw orgs.brandSlugTaken();
      throw e;
    }
  });

  r.patch('/:id/brands/:brandId', async (req, res) => {
    const { id, brandId } = parse(brandParam, req.params);
    const input = parse(updateBrandSchema, req.body);
    // Authorization first: outsiders get 404 and members without the permission 403,
    // whatever headers they send.
    await requireOrgAccess(ctx, req, id, 'org:brands:manage');
    const expectedVersion = requireIfMatch(req);
    send(req, res, 200, await orgs.updateBrand(ctx, req, id, brandId, input, expectedVersion));
  });

  // ── Dashboard, analytics, activity (MS §14, §34) ──
  // D-035 (PERMISSIONS_MATRIX §4.1 organization_analytics:read): owners, admins, analysts and
  // agency owners/managers (analytics:read); not moderators or members.
  r.get('/:id/dashboard', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { brandId } = parse(orgDashboardQuerySchema, req.query);
    await requireOrgAccess(ctx, req, id, 'analytics:read');
    if (
      brandId &&
      !(await ctx.db.organizationBrand.findFirst({ where: { id: brandId, organizationId: id } }))
    ) {
      throw new AppError('NOT_FOUND');
    }
    send(req, res, 200, {
      organizationId: id,
      brandId: brandId ?? null,
      ...(await brandDashboard(ctx.db, campaignScope([id], brandId))),
    });
  });

  r.get('/:id/analytics', async (req, res) => {
    const { id } = parse(idParam, req.params);
    parse(z.strictObject({}), req.query);
    await requireOrgAccess(ctx, req, id, 'analytics:read');
    send(req, res, 200, {
      organizationId: id,
      ...(await campaignAnalytics(ctx.db, campaignScope([id]))),
    });
  });

  r.get('/:id/activity', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { limit, cursor } = parse(activityQuerySchema, req.query);
    const access = await requireOrgAccess(ctx, req, id, 'analytics:read');
    const { items, meta } = await orgs.listActivity(ctx, access, limit, cursor);
    send(req, res, 200, items, meta);
  });

  // ── Saved creator lists (read: campaign:read; manage: creators:lists:manage) ──
  r.get('/:id/creator-lists', async (req, res) => {
    const { id } = parse(idParam, req.params);
    await requireOrgAccess(ctx, req, id, 'campaign:read');
    // Summaries only; items come from GET /:id/creator-lists/:listId.
    const lists = await ctx.db.savedCreatorList.findMany({
      where: { organizationId: id },
      include: { _count: { select: { items: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    send(
      req,
      res,
      200,
      lists.map((l) => ({
        id: l.id,
        organizationId: l.organizationId,
        name: l.name,
        createdById: l.createdById,
        createdAt: l.createdAt.toISOString(),
        itemCount: l._count.items,
      })),
    );
  });

  r.post('/:id/creator-lists', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { name } = parse(createCreatorListSchema, req.body);
    await requireOrgAccess(ctx, req, id, 'creators:lists:manage');
    const list = await orgs.createList(ctx, req, id, name);
    send(req, res, 201, (await orgs.toListDtos(ctx.db, id, [list]))[0]);
  });

  r.get('/:id/creator-lists/:listId', async (req, res) => {
    const { id, listId } = parse(listParam, req.params);
    await requireOrgAccess(ctx, req, id, 'campaign:read');
    const list = await ctx.db.savedCreatorList.findFirst({
      where: { id: listId, organizationId: id },
      include: orgs.listInclude,
    });
    if (!list) throw new AppError('NOT_FOUND');
    send(req, res, 200, (await orgs.toListDtos(ctx.db, id, [list]))[0]);
  });

  r.delete('/:id/creator-lists/:listId', async (req, res) => {
    const { id, listId } = parse(listParam, req.params);
    await requireOrgAccess(ctx, req, id, 'creators:lists:manage');
    await orgs.deleteList(ctx, req, id, listId);
    res.status(204).end();
  });

  r.post('/:id/creator-lists/:listId/items', async (req, res) => {
    const { id, listId } = parse(listParam, req.params);
    const { creatorId } = parse(addCreatorListItemSchema, req.body);
    await requireOrgAccess(ctx, req, id, 'creators:lists:manage');
    const { created } = await orgs.addListItem(ctx, req, id, listId, creatorId);
    const list = await ctx.db.savedCreatorList.findFirstOrThrow({
      where: { id: listId },
      include: orgs.listInclude,
    });
    send(req, res, created ? 201 : 200, (await orgs.toListDtos(ctx.db, id, [list]))[0]);
  });

  r.delete('/:id/creator-lists/:listId/items/:creatorId', async (req, res) => {
    const { id, listId, creatorId } = parse(listItemParam, req.params);
    await requireOrgAccess(ctx, req, id, 'creators:lists:manage');
    await orgs.removeListItem(ctx, req, id, listId, creatorId);
    res.status(204).end();
  });

  return r;
}

/** /api/v1/agencies (MS §34, §44). The organization must be an agency. */
export function agencyRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth);

  r.get('/:id/clients', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const q = parse(agencyClientsQuerySchema, req.query);
    await agencies.requireAgency(ctx, req, id, 'org:read');
    const { items, meta } = await agencies.listClients(ctx, id, q);
    send(req, res, 200, items, meta);
  });

  /**
   * Agency fee tiers (REQ-44.02) are FEATURE_GATED until Phase 3 (criterion 31): members get
   * FEATURE_DISABLED, everyone else the usual 404. No tier, fee or commission value exists.
   */
  r.get('/:id/fee-tiers', async (req, _res) => {
    const { id } = parse(idParam, req.params);
    await agencies.requireAgency(ctx, req, id, 'org:read');
    throw new AppError('FEATURE_DISABLED', 'Agency fee tiers are not available yet.', {
      flag: 'agency.fee_tiers',
    });
  });

  r.post('/:id/client-invitations', requireVerifiedEmail, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { clientOrganizationSlug } = parse(clientInvitationSchema, req.body);
    await agencies.requireAgency(ctx, req, id, 'agency:clients:manage');
    const agency = await ctx.db.organization.findUniqueOrThrow({ where: { id } });
    try {
      const result = await withIdempotency(ctx, req, (tx) =>
        agencies.inviteClient(tx, req, agency, clientOrganizationSlug),
      );
      if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
      send(req, res, result.status, result.body);
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw new AppError('CONFLICT', 'This invitation changed at the same time. Try again.');
      }
      throw e;
    }
  });

  r.get('/:id/campaigns', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const q = parse(agencyCampaignsQuerySchema, req.query);
    agencies.requireDelegatingRole(await agencies.requireAgency(ctx, req, id, 'campaign:read'));
    const { items, meta } = await agencies.agencyCampaigns(ctx, id, q);
    send(req, res, 200, items, meta);
  });

  r.get('/:id/reports', async (req, res) => {
    const { id } = parse(idParam, req.params);
    parse(z.strictObject({}), req.query);
    agencies.requireDelegatingRole(await agencies.requireAgency(ctx, req, id, 'analytics:read'));
    send(req, res, 200, await agencies.agencyReports(ctx, id));
  });

  r.get('/:id/analytics', async (req, res) => {
    const { id } = parse(idParam, req.params);
    parse(z.strictObject({}), req.query);
    agencies.requireDelegatingRole(await agencies.requireAgency(ctx, req, id, 'analytics:read'));
    send(req, res, 200, await agencies.agencyAnalytics(ctx, id));
  });

  return r;
}

/** /api/v1/agency-relationships (agency_clients lifecycle: invited -> active|declined -> ended). */
export function agencyRelationshipRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth);

  r.get('/:id', async (req, res) => {
    const { id } = parse(idParam, req.params);
    send(req, res, 200, await agencies.getRelationship(ctx, req, id));
  });
  r.post('/:id/accept', requireVerifiedEmail, async (req, res) => {
    const { id } = parse(idParam, req.params);
    send(req, res, 200, await agencies.respondToRelationship(ctx, req, id, true));
  });
  r.post('/:id/decline', async (req, res) => {
    const { id } = parse(idParam, req.params);
    send(req, res, 200, await agencies.respondToRelationship(ctx, req, id, false));
  });
  r.post('/:id/end', async (req, res) => {
    const { id } = parse(idParam, req.params);
    send(req, res, 200, await agencies.endRelationship(ctx, req, id));
  });

  return r;
}
