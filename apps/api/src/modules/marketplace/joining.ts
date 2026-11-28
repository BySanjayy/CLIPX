import type { Request } from 'express';
import type { JoinedVia, MembershipDto } from '@clipx/contracts';
import type { CampaignMemberModel, Prisma, Tx } from '@clipx/database';
import { sha256Hex } from '@clipx/utilities';
import type { AppContext } from '../../context';
import { audit, outbox } from '../../lib/audit';
import { AppError, iso } from '../../lib/http';
import { loadCampaignForViewer } from '../campaigns/access';
import { invitationOutbox, invitationTopic } from '../campaigns/service';
import {
  blockerError,
  campaignAvailability,
  evaluateCreator,
  factsInclude,
  joinStatusFor,
  loadCreatorContext,
  removedBlocker,
  toFacts,
  type CreatorContext,
} from './eligibility';
import { isUniqueViolation, lockCampaign } from './shared';

export function membershipDto(m: CampaignMemberModel): MembershipDto {
  const pc = (m.joinCheck as { platformConnection?: { source?: unknown } } | null)
    ?.platformConnection;
  const source = typeof pc?.source === 'string' ? pc.source : null;
  return {
    id: m.id,
    campaignId: m.campaignId,
    status: m.status,
    joinedVia: m.joinedVia,
    acceptedRuleVersionId: m.acceptedRuleVersionId,
    joinedAt: iso(m.joinedAt),
    leftAt: m.leftAt ? iso(m.leftAt) : null,
    platformConnection: source ? { source, simulated: source === 'sandbox' } : null,
    version: m.version,
  };
}

/** Existing membership state that blocks a join, checked before anything else. */
export async function assertNotMember(
  db: Pick<Tx, 'campaignMember'>,
  campaignId: string,
  creatorId: string,
) {
  const existing = await db.campaignMember.findUnique({
    where: { campaignId_creatorId: { campaignId, creatorId } },
    select: { status: true },
  });
  if (existing?.status === 'ACTIVE') {
    throw new AppError('ALREADY_JOINED', 'You have already joined this campaign.');
  }
  if (existing?.status === 'REMOVED') throw blockerError(removedBlocker());
}

export interface AdmitInput {
  campaignId: string;
  creator: CreatorContext;
  joinedVia: JoinedVia;
  applicationId?: string;
  invitationId?: string;
  /** Open joins accept PUBLIC campaigns only; applications/invitations any visibility. */
  openJoin?: boolean;
}

/**
 * Create (or re-activate a LEFT) membership inside the caller's transaction after
 * re-validating every MS §17 check under a row lock on the campaign. The lock serializes
 * concurrent joins/accepts, so capacity and duplicate checks cannot race; the unique
 * (campaign_id, creator_id) index is the final guard.
 */
export async function admitCreator(
  tx: Tx,
  req: Request,
  input: AdmitInput,
): Promise<CampaignMemberModel> {
  const { campaignId, creator } = input;
  await lockCampaign(tx, campaignId);
  const fresh = await tx.campaign.findUniqueOrThrow({
    where: { id: campaignId },
    include: factsInclude,
  });
  const facts = toFacts(fresh);
  const now = new Date();
  await assertNotMember(tx, campaignId, creator.userId);
  const availability = campaignAvailability(facts, now);
  if (availability) throw blockerError(availability);
  if (input.openJoin && facts.visibility === 'APPLICATION_ONLY') {
    throw new AppError('APPLICATION_REQUIRED', 'This campaign requires an application.');
  }
  if (input.invitationId && facts.visibility !== 'PRIVATE') {
    // Invitations exist only for private campaigns; after a visibility change they must not
    // bypass the application step (APPLICATION_ONLY) or any other join rule.
    throw new AppError('CONFLICT', 'This invitation is no longer valid.');
  }
  if (input.openJoin && facts.visibility === 'PRIVATE' && !input.invitationId) {
    throw new AppError('NOT_FOUND');
  }
  const activeMembers = await tx.campaignMember.count({
    where: { campaignId, status: 'ACTIVE' },
  });
  const { blocker, snapshot } = evaluateCreator(facts, creator, activeMembers, now);
  if (blocker) throw blockerError(blocker);

  const joinCheck: Prisma.InputJsonObject = { ...snapshot, joinedVia: input.joinedVia };
  const existing = await tx.campaignMember.findUnique({
    where: { campaignId_creatorId: { campaignId, creatorId: creator.userId } },
  });
  const data = {
    status: 'ACTIVE' as const,
    joinedVia: input.joinedVia,
    acceptedRuleVersionId: fresh.activeRuleVersionId,
    joinCheck,
    joinedAt: now,
    leftAt: null,
    ...(input.applicationId ? { applicationId: input.applicationId } : {}),
    ...(input.invitationId ? { invitationId: input.invitationId } : {}),
  };
  let member: CampaignMemberModel;
  if (existing) {
    // SM §7: re-joining after LEFT re-activates the same row.
    member = await tx.campaignMember.update({
      where: { id: existing.id },
      data: { ...data, version: { increment: 1 } },
    });
  } else {
    try {
      member = await tx.campaignMember.create({
        data: { ...data, campaignId, creatorId: creator.userId },
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw new AppError('ALREADY_JOINED', 'You have already joined this campaign.');
      }
      throw e;
    }
  }
  await audit(tx, req, {
    action: existing ? 'campaign.member_rejoined' : 'campaign.member_joined',
    entityType: 'campaign_member',
    entityId: member.id,
    organizationId: fresh.organizationId,
    before: existing ? { status: existing.status } : undefined,
    after: {
      status: 'ACTIVE',
      joinedVia: input.joinedVia,
      creatorId: creator.userId,
      acceptedRuleVersionId: fresh.activeRuleVersionId,
    },
    metadata: {
      platformConnectionSource: (snapshot.platformConnection as { source: string }).source,
    },
  });
  await outbox(tx, 'campaign.member_joined', 'campaign_member', member.id, {
    campaignId,
    creatorId: creator.userId,
    joinedVia: input.joinedVia,
  });
  return member;
}

/** POST /campaigns/:id/join (MS §17 open join; PRIVATE needs a pending assigned invitation). */
export async function joinCampaign(
  ctx: AppContext,
  req: Request,
  campaignId: string,
): Promise<MembershipDto> {
  const uid = req.auth!.userId;
  const { campaign } = await loadCampaignForViewer(ctx, req, { id: campaignId });
  await assertNotMember(ctx.db, campaignId, uid);
  const availability = campaignAvailability(
    toFacts({ ...campaign, platforms: [], requirements: null }),
  );
  if (availability) throw blockerError(availability);
  if (campaign.visibility === 'APPLICATION_ONLY') {
    throw new AppError('APPLICATION_REQUIRED', 'This campaign requires an application.');
  }
  const invitation =
    campaign.visibility === 'PRIVATE'
      ? await ctx.db.campaignInvitation.findFirst({
          where: {
            campaignId,
            creatorId: uid,
            type: 'ASSIGNED',
            status: 'PENDING',
            expiresAt: { gt: new Date() },
          },
        })
      : null;
  if (campaign.visibility === 'PRIVATE' && !invitation) throw new AppError('NOT_FOUND');
  const creator = await loadCreatorContext(ctx, uid);
  const member = await ctx.db.$transaction(async (tx) => {
    const m = await admitCreator(tx, req, {
      campaignId,
      creator,
      joinedVia: invitation ? 'INVITATION' : 'OPEN_JOIN',
      invitationId: invitation?.id,
      openJoin: true,
    });
    if (invitation) await consumeInvitation(tx, req, invitation.id, campaign, m.id);
    return m;
  });
  return membershipDto(member);
}

/**
 * Use one invitation atomically: never beyond max_uses, never after expiry or revocation.
 * ASSIGNED: PENDING -> ACCEPTED (outbox `campaign_invitation.accepted`). LINK: stays PENDING for
 * others and only its use count moves (outbox `campaign_invitation.used`).
 */
async function consumeInvitation(
  tx: Tx,
  req: Request,
  invitationId: string,
  campaign: { id: string; organizationId: string },
  membershipId: string,
) {
  const rows = await tx.$queryRaw<{ type: string; status: string; use_count: number }[]>`
    UPDATE campaign_invitations
       SET use_count = use_count + 1,
           status = CASE WHEN type = 'ASSIGNED' THEN 'ACCEPTED'::campaign_invitation_status ELSE status END
     WHERE id = ${invitationId}::uuid
       AND status = 'PENDING'
       AND expires_at > now()
       AND (max_uses IS NULL OR use_count < max_uses)
     RETURNING type::text AS type, status::text AS status, use_count`;
  const used = rows[0];
  if (rows.length !== 1 || !used) {
    throw new AppError('INVALID_TOKEN', 'This invitation is no longer valid.');
  }
  await audit(tx, req, {
    action: 'campaign.invitation_used',
    entityType: 'campaign_invitation',
    entityId: invitationId,
    organizationId: campaign.organizationId,
    before: { status: 'PENDING', useCount: used.use_count - 1 },
    after: { status: used.status, useCount: used.use_count },
    metadata: { type: used.type, from: 'PENDING', to: used.status },
  });
  const accepted = used.type === 'ASSIGNED';
  await invitationOutbox(
    tx,
    { id: invitationId, campaignId: campaign.id, type: used.type, creatorId: req.auth!.userId },
    'PENDING',
    used.status,
    invitationTopic(accepted ? 'ACCEPTED' : 'USED'),
    { useCount: used.use_count, membershipId },
  );
}

/** POST /campaigns/:id/leave: ACTIVE -> LEFT (SM §7). */
export async function leaveCampaign(
  ctx: AppContext,
  req: Request,
  campaignId: string,
  reason: string | undefined,
): Promise<MembershipDto> {
  const uid = req.auth!.userId;
  const member = await ctx.db.campaignMember.findUnique({
    where: { campaignId_creatorId: { campaignId, creatorId: uid } },
    include: { campaign: { select: { organizationId: true, deletedAt: true } } },
  });
  if (!member || member.campaign.deletedAt) throw new AppError('NOT_FOUND');
  if (member.status !== 'ACTIVE') {
    throw new AppError('CONFLICT', 'You are not an active member of this campaign.', {
      status: member.status,
    });
  }
  const updated = await ctx.db.$transaction(async (tx) => {
    const r = await tx.campaignMember.updateMany({
      where: { id: member.id, status: 'ACTIVE', version: member.version },
      data: { status: 'LEFT', leftAt: new Date(), version: { increment: 1 } },
    });
    if (r.count !== 1)
      throw new AppError('CONFLICT', 'Your membership changed. Reload and try again.');
    await audit(tx, req, {
      action: 'campaign.member_left',
      entityType: 'campaign_member',
      entityId: member.id,
      organizationId: member.campaign.organizationId,
      before: { status: 'ACTIVE' },
      after: { status: 'LEFT' },
      ...(reason ? { metadata: { reason } } : {}),
    });
    await outbox(tx, 'campaign.member_left', 'campaign_member', member.id, {
      campaignId,
      creatorId: uid,
    });
    return tx.campaignMember.findUniqueOrThrow({ where: { id: member.id } });
  });
  return membershipDto(updated);
}

/** GET /campaigns/:id/membership: membership + the viewer's primary action (MS §10.4). */
export async function membershipStatus(ctx: AppContext, req: Request, campaignId: string) {
  const uid = req.auth!.userId;
  const { campaign } = await loadCampaignForViewer(ctx, req, { id: campaignId });
  const now = new Date();
  const [full, member, application, invitation, activeMembers, creator] = await Promise.all([
    ctx.db.campaign.findUniqueOrThrow({ where: { id: campaign.id }, include: factsInclude }),
    ctx.db.campaignMember.findUnique({
      where: { campaignId_creatorId: { campaignId, creatorId: uid } },
    }),
    ctx.db.campaignApplication.findFirst({
      where: { campaignId, creatorId: uid },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, status: true, version: true, createdAt: true },
    }),
    ctx.db.campaignInvitation.findFirst({
      where: {
        campaignId,
        creatorId: uid,
        type: 'ASSIGNED',
        status: 'PENDING',
        expiresAt: { gt: now },
      },
      select: { id: true, expiresAt: true },
    }),
    ctx.db.campaignMember.count({ where: { campaignId, status: 'ACTIVE' } }),
    loadCreatorContext(ctx, uid),
  ]);
  const { joinStatus, joinBlocker } = joinStatusFor(
    toFacts(full),
    creator,
    {
      membership: member?.status ?? null,
      pendingApplication: application?.status === 'PENDING',
      assignedInvitation: !!invitation,
    },
    activeMembers,
    now,
  );
  return {
    campaignId,
    membership: member ? membershipDto(member) : null,
    application: application
      ? {
          id: application.id,
          status: application.status,
          version: application.version,
          createdAt: iso(application.createdAt),
        }
      : null,
    invitation: invitation ? { id: invitation.id, expiresAt: iso(invitation.expiresAt) } : null,
    joinStatus,
    joinBlocker,
  };
}

// ───────────── Invitation acceptance (POST /campaign-invitations/:token/...) ─────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * LINK invitations are addressed by their secret token. ASSIGNED invitations are bound to one
 * creator account, so the creator can also address them by invitation id (the raw token of an
 * assigned invitation is never revealed to anyone).
 */
async function findInvitation(ctx: AppContext, req: Request, tokenOrId: string) {
  const uid = req.auth!.userId;
  const byId = UUID_RE.test(tokenOrId);
  const inv = byId
    ? await ctx.db.campaignInvitation.findFirst({
        where: { id: tokenOrId, type: 'ASSIGNED', creatorId: uid },
        include: { campaign: true },
      })
    : await ctx.db.campaignInvitation.findUnique({
        where: { tokenHash: sha256Hex(tokenOrId) },
        include: { campaign: true },
      });
  const invalid = () =>
    new AppError('INVALID_TOKEN', 'This invitation is invalid, expired or no longer available.');
  if (!inv || inv.campaign.deletedAt) throw byId ? new AppError('NOT_FOUND') : invalid();
  if (inv.type === 'ASSIGNED' && inv.creatorId !== uid) throw invalid();
  if (
    inv.status !== 'PENDING' ||
    inv.expiresAt <= new Date() ||
    (inv.maxUses !== null && inv.useCount >= inv.maxUses)
  ) {
    throw invalid();
  }
  return inv;
}

export async function acceptInvitation(ctx: AppContext, req: Request, tokenOrId: string) {
  const uid = req.auth!.userId;
  const inv = await findInvitation(ctx, req, tokenOrId);
  await assertNotMember(ctx.db, inv.campaignId, uid);
  const availability = campaignAvailability(
    toFacts({ ...inv.campaign, platforms: [], requirements: null }),
  );
  if (availability) throw blockerError(availability);
  const creator = await loadCreatorContext(ctx, uid);
  const member = await ctx.db.$transaction(async (tx) => {
    const m = await admitCreator(tx, req, {
      campaignId: inv.campaignId,
      creator,
      joinedVia: 'INVITATION',
      invitationId: inv.id,
    });
    await consumeInvitation(tx, req, inv.id, inv.campaign, m.id);
    return m;
  });
  return {
    campaign: { id: inv.campaign.id, slug: inv.campaign.slug, title: inv.campaign.title },
    membership: membershipDto(member),
  };
}

/** Assigned invitations move to DECLINED; a shared link stays usable by others. */
export async function declineInvitation(ctx: AppContext, req: Request, tokenOrId: string) {
  const inv = await findInvitation(ctx, req, tokenOrId);
  return ctx.db.$transaction(async (tx) => {
    if (inv.type === 'ASSIGNED') {
      const r = await tx.campaignInvitation.updateMany({
        where: { id: inv.id, status: 'PENDING' },
        data: { status: 'DECLINED' },
      });
      if (r.count !== 1) throw new AppError('INVALID_TOKEN');
    }
    // A shared LINK stays usable by others, so only ASSIGNED invitations change status.
    const to = inv.type === 'ASSIGNED' ? 'DECLINED' : 'PENDING';
    await audit(tx, req, {
      action: 'campaign.invitation_declined',
      entityType: 'campaign_invitation',
      entityId: inv.id,
      organizationId: inv.campaign.organizationId,
      before: { status: 'PENDING' },
      after: { status: to },
      metadata: { type: inv.type, from: 'PENDING', to },
    });
    // Only the ASSIGNED decline is a transition (a LINK keeps its state), so only it is an event.
    if (inv.type === 'ASSIGNED') {
      await invitationOutbox(tx, inv, 'PENDING', 'DECLINED', invitationTopic('DECLINED'));
    }
    return {
      invitationId: inv.id,
      campaignId: inv.campaignId,
      status: inv.type === 'ASSIGNED' ? 'DECLINED' : 'PENDING',
      declined: true,
    };
  });
}
