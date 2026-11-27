import {
  MAKER_CHECKER_PERMISSIONS,
  ORG_ROLE_PERMISSIONS,
  PLATFORM_ROLE_PERMISSIONS,
  type OrgPermission,
  type OrgRole,
  type Permission,
  type PlatformPermission,
  type PlatformRole,
} from '@clipx/contracts';

export function platformPermissions(roles: readonly PlatformRole[]): Set<PlatformPermission> {
  const out = new Set<PlatformPermission>();
  for (const r of roles) for (const p of PLATFORM_ROLE_PERMISSIONS[r]) out.add(p);
  return out;
}

export function orgPermissions(role: OrgRole | null | undefined): Set<OrgPermission> {
  return new Set(role ? ORG_ROLE_PERMISSIONS[role] : []);
}

export interface PermissionContext {
  platformRoles: readonly PlatformRole[];
  /** Role in the organization being accessed, or null when not a member. */
  orgRole?: OrgRole | null;
}

/**
 * Pure permission check. Org permissions come ONLY from membership of the
 * target organization (tenant isolation): platform admins do not implicitly
 * get brand permissions inside a tenant.
 */
export function can(ctx: PermissionContext, permission: Permission): boolean {
  if ((platformPermissions(ctx.platformRoles) as Set<string>).has(permission)) return true;
  return (orgPermissions(ctx.orgRole) as Set<string>).has(permission);
}

export class MakerCheckerViolation extends Error {
  constructor() {
    super('The approver must be a different person from the requester.');
    this.name = 'MakerCheckerViolation';
  }
}

/** MS §11: high-risk financial adjustments need maker-checker approval by a different user. */
export function assertMakerChecker(
  permission: PlatformPermission,
  makerUserId: string,
  checkerUserId: string,
): void {
  if (MAKER_CHECKER_PERMISSIONS.includes(permission) && makerUserId === checkerUserId) {
    throw new MakerCheckerViolation();
  }
}
