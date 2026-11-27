import type { Request } from 'express';
import type {
  CampaignInvitationDto,
  CampaignInvitationStatus,
  CampaignStatus,
  CreateCampaignInvitationRequest,
  PageMeta,
} from '@clipx/contracts';
import type { CampaignInvitationModel } from '@clipx/database';
import { newOpaqueToken, sha256Hex } from '@clipx/utilities';
import type { AppContext } from '../../context';
import { audit, outbox } from '../../lib/audit';
import { AppError, iso } from '../../lib/http';
import { notify } from '../../lib/notify';
import { requireCampaignOrgPermission } from '../campaigns/access';
import { idCursorArgs, idPage, isUniqueViolation } from './shared';

/** D-030 abuse caps, applied to campaign invitations as well (chosen). */
export const CAMPAIGN_INVITE_CAPS = { perInviterPerHour: 20, perCampaignPerDay: 100 } as const;

/** Invitations can be prepared before launch and used while the campaign runs. */
const INVITABLE_STATUSES: readonly CampaignStatus[] = [
  'DRAFT',
  'PENDING_REVIEW',
  'APPROVED',
  'FUNDING_REQUIRED',
  'SCHEDULED',
  'ACTIVE',
  'PAUSED',
];

/** Report PENDING rows past their expiry as EXPIRED (the expiry job may not have run yet). */
const effectiveStatus = (i: CampaignInvitationModel, now: Date): CampaignInvitationStatus =>
  i.status === 'PENDING' && i.expiresAt <= now ? 'EXPIRED' : i.status;

function invitationDto(
  i: CampaignInvitationModel,
  handles: Map<string, string | null>,
  now = new Date(),
): CampaignInvitationDto {
  return {
    id: i.id,
    campaignId: i.campaignId,
    type: i.type,
    status: effectiveStatus(i, now),
    creator: i.creatorId ? { id: i.creatorId, handle: handles.get(i.creatorId) ?? null } : null,
    maxUses: i.maxUses,
    useCount: i.useCount,
    expiresAt: iso(i.expiresAt),
    createdAt: iso(i.createdAt),
  };
}

/**
 * POST /campaigns/:id/invitations (MS §17 private campaigns). Only the SHA-256 of the token
 * is stored. A LINK token is returned once in this response; an ASSIGNED invitation is bound
 * to one creator account, so its token is never revealed (the creator accepts by joining).
 */
export async function createInvitation(
  ctx: AppContext,
  req: Request,
  campaignId: string,
  input: CreateCampaignInvitationRequest,
): Promise<CampaignInvitationDto> {
  const { campaign } = await requireCampaignOrgPermission(
    ctx,
    req,
    campaignId,
    'campaign:invitations:manage',
  );
  if (campaign.visibility !== 'PRIVATE') {
    throw new AppError('CONFLICT', 'Invitations are only used for private campaigns.');
  }
  if (!INVITABLE_STATUSES.includes(campaign.status)) {
    throw new AppError('CAMPAIGN_NOT_ACTIVE', 'This campaign can no longer take invitations.');
  }
  const now = Date.now();
  const [byInviter, byCampaign] = await Promise.all([
    ctx.db.campaignInvitation.count({
      where: { createdById: req.auth!.userId, createdAt: { gt: new Date(now - 3_600_000) } },
    }),
    ctx.db.campaignInvitation.count({
      where: { campaignId, createdAt: { gt: new Date(now - 86_400_000) } },
    }),
  ]);
  if (
    byInviter >= CAMPAIGN_INVITE_CAPS.perInviterPerHour ||
    byCampaign >= CAMPAIGN_INVITE_CAPS.perCampaignPerDay
  ) {
    throw new AppError('RATE_LIMITED', 'Invitation limit reached. Try again later.');
  }

  let creatorId: string | null = null;
  let handle: string | null = null;
  if (input.type === 'ASSIGNED') {
    const profile = await ctx.db.creatorProfile.findUnique({
      where: { handle: input.creatorHandle },
      select: {
        userId: true,
        handle: true,
        user: {
          select: {
            status: true,
            roles: { where: { revokedAt: null }, select: { role: { select: { key: true } } } },
          },
        },
      },
    });
    const isCreator = profile?.user.roles.some((r) => r.role.key === 'creator');
    if (!profile || !isCreator || profile.user.status !== 'active') {
      throw new AppError('NOT_FOUND', 'No active creator has this username.');
    }
    const member = await ctx.db.campaignMember.findUnique({
      where: { campaignId_creatorId: { campaignId, creatorId: profile.userId } },
      select: { status: true },
    });
    if (member?.status === 'ACTIVE') {
      throw new AppError('ALREADY_JOINED', 'This creator is already a member of the campaign.');
    }
    creatorId = profile.userId;
    handle = profile.handle;
  }

  const token = newOpaqueToken();
  const inv = await ctx.db.$transaction(async (tx) => {
    let created: CampaignInvitationModel;
    if (creatorId) {
      await tx.campaignInvitation.updateMany({
        where: {
          campaignId,
          creatorId,
          type: 'ASSIGNED',
          status: 'PENDING',
          expiresAt: { lte: new Date(now) },
        },
        data: { status: 'EXPIRED' },
      });
    }
    try {
      created = await tx.campaignInvitation.create({
        data: {
          campaignId,
          type: input.type,
          creatorId,
          tokenHash: sha256Hex(token),
          maxUses: input.type === 'LINK' ? (input.maxUses ?? null) : 1,
          expiresAt: new Date(now + input.expiresInDays * 86_400_000),
          createdById: req.auth!.userId,
        },
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw new AppError('CONFLICT', 'This creator already has a pending invitation.');
      }
      throw e;
    }
    await audit(tx, req, {
      action: 'campaign.invitation_created',
      entityType: 'campaign_invitation',
      entityId: created.id,
      organizationId: campaign.organizationId,
      after: {
        type: input.type,
        creatorId,
        maxUses: created.maxUses,
        expiresAt: iso(created.expiresAt),
      },
    });
    await outbox(tx, 'campaign.invitation_created', 'campaign_invitation', created.id, {
      campaignId,
      type: input.type,
      creatorId,
    });
    if (creatorId) {
      await notify(tx, {
        userId: creatorId,
        type: 'campaign_invitation',
        title: 'You are invited to a private campaign',
        body: `You were invited to join "${campaign.title}".`,
        data: { campaignId, campaignSlug: campaign.slug, invitationId: created.id },
        dedupeKey: `campaign_invitation:${created.id}`,
      });
    }
    return created;
  });
  const dto = invitationDto(inv, new Map(creatorId ? [[creatorId, handle]] : []));
  return input.type === 'LINK' ? { ...dto, token } : dto;
}

export async function listInvitations(
  ctx: AppContext,
  req: Request,
  campaignId: string,
  q: { status?: CampaignInvitationStatus; limit: number; cursor?: string },
): Promise<{ data: CampaignInvitationDto[]; meta: PageMeta }> {
  await requireCampaignOrgPermission(ctx, req, campaignId, 'campaign:invitations:manage');
  const rows = await ctx.db.campaignInvitation.findMany({
    where: { campaignId, ...(q.status ? { status: q.status } : {}) },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: q.limit + 1,
    ...idCursorArgs(q.cursor),
  });
  const { page, meta } = idPage(rows, q.limit);
  const ids = page.flatMap((i) => (i.creatorId ? [i.creatorId] : []));
  const profiles = ids.length
    ? await ctx.db.creatorProfile.findMany({
        where: { userId: { in: ids } },
        select: { userId: true, handle: true },
      })
    : [];
  const handles = new Map(profiles.map((p) => [p.userId, p.handle]));
  const now = new Date();
  return { data: page.map((i) => invitationDto(i, handles, now)), meta };
}

/** DELETE /campaigns/:id/invitations/:invitationId: PENDING -> REVOKED. */
export async function revokeInvitation(
  ctx: AppContext,
  req: Request,
  campaignId: string,
  invitationId: string,
): Promise<CampaignInvitationDto> {
  const { campaign } = await requireCampaignOrgPermission(
    ctx,
    req,
    campaignId,
    'campaign:invitations:manage',
  );
  const inv = await ctx.db.campaignInvitation.findFirst({
    where: { id: invitationId, campaignId },
  });
  if (!inv) throw new AppError('NOT_FOUND');
  const updated = await ctx.db.$transaction(async (tx) => {
    const r = await tx.campaignInvitation.updateMany({
      where: { id: invitationId, status: 'PENDING' },
      data: { status: 'REVOKED' },
    });
    if (r.count !== 1) {
      throw new AppError('CONFLICT', `This invitation is already ${inv.status.toLowerCase()}.`, {
        status: inv.status,
      });
    }
    await audit(tx, req, {
      action: 'campaign.invitation_revoked',
      entityType: 'campaign_invitation',
      entityId: invitationId,
      organizationId: campaign.organizationId,
      before: { status: 'PENDING' },
      after: { status: 'REVOKED' },
    });
    return tx.campaignInvitation.findUniqueOrThrow({ where: { id: invitationId } });
  });
  const profile = updated.creatorId
    ? await ctx.db.creatorProfile.findUnique({
        where: { userId: updated.creatorId },
        select: { handle: true },
      })
    : null;
  return invitationDto(
    updated,
    new Map(updated.creatorId ? [[updated.creatorId, profile?.handle ?? null]] : []),
  );
}
