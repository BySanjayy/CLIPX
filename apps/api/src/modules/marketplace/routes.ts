import { Router } from 'express';
import { z } from 'zod';
import {
  ENABLED_PLATFORMS,
  SIMULATED_CONNECTION_LABEL,
  applicationDecisionSchema,
  applicationListQuerySchema,
  categoryCreateSchema,
  categoryUpdateSchema,
  createApplicationSchema,
  createCampaignInvitationSchema,
  discoveryQuerySchema,
  featuredPlacementCreateSchema,
  featuredPlacementRemoveSchema,
  featuredPlacementListQuerySchema,
  invitationListQuerySchema,
  joinCampaignSchema,
  leaveCampaignSchema,
  membershipListQuerySchema,
  sandboxConnectionCreateSchema,
  simpleListQuerySchema,
  withdrawApplicationSchema,
  type Platform,
  type SandboxConnectionDto,
} from '@clipx/contracts';
import type { SandboxPlatformConnectionModel } from '@clipx/database';
import type { AppContext } from '../../context';
import { audit } from '../../lib/audit';
import { requireCapability } from '../../lib/capabilities';
import { AppError, iso, parse, send } from '../../lib/http';
import {
  requireAuth,
  requirePlatformPermission,
  requireRecentAuth,
  requireVerifiedEmail,
} from '../../middleware/auth';
import * as admin from './admin';
import * as applications from './applications';
import * as bookmarks from './bookmarks';
import { discover } from './discovery';
import * as invitations from './invitations';
import * as joining from './joining';
import { idParam, requireCreator } from './shared';

const campaignIdParam = z.object({ campaignId: z.uuid() });
const invitationParam = z.object({ id: z.uuid(), invitationId: z.uuid() });
const tokenParam = z.object({ token: z.string().min(16).max(200) });
const platformParam = z.object({ platform: z.string().max(20) });

// Routers below share URL prefixes with other modules' routers (app.ts mounts this one
// first), so middleware is attached per route — never with router-level `use`.

/** Mounted at /api/v1/campaigns before the campaign builder router. */
export function discoveryRoutes(ctx: AppContext): Router {
  const r = Router();

  r.get('/', async (req, res) => {
    const q = parse(discoveryQuerySchema, req.query);
    const { data, meta } = await discover(ctx, req, q);
    send(req, res, 200, data, meta);
  });

  r.post('/:id/join', requireVerifiedEmail, requireCreator, async (req, res) => {
    const { id } = parse(idParam, req.params);
    parse(joinCampaignSchema, req.body ?? {});
    send(req, res, 201, await joining.joinCampaign(ctx, req, id));
  });

  r.post('/:id/leave', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { reason } = parse(leaveCampaignSchema, req.body ?? {});
    send(req, res, 200, await joining.leaveCampaign(ctx, req, id, reason));
  });

  r.get('/:id/membership', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    send(req, res, 200, await joining.membershipStatus(ctx, req, id));
  });

  r.post('/:id/applications', requireVerifiedEmail, requireCreator, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const input = parse(createApplicationSchema, req.body);
    const result = await applications.createApplication(ctx, req, id, input);
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    send(req, res, result.status, result.body);
  });

  r.get('/:id/applications', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const q = parse(applicationListQuerySchema, req.query);
    const { data, meta } = await applications.listCampaignApplications(ctx, req, id, q);
    send(req, res, 200, data, meta);
  });

  r.post('/:id/invitations', requireVerifiedEmail, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const input = parse(createCampaignInvitationSchema, req.body);
    res.setHeader('Cache-Control', 'no-store'); // a LINK token is in the body
    send(req, res, 201, await invitations.createInvitation(ctx, req, id, input));
  });

  r.get('/:id/invitations', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const q = parse(invitationListQuerySchema, req.query);
    const { data, meta } = await invitations.listInvitations(ctx, req, id, q);
    send(req, res, 200, data, meta);
  });

  r.delete('/:id/invitations/:invitationId', requireAuth, async (req, res) => {
    const { id, invitationId } = parse(invitationParam, req.params);
    send(req, res, 200, await invitations.revokeInvitation(ctx, req, id, invitationId));
  });

  return r;
}

/** Mounted at /api/v1/applications. */
export function applicationRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth);

  r.get('/:id', async (req, res) => {
    const { id } = parse(idParam, req.params);
    send(req, res, 200, await applications.getApplication(ctx, req, id));
  });

  r.post('/:id/accept', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const input = parse(applicationDecisionSchema, req.body);
    send(req, res, 200, await applications.decideApplication(ctx, req, id, true, input));
  });

  r.post('/:id/decline', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const input = parse(applicationDecisionSchema, req.body);
    send(req, res, 200, await applications.decideApplication(ctx, req, id, false, input));
  });

  r.post('/:id/withdraw', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { expectedVersion } = parse(withdrawApplicationSchema, req.body ?? {});
    send(req, res, 200, await applications.withdrawApplication(ctx, req, id, expectedVersion));
  });

  return r;
}

/** Mounted at /api/v1/campaign-invitations. */
export function campaignInvitationRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth);

  r.post('/:token/accept', requireVerifiedEmail, requireCreator, async (req, res) => {
    const { token } = parse(tokenParam, req.params);
    send(req, res, 201, await joining.acceptInvitation(ctx, req, token));
  });

  r.post('/:token/decline', requireCreator, async (req, res) => {
    const { token } = parse(tokenParam, req.params);
    send(req, res, 200, await joining.declineInvitation(ctx, req, token));
  });

  return r;
}

/** Mounted at /api/v1/creators before the creator profile router (which owns /me). */
export function creatorBookmarkRoutes(ctx: AppContext): Router {
  const r = Router();

  r.get('/me/bookmarks', requireAuth, async (req, res) => {
    const q = parse(simpleListQuerySchema, req.query);
    const { data, meta } = await bookmarks.myBookmarks(ctx, req, q);
    send(req, res, 200, data, meta);
  });

  r.post('/me/bookmarks/:campaignId', requireCreator, async (req, res) => {
    const { campaignId } = parse(campaignIdParam, req.params);
    const { created, body } = await bookmarks.addBookmark(ctx, req, campaignId);
    send(req, res, created ? 201 : 200, body);
  });

  r.delete('/me/bookmarks/:campaignId', requireAuth, async (req, res) => {
    const { campaignId } = parse(campaignIdParam, req.params);
    await bookmarks.removeBookmark(ctx, req, campaignId);
    res.status(204).end();
  });

  r.get('/me/campaigns', requireAuth, async (req, res) => {
    const q = parse(membershipListQuerySchema, req.query);
    const { data, meta } = await bookmarks.myCampaigns(ctx, req, q);
    send(req, res, 200, data, meta);
  });

  r.get('/me/applications', requireAuth, async (req, res) => {
    const q = parse(applicationListQuerySchema, req.query);
    const { data, meta } = await applications.myApplications(ctx, req, q);
    send(req, res, 200, data, meta);
  });

  /** R-1: the caller's pending assigned private-campaign invitations (never LINK ones). */
  r.get('/me/invitations', requireAuth, async (req, res) => {
    const q = parse(simpleListQuerySchema, req.query);
    const { data, meta } = await invitations.myInvitations(ctx, req, q);
    send(req, res, 200, data, meta);
  });

  return r;
}

/** Mounted at /api/v1/campaign-categories (public). */
export function categoryRoutes(ctx: AppContext): Router {
  const r = Router();
  r.get('/', async (req, res) => {
    parse(z.strictObject({}), req.query);
    send(req, res, 200, await admin.listCategories(ctx, true));
  });
  return r;
}

/** Mounted at /api/v1/admin (after /admin/campaigns and /admin/support). */
export function adminMarketplaceRoutes(ctx: AppContext): Router {
  const r = Router();
  const featured = requirePlatformPermission('admin:featured:manage');
  const categories = requirePlatformPermission('admin:categories:manage');
  const recent = requireRecentAuth(ctx);

  r.get('/featured-placements', featured, async (req, res) => {
    const { include } = parse(featuredPlacementListQuerySchema, req.query);
    send(req, res, 200, await admin.listFeatured(ctx, include));
  });

  r.post('/featured-placements', featured, recent, async (req, res) => {
    const input = parse(featuredPlacementCreateSchema, req.body);
    send(req, res, 201, await admin.createFeatured(ctx, req, input));
  });

  r.delete('/featured-placements/:id', featured, recent, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { reason } = parse(featuredPlacementRemoveSchema, req.body ?? {});
    send(req, res, 200, await admin.removeFeatured(ctx, req, id, reason));
  });

  r.get('/categories', categories, async (req, res) => {
    parse(z.strictObject({}), req.query);
    send(req, res, 200, await admin.listCategories(ctx, false));
  });

  r.post('/categories', categories, recent, async (req, res) => {
    const input = parse(categoryCreateSchema, req.body);
    send(req, res, 201, await admin.createCategory(ctx, req, input));
  });

  r.patch('/categories/:id', categories, recent, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const input = parse(categoryUpdateSchema, req.body);
    send(req, res, 200, await admin.updateCategory(ctx, req, id, input));
  });

  return r;
}

// ───────────── Simulated platform connections (D-023; local/test only) ─────────────

function sandboxDto(c: SandboxPlatformConnectionModel): SandboxConnectionDto {
  return {
    platform: c.platform,
    status: 'simulated_connected',
    simulated: true,
    label: SIMULATED_CONNECTION_LABEL,
    createdAt: iso(c.createdAt),
  };
}

/**
 * Mounted at /api/v1/sandbox/platform-connections. 404 unless the env gate and the
 * `sandbox.platform_connections` flag are both on (the route "does not exist" otherwise).
 * Stores only platform + simulated status + app env: no handle, followers or views.
 */
export function sandboxConnectionRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(
    requireCapability(
      ctx,
      'SANDBOX_PLATFORM_CONNECTIONS_ENABLED',
      'sandbox.platform_connections',
      'not_found',
    ),
  );
  r.use(requireCreator);

  r.get('/', async (req, res) => {
    const rows = await ctx.db.sandboxPlatformConnection.findMany({
      where: { creatorId: req.auth!.userId },
      orderBy: { platform: 'asc' },
    });
    send(req, res, 200, {
      simulated: true,
      label: SIMULATED_CONNECTION_LABEL,
      connections: rows.map(sandboxDto),
    });
  });

  r.post('/', async (req, res) => {
    const { platform } = parse(sandboxConnectionCreateSchema, req.body);
    if (!(ENABLED_PLATFORMS as readonly string[]).includes(platform)) {
      throw new AppError('UNSUPPORTED_PLATFORM', `${platform} is not available yet.`, {
        enabledPlatforms: ENABLED_PLATFORMS,
      });
    }
    const uid = req.auth!.userId;
    const row = await ctx.db.$transaction(async (tx) => {
      const created = await tx.sandboxPlatformConnection.createMany({
        data: [{ creatorId: uid, platform, appEnv: ctx.env.APP_ENV }],
        skipDuplicates: true,
      });
      if (created.count) {
        await audit(tx, req, {
          action: 'sandbox.platform_connection_created',
          entityType: 'sandbox_platform_connection',
          entityId: `${uid}:${platform}`,
          metadata: { platform, simulated: true },
        });
      }
      return tx.sandboxPlatformConnection.findUniqueOrThrow({
        where: { creatorId_platform: { creatorId: uid, platform } },
      });
    });
    send(req, res, 201, sandboxDto(row));
  });

  r.delete('/:platform', async (req, res) => {
    const { platform } = parse(platformParam, req.params);
    const p = platform.toUpperCase() as Platform;
    if (!(ENABLED_PLATFORMS as readonly string[]).includes(p)) throw new AppError('NOT_FOUND');
    const uid = req.auth!.userId;
    await ctx.db.$transaction(async (tx) => {
      const r2 = await tx.sandboxPlatformConnection.deleteMany({
        where: { creatorId: uid, platform: p },
      });
      if (!r2.count) throw new AppError('NOT_FOUND');
      await audit(tx, req, {
        action: 'sandbox.platform_connection_removed',
        entityType: 'sandbox_platform_connection',
        entityId: `${uid}:${p}`,
        metadata: { platform: p, simulated: true },
      });
    });
    res.status(204).end();
  });

  return r;
}
