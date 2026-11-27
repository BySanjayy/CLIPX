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
  const delegated = await ctx.db.agencyClient.findFirst({
    where: {
      clientOrgId: organizationId,
      status: 'active',
      client: { status: 'active' },
      agency: { status: 'active', members: { some: { userId } } },
    },
    include: {
      agency: { include: { members: { where: { userId }, include: { role: true } } } },
    },
  });
  const agencyRole = delegated?.agency.members[0]?.role.key;
  if (agencyRole === 'agency_owner' || agencyRole === 'agency_manager') {
    return {
      organizationId,
      role: agencyRole,
      via: 'agency',
      agencyOrganizationId: delegated!.agencyOrgId,
      permissions: new Set(AGENCY_DELEGATED_PERMISSIONS[agencyRole]),
    };
  }
  return null;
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
