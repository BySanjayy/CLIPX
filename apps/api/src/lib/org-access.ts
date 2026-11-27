import type { Request } from 'express';
import { orgPermissions, platformPermissions } from '@clipx/auth';
import type { OrgPermission, OrgRole, PlatformPermission } from '@clipx/contracts';
import type { AppContext } from '../context';
import { AppError } from './http';

/**
 * Agency delegation (D-031, chosen): an agency member acts on a client organization's
 * resources only through an ACTIVE agency_clients relationship. Delegated permissions are
 * campaign work only — never member management, organization settings, billing or funding.
 */
export const AGENCY_DELEGATED_PERMISSIONS: Record<
  'agency_owner' | 'agency_manager',
  OrgPermission[]
> = {
  agency_owner: [
    'org:read',
    'campaign:read',
    'campaign:create',
    'campaign:update',
    'campaign:publish',
    'campaign:budget:update',
    'submission:read',
    'submission:review',
    'analytics:read',
    'campaign:applications:review',
    'campaign:invitations:manage',
  ],
  agency_manager: [
    'org:read',
    'campaign:read',
    'campaign:create',
    'campaign:update',
    'campaign:publish',
    'submission:read',
    'submission:review',
    'analytics:read',
    'campaign:applications:review',
    'campaign:invitations:manage',
  ],
};

export interface OrgAccess {
  organizationId: string;
  role: OrgRole;
  via: 'member' | 'agency';
  agencyOrganizationId: string | null;
  permissions: Set<OrgPermission>;
}

/** The caller's effective access to an organization, or null (treat as non-member: 404). */
export async function effectiveOrgAccess(
  ctx: AppContext,
  userId: string,
  organizationId: string,
): Promise<OrgAccess | null> {
  const direct = await ctx.db.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    include: { role: true, organization: { select: { status: true } } },
  });
  if (direct && direct.organization.status === 'active') {
    const role = direct.role.key as OrgRole;
    return {
      organizationId,
      role,
      via: 'member',
      agencyOrganizationId: null,
      permissions: orgPermissions(role),
    };
  }
  // Only agency memberships that carry delegation (owner/manager) count; when the user is in
  // several agencies serving this client, the strongest role wins (no false denial).
  const delegating = { userId, role: { key: { in: ['agency_owner', 'agency_manager'] } } };
  const candidates = await ctx.db.agencyClient.findMany({
    where: {
      clientOrgId: organizationId,
      status: 'active',
      client: { status: 'active' },
      agency: { status: 'active', members: { some: delegating } },
    },
    include: {
      agency: { include: { members: { where: delegating, include: { role: true } } } },
    },
    orderBy: { id: 'asc' },
    take: 20,
  });
  const ranked = candidates
    .map((c) => ({ c, role: c.agency.members[0]?.role.key }))
    .sort((a, b) => (a.role === 'agency_owner' ? 0 : 1) - (b.role === 'agency_owner' ? 0 : 1));
  const delegated = ranked[0]?.c;
  const agencyRole = ranked[0]?.role;
  if (delegated && (agencyRole === 'agency_owner' || agencyRole === 'agency_manager')) {
    return {
      organizationId,
      role: agencyRole,
      via: 'agency',
      agencyOrganizationId: delegated.agencyOrgId,
      permissions: new Set(AGENCY_DELEGATED_PERMISSIONS[agencyRole]),
    };
  }
  return null;
}

/**
 * Conflict-of-interest test for platform staff actions (approvals, featuring): ANY tie to the
 * organization counts: direct membership in any role or status, or membership in any role of
 * an agency with a current or pending relationship to it. Broader than effectiveOrgAccess.
 */
export async function hasOrgAffiliation(
  db: Pick<AppContext['db'], 'organizationMember' | 'agencyClient'>,
  userId: string,
  organizationId: string,
): Promise<boolean> {
  const [direct, viaAgency] = await Promise.all([
    db.organizationMember.findFirst({ where: { organizationId, userId }, select: { id: true } }),
    db.agencyClient.findFirst({
      where: {
        clientOrgId: organizationId,
        status: { in: ['active', 'invited'] },
        agency: { members: { some: { userId } } },
      },
      select: { id: true },
    }),
  ]);
  return !!(direct || viaAgency);
}

/** 404 for non-members (no existence leak), 403 for members lacking the permission. */
export async function requireOrgAccess(
  ctx: AppContext,
  req: Request,
  organizationId: string,
  permission: OrgPermission,
): Promise<OrgAccess> {
  const access = await effectiveOrgAccess(ctx, req.auth!.userId, organizationId);
  if (!access) throw new AppError('NOT_FOUND');
  if (!access.permissions.has(permission)) throw new AppError('PERMISSION_DENIED');
  return access;
}

export function hasPlatformPermission(req: Request, permission: PlatformPermission): boolean {
  return req.auth ? platformPermissions(req.auth.platformRoles).has(permission) : false;
}
