import type { Request } from 'express';
import { can } from '@clipx/auth';
import {
  ORG_ROLES,
  ORG_ROLES_BY_TYPE,
  type OrgPermission,
  type OrgRole,
  type OrganizationDto,
  type MemberDto,
} from '@clipx/contracts';
import type { Tx } from '@clipx/database';
import { newOpaqueToken, sha256Hex } from '@clipx/utilities';
import type { AppContext } from '../../context';
import { audit, outbox } from '../../lib/audit';
import { AppError, iso } from '../../lib/http';

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const INVITE_CAPS = { perInviterPerHour: 20, perOrgPerDay: 100 } as const;
const OWNER_ROLES: readonly OrgRole[] = ['brand_owner', 'agency_owner'];

export function slugify(name: string): string {
  const s = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return s || 'org';
}

export async function uniqueOrgSlug(tx: Tx, name: string): Promise<string> {
  const base = slugify(name);
  for (let i = 0; i < 20; i++) {
    const candidate =
      i === 0
        ? base
        : `${base}-${
            newOpaqueToken(3)
              .toLowerCase()
              .replace(/[^a-z0-9]/g, '') || i
          }`;
    if (!(await tx.organization.findUnique({ where: { slug: candidate }, select: { id: true } })))
      return candidate;
  }
  throw new AppError('CONFLICT', 'Could not generate a unique organization URL. Try another name.');
}

/**
 * Tenant isolation (MS §11, §34): loads the caller's membership of the org.
 * Non-members get 404, never 403, so org existence is not leaked.
 */
export async function loadMembership(ctx: AppContext, userId: string, organizationId: string) {
  const m = await ctx.db.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    include: { role: true, organization: true },
  });
  if (!m) throw new AppError('NOT_FOUND');
  return { ...m, roleKey: m.role.key as OrgRole };
}

export async function requireOrgPermission(
  ctx: AppContext,
  req: Request,
  organizationId: string,
  permission: OrgPermission,
) {
  const m = await loadMembership(ctx, req.auth!.userId, organizationId);
  if (m.organization.status !== 'active' && permission !== 'org:read') {
    throw new AppError('ORGANIZATION_ACCESS_DENIED', 'This organization is suspended.');
  }
  if (!can({ platformRoles: req.auth!.platformRoles, orgRole: m.roleKey }, permission)) {
    throw new AppError('PERMISSION_DENIED');
  }
  return m;
}

export function toOrgDto(
  o: {
    id: string;
    name: string;
    slug: string;
    type: 'brand' | 'agency';
    status: 'active' | 'suspended';
    websiteUrl: string | null;
    createdAt: Date;
    version: number;
  },
  myRole: OrgRole,
): OrganizationDto {
  return {
    id: o.id,
    name: o.name,
    slug: o.slug,
    type: o.type,
    status: o.status,
    websiteUrl: o.websiteUrl,
    myRole,
    createdAt: iso(o.createdAt),
    version: o.version,
  };
}

export async function createOrganization(
  ctx: AppContext,
  tx: Tx,
  req: Request,
  name: string,
  type: 'brand' | 'agency',
) {
  const ownerKey = type === 'brand' ? 'brand_owner' : 'agency_owner';
  const role = await tx.role.findUniqueOrThrow({ where: { key: ownerKey } });
  const org = await tx.organization.create({
    data: {
      type,
      name,
      slug: await uniqueOrgSlug(tx, name),
      createdById: req.auth!.userId,
      members: { create: { userId: req.auth!.userId, roleId: role.id } },
    },
  });
  await audit(tx, req, {
    action: 'organization.created',
    entityType: 'organization',
    entityId: org.id,
    organizationId: org.id,
    after: { name, type },
  });
  return toOrgDto(org, ownerKey);
}

export function assertRoleValidForType(role: OrgRole, type: 'brand' | 'agency') {
  if (!ORG_ROLES_BY_TYPE[type].includes(role)) {
    throw new AppError(
      'VALIDATION_FAILED',
      `Role ${role} is not valid for a ${type} organization.`,
      { fields: { role: 'Invalid for this organization type' } },
    );
  }
}

/** Only owners may grant or remove the owner role. */
function assertCanAssign(actorRole: OrgRole, targetRole: OrgRole) {
  if (OWNER_ROLES.includes(targetRole) && !OWNER_ROLES.includes(actorRole)) {
    throw new AppError('PERMISSION_DENIED', 'Only an owner can assign the owner role.');
  }
}

/**
 * Count owners while holding a row lock on the organization, so two concurrent
 * demote/remove requests cannot both see "2 owners" and leave zero (READ COMMITTED race).
 */
async function ownerCount(tx: Tx, organizationId: string) {
  await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId}::uuid FOR UPDATE`;
  return tx.organizationMember.count({
    where: { organizationId, role: { key: { in: [...OWNER_ROLES] } } },
  });
}

export async function updateMemberRole(
  ctx: AppContext,
  req: Request,
  organizationId: string,
  memberId: string,
  newRole: OrgRole,
): Promise<MemberDto> {
  const actor = await requireOrgPermission(ctx, req, organizationId, 'org:members:manage');
  assertRoleValidForType(newRole, actor.organization.type);
  return ctx.db.$transaction(async (tx) => {
    const target = await tx.organizationMember.findFirst({
      where: { id: memberId, organizationId },
      include: { role: true, user: true },
    });
    if (!target) throw new AppError('NOT_FOUND');
    const oldRole = target.role.key as OrgRole;
    assertCanAssign(actor.roleKey, newRole);
    assertCanAssign(actor.roleKey, oldRole);
    if (
      OWNER_ROLES.includes(oldRole) &&
      !OWNER_ROLES.includes(newRole) &&
      (await ownerCount(tx, organizationId)) <= 1
    ) {
      throw new AppError('CONFLICT', 'An organization must keep at least one owner.');
    }
    const role = await tx.role.findUniqueOrThrow({ where: { key: newRole } });
    const updated = await tx.organizationMember.update({
      where: { id: target.id },
      data: { roleId: role.id },
    });
    await audit(tx, req, {
      action: 'organization.member_role_changed',
      entityType: 'organization_member',
      entityId: target.id,
      organizationId,
      before: { role: oldRole },
      after: { role: newRole },
    });
    return {
      id: updated.id,
      userId: target.userId,
      displayName: target.user.displayName,
      email: target.user.email,
      role: newRole,
      joinedAt: iso(updated.joinedAt),
    };
  });
}

export async function removeMember(
  ctx: AppContext,
  req: Request,
  organizationId: string,
  memberId: string,
): Promise<void> {
  const actor = await requireOrgPermission(ctx, req, organizationId, 'org:members:manage');
  await ctx.db.$transaction(async (tx) => {
    const target = await tx.organizationMember.findFirst({
      where: { id: memberId, organizationId },
      include: { role: true },
    });
    if (!target) throw new AppError('NOT_FOUND');
    const role = target.role.key as OrgRole;
    assertCanAssign(actor.roleKey, role);
    if (OWNER_ROLES.includes(role) && (await ownerCount(tx, organizationId)) <= 1) {
      throw new AppError('CONFLICT', 'An organization must keep at least one owner.');
    }
    await tx.organizationMember.delete({ where: { id: target.id } });
    await tx.user.updateMany({
      where: { id: target.userId, activeOrganizationId: organizationId },
      data: { activeOrganizationId: null },
    });
    await audit(tx, req, {
      action: 'organization.member_removed',
      entityType: 'organization_member',
      entityId: target.id,
      organizationId,
      before: { userId: target.userId, role },
    });
  });
}

export async function inviteMember(
  ctx: AppContext,
  tx: Tx,
  req: Request,
  organizationId: string,
  email: string,
  roleKey: OrgRole,
) {
  const actor = await requireOrgPermission(ctx, req, organizationId, 'org:members:invite');
  // Abuse caps (D-030): 20 invitations/hour per inviter, 100/day per organization.
  const now = Date.now();
  const [byInviter, byOrg] = await Promise.all([
    tx.organizationInvitation.count({
      where: { invitedById: req.auth!.userId, createdAt: { gt: new Date(now - 3_600_000) } },
    }),
    tx.organizationInvitation.count({
      where: { organizationId, createdAt: { gt: new Date(now - 86_400_000) } },
    }),
  ]);
  if (byInviter >= INVITE_CAPS.perInviterPerHour || byOrg >= INVITE_CAPS.perOrgPerDay) {
    throw new AppError('RATE_LIMITED', 'Invitation limit reached. Try again later.');
  }
  assertRoleValidForType(roleKey, actor.organization.type);
  assertCanAssign(actor.roleKey, roleKey);
  const existingMember = await tx.organizationMember.findFirst({
    where: { organizationId, user: { email } },
  });
  if (existingMember) throw new AppError('CONFLICT', 'This person is already a member.');
  await tx.organizationInvitation.updateMany({
    where: { organizationId, email, acceptedAt: null, declinedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  const role = await tx.role.findUniqueOrThrow({ where: { key: roleKey } });
  const token = newOpaqueToken();
  const inv = await tx.organizationInvitation.create({
    data: {
      organizationId,
      email,
      roleId: role.id,
      tokenHash: sha256Hex(token),
      invitedById: req.auth!.userId,
      expiresAt: new Date(Date.now() + INVITE_TTL_MS),
    },
  });
  await outbox(tx, 'email.organization_invitation', 'organization_invitation', inv.id, {
    email,
    token,
    organizationName: actor.organization.name,
    role: roleKey,
  });
  await audit(tx, req, {
    action: 'organization.member_invited',
    entityType: 'organization_invitation',
    entityId: inv.id,
    organizationId,
    after: { email, role: roleKey },
  });
  return { id: inv.id, email, role: roleKey, expiresAt: iso(inv.expiresAt) };
}

/** The invitation must be accepted by the signed-in user whose verified email matches it. */
export async function respondToInvitation(
  ctx: AppContext,
  req: Request,
  token: string,
  accept: boolean,
) {
  const inv = await ctx.db.organizationInvitation.findUnique({
    where: { tokenHash: sha256Hex(token) },
    include: { role: true, organization: true },
  });
  const user = await ctx.db.user.findUniqueOrThrow({ where: { id: req.auth!.userId } });
  if (
    !inv ||
    inv.acceptedAt ||
    inv.declinedAt ||
    inv.revokedAt ||
    inv.expiresAt <= new Date() ||
    inv.email !== user.email
  ) {
    throw new AppError(
      'INVALID_TOKEN',
      'This invitation is invalid, expired, or for a different email address.',
    );
  }
  if (accept && !user.emailVerifiedAt)
    throw new AppError('EMAIL_NOT_VERIFIED', 'Verify your email address first.');
  return ctx.db.$transaction(async (tx) => {
    const claimed = await tx.organizationInvitation.updateMany({
      where: { id: inv.id, acceptedAt: null, declinedAt: null, revokedAt: null },
      data: accept ? { acceptedAt: new Date() } : { declinedAt: new Date() },
    });
    if (claimed.count === 0) throw new AppError('INVALID_TOKEN');
    if (accept) {
      await tx.organizationMember.upsert({
        where: { organizationId_userId: { organizationId: inv.organizationId, userId: user.id } },
        create: { organizationId: inv.organizationId, userId: user.id, roleId: inv.roleId },
        update: {},
      });
    }
    await audit(tx, req, {
      action: accept ? 'organization.invitation_accepted' : 'organization.invitation_declined',
      entityType: 'organization_invitation',
      entityId: inv.id,
      organizationId: inv.organizationId,
    });
    return { organizationId: inv.organizationId, accepted: accept, role: inv.role.key };
  });
}

export const isOrgRole = (s: string): s is OrgRole => (ORG_ROLES as readonly string[]).includes(s);
