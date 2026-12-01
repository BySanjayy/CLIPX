import type { Request } from 'express';
import {
  JOINABLE_STATUSES,
  type CampaignInvitationDto,
  type CampaignInvitationStatus,
  type CampaignStatus,
  type CreateCampaignInvitationRequest,
  type CreatorInvitationDto,
  type PageMeta,
} from '@clipx/contracts';
import { notifyPendingCampaignInvitations, type CampaignInvitationModel } from '@clipx/database';
import { newOpaqueToken, sha256Hex } from '@clipx/utilities';
import type { AppContext } from '../../context';
import { audit } from '../../lib/audit';
import { AppError, iso } from '../../lib/http';
import { requireCampaignOrgPermission } from '../campaigns/access';
import { invitationOutbox, invitationTopic, systemAudit } from '../campaigns/service';
import { buildCards } from './discovery';
import { loadCreatorContext } from './eligibility';
import { idCursorArgs, idPage, isUniqueViolation, lockCampaign } from './shared';

/** D-030 abuse caps, applied to campaign invitations as well (chosen). */
export const CAMPAIGN_INVITE_CAPS = { perInviterPerHour: 20, perCampaignPerDay: 100 } as const;

/**
 * Invitations can be prepared before launch and used while the campaign runs. An ASSIGNED
 * invitation is announced to its creator only when the campaign is joinable (F2): at creation
 * if it already is, otherwise by the transition that makes it so.
 */
const INVITABLE_STATUSES: readonly CampaignStatus[] = [
  'DRAFT',
  'PENDING_REVIEW',
  'APPROVED',
  'FUNDING_REQUIRED',
  'SCHEDULED',
  'ACTIVE',
  'PAUSED',
];

function assertInvitable(campaign: { visibility: string; status: CampaignStatus }) {
  if (campaign.visibility !== 'PRIVATE') {
    throw new AppError('CONFLICT', 'Invitations are only used for private campaigns.');
  }
  if (!INVITABLE_STATUSES.includes(campaign.status)) {
    throw new AppError('CAMPAIGN_NOT_ACTIVE', 'This campaign can no longer take invitations.');
  }
}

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
 *
 * F2: the creator of an ASSIGNED invitation is notified here only if the campaign is joinable
 * (ACTIVE). In any other invitable state the invitation is recorded and nobody is told: the
 * creator could not open the campaign, and GET /creators/me/invitations would not list it. The
 * transition that makes the campaign joinable sends the notice (C7, C9, C18).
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
  assertInvitable(campaign);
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
    // The campaign row stays locked until commit, so "is it live?" cannot change between this
    // insert and the notice below: a transition to ACTIVE either committed before (the fresh row
    // says so and the creator is notified here) or waits and then finds this invitation.
    await lockCampaign(tx, campaignId);
    const live = await tx.campaign.findFirst({
      where: { id: campaignId, deletedAt: null },
      select: { status: true, visibility: true, slug: true, title: true },
    });
    if (!live) throw new AppError('NOT_FOUND');
    assertInvitable(live);
    let created: CampaignInvitationModel;
    if (creatorId) {
      // A stale PENDING row would block the one-pending-per-creator index. Expiring it is the
      // system's transition (time passed), not the inviter's: one audit row + outbox each.
      // UPDATE ... RETURNING names exactly the rows changed here, so a concurrent expiry job
      // cannot record the same row twice.
      const expired = await tx.campaignInvitation.updateManyAndReturn({
        where: {
          campaignId,
          creatorId,
          type: 'ASSIGNED',
          status: 'PENDING',
          expiresAt: { lte: new Date(now) },
        },
        data: { status: 'EXPIRED' },
        select: { id: true, campaignId: true, type: true, creatorId: true },
      });
      for (const e of expired) {
        await systemAudit(tx, req, {
          action: 'campaign.invitation_expired',
          entityType: 'campaign_invitation',
          entityId: e.id,
          organizationId: campaign.organizationId,
          before: { status: 'PENDING' },
          after: { status: 'EXPIRED' },
          metadata: {
            type: e.type,
            from: 'PENDING',
            to: 'EXPIRED',
            reason: 'expires_at passed',
            sweep: 'campaign_invitation_create',
          },
        });
        await invitationOutbox(tx, e, 'PENDING', 'EXPIRED', invitationTopic('EXPIRED'), {
          reason: 'expires_at passed',
        });
      }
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
      before: { status: null },
      after: {
        status: 'PENDING',
        type: input.type,
        creatorId,
        maxUses: created.maxUses,
        expiresAt: iso(created.expiresAt),
      },
      metadata: { from: null, to: 'PENDING' },
    });
    await invitationOutbox(tx, created, null, 'PENDING', invitationTopic('PENDING'), {
      maxUses: created.maxUses,
      expiresAt: iso(created.expiresAt),
    });
    if (creatorId) {
      // Notifies only when the campaign is joinable right now (the statement checks the locked
      // campaign row); otherwise this invitation waits for the campaign to go live.
      await notifyPendingCampaignInvitations(
        tx,
        { id: campaignId, slug: live.slug, title: live.title },
        { invitationId: created.id },
      );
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

/**
 * GET /creators/me/invitations (R-1): the caller's own ASSIGNED invitations that are PENDING and
 * unexpired, on a non-deleted PRIVATE campaign in a state POST /campaigns/:id/join accepts
 * (JOINABLE_STATUSES), newest first. LINK invitations are never listed (they are bound to no
 * one) and no token is ever returned. Each item carries its campaign's discovery card, whose
 * joinStatus/joinBlocker say whether the creator can join right now.
 */
export async function myInvitations(
  ctx: AppContext,
  req: Request,
  q: { limit: number; cursor?: string },
): Promise<{ data: CreatorInvitationDto[]; meta: PageMeta }> {
  const uid = req.auth!.userId;
  const cursor = idCursorArgs(q.cursor);
  if (cursor.cursor) {
    // The cursor must name one of the caller's own invitations; another creator's id would
    // otherwise position the page by a row the caller cannot see.
    const own = await ctx.db.campaignInvitation.findFirst({
      where: { id: cursor.cursor.id, creatorId: uid, type: 'ASSIGNED' },
      select: { id: true },
    });
    if (!own) {
      throw new AppError('VALIDATION_FAILED', 'The page cursor is invalid.', {
        fields: { cursor: 'Invalid cursor' },
      });
    }
  }
  const rows = await ctx.db.campaignInvitation.findMany({
    where: {
      creatorId: uid,
      type: 'ASSIGNED',
      status: 'PENDING',
      expiresAt: { gt: new Date() },
      campaign: {
        deletedAt: null,
        visibility: 'PRIVATE',
        status: { in: [...JOINABLE_STATUSES] },
      },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: q.limit + 1,
    ...cursor,
  });
  const { page, meta } = idPage(rows, q.limit);
  if (!page.length) return { data: [], meta };
  const cards = await buildCards(
    ctx,
    page.map((i) => i.campaignId),
    await loadCreatorContext(ctx, uid),
  );
  const cardOf = new Map(cards.map((c) => [c.id, c]));
  const data = page.flatMap((i): CreatorInvitationDto[] => {
    const campaign = cardOf.get(i.campaignId);
    return campaign
      ? [
          {
            id: i.id,
            type: 'ASSIGNED',
            status: 'PENDING',
            expiresAt: iso(i.expiresAt),
            createdAt: iso(i.createdAt),
            campaign,
          },
        ]
      : [];
  });
  return { data, meta };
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
      metadata: { type: inv.type, from: 'PENDING', to: 'REVOKED' },
    });
    await invitationOutbox(tx, inv, 'PENDING', 'REVOKED', invitationTopic('REVOKED'));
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
