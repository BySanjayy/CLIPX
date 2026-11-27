import type { Request } from 'express';
import { orgPermissions } from '@clipx/auth';
import type {
  AgencyClientStatus,
  AgencyRelationshipDto,
  OrgPermission,
  OrgRole,
} from '@clipx/contracts';
import type { Prisma, Tx } from '@clipx/database';
import type { AppContext } from '../../context';
import { audit } from '../../lib/audit';
import { AppError, iso } from '../../lib/http';
import { notify } from '../../lib/notify';
import { effectiveOrgAccess, type OrgAccess } from '../../lib/org-access';
import { INVITE_CAPS } from '../organizations/service';
import { invalidCursor, nullsFor, pageOf, safeOrgName } from './shared';
import {
  ANALYTICS_UNAVAILABLE,
  activeCreatorCount,
  campaignAnalytics,
  campaignScope,
  campaignsByStatus,
  pendingApplicationCount,
} from './stats';

type Db = AppContext['db'];
const orgSummary = { select: { id: true, name: true, slug: true } } as const;

type RelationshipRow = {
  id: string;
  status: string;
  createdAt: Date;
  acceptedAt: Date | null;
  endedAt: Date | null;
  agency: { id: string; name: string; slug: string };
  client: { id: string; name: string; slug: string };
};

export function toRelationshipDto(r: RelationshipRow): AgencyRelationshipDto {
  return {
    id: r.id,
    status: r.status as AgencyClientStatus,
    agency: r.agency,
    client: r.client,
    createdAt: iso(r.createdAt),
    acceptedAt: r.acceptedAt ? iso(r.acceptedAt) : null,
    endedAt: r.endedAt ? iso(r.endedAt) : null,
  };
}

/**
 * /agencies/:id routes: the caller must be a direct member of an agency organization.
 * Outsiders and non-agency organizations get 404; members without the permission get 403.
 */
export async function requireAgency(
  ctx: AppContext,
  req: Request,
  agencyId: string,
  permission: OrgPermission,
): Promise<OrgAccess> {
  const access = await effectiveOrgAccess(ctx, req.auth!.userId, agencyId);
  if (!access || access.via !== 'member') throw new AppError('NOT_FOUND');
  const org = await ctx.db.organization.findUniqueOrThrow({
    where: { id: agencyId },
    select: { type: true },
  });
  if (org.type !== 'agency') throw new AppError('NOT_FOUND', 'This organization is not an agency.');
  if (!access.permissions.has(permission)) throw new AppError('PERMISSION_DENIED');
  return access;
}

/**
 * Cross-client data follows the delegation model (D-031): only the agency roles that receive
 * delegated access to client organizations (owner, manager) may see client campaigns.
 */
export function requireDelegatingRole(access: OrgAccess): void {
  if (access.role !== 'agency_owner' && access.role !== 'agency_manager') {
    throw new AppError(
      'PERMISSION_DENIED',
      'Only agency owners and managers work on client organizations.',
    );
  }
}

/** Client organizations the agency can act on right now: ACTIVE relationship, active client. */
export function activeClients(db: Db, agencyId: string) {
  return db.agencyClient.findMany({
    where: { agencyOrgId: agencyId, status: 'active', client: { status: 'active' } },
    include: { client: orgSummary },
    orderBy: [{ acceptedAt: 'asc' }, { id: 'asc' }],
    take: 500,
  });
}

async function auditBothSides(
  tx: Tx,
  req: Request,
  action: string,
  rel: { id: string; agencyOrgId: string; clientOrgId: string },
  extra: { before?: Prisma.InputJsonValue; after?: Prisma.InputJsonValue } = {},
): Promise<void> {
  // One row per organization so each side's activity feed shows the relationship change.
  for (const organizationId of [rel.agencyOrgId, rel.clientOrgId]) {
    await audit(tx, req, {
      action,
      entityType: 'agency_client',
      entityId: rel.id,
      organizationId,
      ...extra,
      metadata: { agencyOrganizationId: rel.agencyOrgId, clientOrganizationId: rel.clientOrgId },
    });
  }
}

/** Members of an organization whose role grants `permission` (e.g. owners/admins). */
async function membersWith(tx: Tx, organizationId: string, permission: OrgPermission) {
  const members = await tx.organizationMember.findMany({
    where: { organizationId },
    include: { role: { select: { key: true } } },
  });
  return members.filter((m) => orgPermissions(m.role.key as OrgRole).has(permission));
}

const relationshipInclude = { agency: orgSummary, client: orgSummary } as const;

export async function listClients(
  ctx: AppContext,
  agencyId: string,
  q: { limit: number; cursor?: string; status?: AgencyClientStatus },
) {
  const where: Prisma.AgencyClientWhereInput = {
    agencyOrgId: agencyId,
    ...(q.status ? { status: q.status } : {}),
  };
  if (q.cursor && !(await ctx.db.agencyClient.findFirst({ where: { ...where, id: q.cursor } }))) {
    throw invalidCursor();
  }
  const rows = await ctx.db.agencyClient.findMany({
    where,
    include: relationshipInclude,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: q.limit + 1,
    ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
  });
  const { page, meta } = pageOf(rows, q.limit);
  return { items: page.map(toRelationshipDto), meta };
}

/**
 * POST /agencies/:id/client-invitations. The client must be an active brand organization.
 * Reuses the agency_clients row: a pending invitation is returned unchanged (200), a declined
 * or ended relationship is re-invited (201). The client's owners/admins are notified.
 */
export async function inviteClient(
  tx: Tx,
  req: Request,
  agency: { id: string; name: string },
  clientSlug: string,
): Promise<{ status: number; body: AgencyRelationshipDto }> {
  const now = Date.now();
  const action = 'agency_client.invited';
  const [byInviter, byAgency] = await Promise.all([
    tx.auditLog.count({
      where: {
        action,
        organizationId: agency.id,
        actorUserId: req.auth!.userId,
        createdAt: { gt: new Date(now - 3_600_000) },
      },
    }),
    tx.auditLog.count({
      where: { action, organizationId: agency.id, createdAt: { gt: new Date(now - 86_400_000) } },
    }),
  ]);
  // Same abuse caps as member invitations (D-030).
  if (byInviter >= INVITE_CAPS.perInviterPerHour || byAgency >= INVITE_CAPS.perOrgPerDay) {
    throw new AppError('RATE_LIMITED', 'Invitation limit reached. Try again later.');
  }
  const client = await tx.organization.findUnique({ where: { slug: clientSlug } });
  if (!client || client.type !== 'brand' || client.status !== 'active') {
    throw new AppError('NOT_FOUND', 'No active brand organization uses this URL name.');
  }
  const existing = await tx.agencyClient.findUnique({
    where: { agencyOrgId_clientOrgId: { agencyOrgId: agency.id, clientOrgId: client.id } },
    include: relationshipInclude,
  });
  if (existing?.status === 'active') {
    throw new AppError('CONFLICT', 'This organization is already your client.');
  }
  if (existing?.status === 'invited') return { status: 200, body: toRelationshipDto(existing) };

  let relId: string;
  if (existing) {
    const r = await tx.agencyClient.updateMany({
      where: { id: existing.id, status: existing.status },
      data: {
        status: 'invited',
        invitedById: req.auth!.userId,
        acceptedById: null,
        acceptedAt: null,
        endedAt: null,
      },
    });
    if (r.count === 0) throw new AppError('CONFLICT', 'This relationship changed. Try again.');
    relId = existing.id;
  } else {
    relId = (
      await tx.agencyClient.create({
        data: {
          agencyOrgId: agency.id,
          clientOrgId: client.id,
          status: 'invited',
          invitedById: req.auth!.userId,
        },
      })
    ).id;
  }
  const rel = { id: relId, agencyOrgId: agency.id, clientOrgId: client.id };
  await auditBothSides(tx, req, action, rel, {
    before: { status: existing?.status ?? null },
    after: { status: 'invited' },
  });
  const agencyName = safeOrgName(agency.name, 'An agency');
  const clientName = safeOrgName(client.name, 'your organization');
  for (const m of await membersWith(tx, client.id, 'org:update')) {
    await notify(tx, {
      userId: m.userId,
      type: 'agency_client_invitation',
      title: 'Agency access request',
      body: `${agencyName} invited ${clientName} to work with them as an agency client. Owners and admins can accept or decline; accepting lets the agency work on your campaigns.`,
      data: {
        relationshipId: relId,
        agencyOrganizationId: agency.id,
        clientOrganizationId: client.id,
      },
      dedupeKey: `agency_client_invitation:${relId}:${now}`,
    });
  }
  const saved = await tx.agencyClient.findUniqueOrThrow({
    where: { id: relId },
    include: relationshipInclude,
  });
  return { status: 201, body: toRelationshipDto(saved) };
}

export async function agencyCampaigns(
  ctx: AppContext,
  agencyId: string,
  q: { limit: number; cursor?: string; clientOrganizationId?: string },
) {
  const clients = await activeClients(ctx.db, agencyId);
  let ids = clients.map((c) => c.clientOrgId);
  if (q.clientOrganizationId) {
    if (!ids.includes(q.clientOrganizationId)) throw new AppError('NOT_FOUND');
    ids = [q.clientOrganizationId];
  }
  const where = campaignScope(ids);
  if (q.cursor && !(await ctx.db.campaign.findFirst({ where: { ...where, id: q.cursor } }))) {
    throw invalidCursor();
  }
  const rows = await ctx.db.campaign.findMany({
    where,
    include: { organization: orgSummary, brand: { select: { id: true, name: true } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: q.limit + 1,
    ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
  });
  const { page, meta } = pageOf(rows, q.limit);
  // Summary only: no budgets or reward amounts (not confirmed funding; Phase 3/4 data).
  return {
    items: page.map((c) => ({
      id: c.id,
      organization: c.organization,
      brand: c.brand,
      title: c.title,
      slug: c.slug,
      status: c.status,
      visibility: c.visibility,
      contentType: c.contentType,
      rewardModel: c.rewardModel,
      startsAt: c.startsAt ? iso(c.startsAt) : null,
      endsAt: c.endsAt ? iso(c.endsAt) : null,
      submissionDeadlineAt: c.submissionDeadlineAt ? iso(c.submissionDeadlineAt) : null,
      createdAt: iso(c.createdAt),
    })),
    meta,
  };
}

/** Client-level reports (MS §44): non-financial counts per ACTIVE client. */
export async function agencyReports(ctx: AppContext, agencyId: string) {
  const clients = await activeClients(ctx.db, agencyId);
  const rows = await Promise.all(
    clients.map(async (c) => {
      const where = campaignScope([c.clientOrgId]);
      const [byStatus, activeCreators, pendingApplications] = await Promise.all([
        campaignsByStatus(ctx.db, where),
        activeCreatorCount(ctx.db, where),
        pendingApplicationCount(ctx.db, where),
      ]);
      return {
        relationshipId: c.id,
        client: c.client,
        since: c.acceptedAt ? iso(c.acceptedAt) : null,
        campaigns: { total: Object.values(byStatus).reduce((a, b) => a + b, 0), byStatus },
        activeCreators,
        pendingApplications,
        metrics: nullsFor(ANALYTICS_UNAVAILABLE),
      };
    }),
  );
  return {
    agencyOrganizationId: agencyId,
    generatedAt: new Date().toISOString(),
    clients: rows,
    availability: ANALYTICS_UNAVAILABLE,
  };
}

/** Cross-campaign analytics across ACTIVE clients (MS §44), non-financial only. */
export async function agencyAnalytics(ctx: AppContext, agencyId: string) {
  const clients = await activeClients(ctx.db, agencyId);
  const ids = clients.map((c) => c.clientOrgId);
  return {
    agencyOrganizationId: agencyId,
    activeClients: ids.length,
    ...(await campaignAnalytics(ctx.db, campaignScope(ids))),
  };
}

// ───────────── /agency-relationships/:id ─────────────

/**
 * The relationship and the caller's direct role on each side. Members of neither active
 * organization get 404 (no existence leak).
 */
async function loadForCaller(ctx: AppContext, req: Request, id: string) {
  const rel = await ctx.db.agencyClient.findUnique({ where: { id }, include: relationshipInclude });
  if (!rel) throw new AppError('NOT_FOUND');
  const memberships = await ctx.db.organizationMember.findMany({
    where: {
      userId: req.auth!.userId,
      organizationId: { in: [rel.agencyOrgId, rel.clientOrgId] },
      organization: { status: 'active' },
    },
    include: { role: { select: { key: true } } },
  });
  const roleIn = (orgId: string) =>
    (memberships.find((m) => m.organizationId === orgId)?.role.key as OrgRole | undefined) ?? null;
  const agencyRole = roleIn(rel.agencyOrgId);
  const clientRole = roleIn(rel.clientOrgId);
  if (!agencyRole && !clientRole) throw new AppError('NOT_FOUND');
  const can = (role: OrgRole | null, p: OrgPermission) => !!role && orgPermissions(role).has(p);
  return { rel, agencyRole, clientRole, can };
}

/**
 * Agency relationships of a CLIENT organization (pending invitations and active/ended ones),
 * for that organization's direct members. Delegated agency access does not count here.
 */
export async function clientRelationships(ctx: AppContext, req: Request, organizationId: string) {
  const access = await effectiveOrgAccess(ctx, req.auth!.userId, organizationId);
  if (!access || access.via !== 'member') throw new AppError('NOT_FOUND');
  const rows = await ctx.db.agencyClient.findMany({
    where: { clientOrgId: organizationId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 200,
    include: { agency: orgSummary, client: orgSummary },
  });
  return rows.map(toRelationshipDto);
}

export async function getRelationship(ctx: AppContext, req: Request, id: string) {
  return toRelationshipDto((await loadForCaller(ctx, req, id)).rel);
}

/** invited -> active | declined, by the client organization's owners/admins (org:update). */
export async function respondToRelationship(
  ctx: AppContext,
  req: Request,
  id: string,
  accept: boolean,
): Promise<AgencyRelationshipDto> {
  const { rel, clientRole, can } = await loadForCaller(ctx, req, id);
  if (!can(clientRole, 'org:update')) {
    throw new AppError(
      'PERMISSION_DENIED',
      "Only the client organization's owners and admins can respond to this invitation.",
    );
  }
  return ctx.db.$transaction(async (tx) => {
    const r = await tx.agencyClient.updateMany({
      where: { id: rel.id, status: 'invited' },
      data: accept
        ? { status: 'active', acceptedById: req.auth!.userId, acceptedAt: new Date() }
        : { status: 'declined' },
    });
    if (r.count === 0) {
      throw new AppError('CONFLICT', 'This invitation is no longer pending.', {
        status: rel.status,
      });
    }
    await auditBothSides(
      tx,
      req,
      accept ? 'agency_client.accepted' : 'agency_client.declined',
      rel,
      { before: { status: 'invited' }, after: { status: accept ? 'active' : 'declined' } },
    );
    const clientName = safeOrgName(rel.client.name, 'A brand');
    for (const m of await membersWith(tx, rel.agencyOrgId, 'agency:clients:manage')) {
      await notify(tx, {
        userId: m.userId,
        type: 'agency_client_invitation',
        title: accept ? 'Client invitation accepted' : 'Client invitation declined',
        body: accept
          ? `${clientName} accepted your agency invitation. You can now work on their campaigns.`
          : `${clientName} declined your agency invitation.`,
        data: {
          relationshipId: rel.id,
          agencyOrganizationId: rel.agencyOrgId,
          clientOrganizationId: rel.clientOrgId,
        },
        dedupeKey: `agency_client_response:${rel.id}:${Date.now()}`,
      });
    }
    return toRelationshipDto(
      await tx.agencyClient.findUniqueOrThrow({
        where: { id: rel.id },
        include: relationshipInclude,
      }),
    );
  });
}

/**
 * active -> ended by either side's owners/admins (org:update). Delegated access stops on the
 * next request because effectiveOrgAccess only honours ACTIVE relationships.
 */
export async function endRelationship(
  ctx: AppContext,
  req: Request,
  id: string,
): Promise<AgencyRelationshipDto> {
  const { rel, agencyRole, clientRole, can } = await loadForCaller(ctx, req, id);
  if (!can(agencyRole, 'org:update') && !can(clientRole, 'org:update')) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Only owners and admins of either organization can end this relationship.',
    );
  }
  return ctx.db.$transaction(async (tx) => {
    const r = await tx.agencyClient.updateMany({
      where: { id: rel.id, status: 'active' },
      data: { status: 'ended', endedAt: new Date() },
    });
    if (r.count === 0) {
      throw new AppError('CONFLICT', 'Only an active relationship can be ended.', {
        status: rel.status,
      });
    }
    await auditBothSides(tx, req, 'agency_client.ended', rel, {
      before: { status: 'active' },
      after: { status: 'ended', endedBy: can(clientRole, 'org:update') ? 'client' : 'agency' },
    });
    return toRelationshipDto(
      await tx.agencyClient.findUniqueOrThrow({
        where: { id: rel.id },
        include: relationshipInclude,
      }),
    );
  });
}
