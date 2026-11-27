import { Router } from 'express';
import { orgPermissions, platformPermissions } from '@clipx/auth';
import {
  switchWorkspaceSchema,
  updateMeSchema,
  type MeResponse,
  type OrgRole,
  type Workspace,
} from '@clipx/contracts';
import type { AppContext } from '../../context';
import { audit } from '../../lib/audit';
import { AppError, iso, parse, send } from '../../lib/http';
import { requireAuth } from '../../middleware/auth';

export function meRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth);

  const loadMe = async (
    userId: string,
    platformRoles: MeResponse['platformRoles'],
  ): Promise<MeResponse> => {
    const u = await ctx.db.user.findUniqueOrThrow({ where: { id: userId } });
    return {
      id: u.id,
      email: u.email,
      emailVerified: !!u.emailVerifiedAt,
      displayName: u.displayName,
      status: u.status,
      platformRoles,
      themePreference: u.themePreference,
      activeOrganizationId: u.activeOrganizationId,
      createdAt: iso(u.createdAt),
    };
  };

  r.get('/', async (req, res) =>
    send(req, res, 200, await loadMe(req.auth!.userId, req.auth!.platformRoles)),
  );

  r.patch('/', async (req, res) => {
    const input = parse(updateMeSchema, req.body);
    await ctx.db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: req.auth!.userId },
        data: { ...input, version: { increment: 1 } },
      });
      await audit(tx, req, {
        action: 'user.profile_updated',
        entityType: 'user',
        entityId: req.auth!.userId,
        after: input,
      });
    });
    send(req, res, 200, await loadMe(req.auth!.userId, req.auth!.platformRoles));
  });

  /** Effective permissions for UI display only; the backend re-checks every request (MS §11). */
  r.get('/permissions', async (req, res) => {
    const u = await ctx.db.user.findUniqueOrThrow({
      where: { id: req.auth!.userId },
      select: { activeOrganizationId: true },
    });
    let orgRole: OrgRole | null = null;
    if (u.activeOrganizationId) {
      const m = await ctx.db.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId: u.activeOrganizationId,
            userId: req.auth!.userId,
          },
        },
        include: { role: true },
      });
      orgRole = (m?.role.key as OrgRole | undefined) ?? null;
    }
    send(req, res, 200, {
      platform: [...platformPermissions(req.auth!.platformRoles)],
      organization:
        u.activeOrganizationId && orgRole
          ? {
              organizationId: u.activeOrganizationId,
              role: orgRole,
              permissions: [...orgPermissions(orgRole)],
            }
          : null,
    });
  });

  r.get('/workspaces', async (req, res) => {
    const memberships = await ctx.db.organizationMember.findMany({
      where: { userId: req.auth!.userId, organization: { status: 'active' } },
      include: { organization: true, role: true },
      orderBy: { joinedAt: 'asc' },
    });
    const list: Workspace[] = [];
    if (req.auth!.platformRoles.includes('creator')) {
      list.push({
        kind: 'creator',
        organizationId: null,
        name: 'Creator',
        organizationType: null,
        role: 'creator',
      });
    }
    for (const m of memberships) {
      list.push({
        kind: 'organization',
        organizationId: m.organizationId,
        name: m.organization.name,
        organizationType: m.organization.type,
        role: m.role.key as OrgRole,
      });
    }
    send(req, res, 200, list);
  });

  /** Workspace switching (MS §11). One account, many workspaces. */
  r.post('/workspaces/switch', async (req, res) => {
    const { organizationId } = parse(switchWorkspaceSchema, req.body);
    if (organizationId) {
      const m = await ctx.db.organizationMember.findUnique({
        where: { organizationId_userId: { organizationId, userId: req.auth!.userId } },
        include: { organization: true },
      });
      if (!m || m.organization.status !== 'active')
        throw new AppError('ORGANIZATION_ACCESS_DENIED');
    } else if (!req.auth!.platformRoles.includes('creator')) {
      throw new AppError('PERMISSION_DENIED', 'You do not have a creator workspace.');
    }
    await ctx.db.user.update({
      where: { id: req.auth!.userId },
      data: { activeOrganizationId: organizationId },
    });
    send(req, res, 200, { activeOrganizationId: organizationId });
  });

  return r;
}
