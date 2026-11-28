import type { Request } from 'express';
import {
  PUBLIC_RESOLVABLE_STATUSES,
  SUSPENSION_VISIBLE_STATUSES,
  type CampaignStatus,
  type OrgPermission,
} from '@clipx/contracts';
import type { CampaignModel as Campaign } from '@clipx/database';
import type { AppContext } from '../../context';
import { AppError } from '../../lib/http';
import { effectiveOrgAccess, hasPlatformPermission, type OrgAccess } from '../../lib/org-access';

export interface CampaignView {
  campaign: Campaign;
  /** Access through the owning organization (member or delegated agency), if any. */
  org: OrgAccess | null;
  /** The viewer is an ACTIVE member (creator) of the campaign. */
  isCreatorMember: boolean;
  /**
   * The viewer gets the platform staff view: admin:campaigns:review, or admin:campaigns:suspend
   * for a campaign in a state it can suspend from or that is suspended (D-035).
   */
  isReviewer: boolean;
}

/**
 * Who may see a campaign (MS §17, D-031):
 * - owning org members and delegated agencies: any state (drafts included);
 * - platform reviewers: any non-deleted, non-draft campaign;
 * - suspend-only staff (risk reviewer, D-035): campaigns in SUSPENSION_VISIBLE_STATUSES;
 * - everyone else: PUBLIC or APPLICATION_ONLY campaigns in a publicly resolvable state;
 * - PRIVATE campaigns: only active creator members and creators with a pending assigned invitation.
 * Anything else is 404, never 403 (no existence leak).
 */
export async function loadCampaignForViewer(
  ctx: AppContext,
  req: Request,
  where: { id: string } | { slug: string },
): Promise<CampaignView> {
  const campaign = await ctx.db.campaign.findFirst({ where: { ...where, deletedAt: null } });
  if (!campaign) throw new AppError('NOT_FOUND');
  const userId = req.auth?.userId;
  const org = userId ? await effectiveOrgAccess(ctx, userId, campaign.organizationId) : null;
  const isReviewer =
    hasPlatformPermission(req, 'admin:campaigns:review') ||
    (hasPlatformPermission(req, 'admin:campaigns:suspend') &&
      SUSPENSION_VISIBLE_STATUSES.includes(campaign.status as CampaignStatus));
  const isCreatorMember = userId
    ? !!(await ctx.db.campaignMember.findFirst({
        where: { campaignId: campaign.id, creatorId: userId, status: 'ACTIVE' },
        select: { id: true },
      }))
    : false;
  const view = { campaign, org, isCreatorMember, isReviewer };
  if (org) return view;
  if (isReviewer && campaign.status !== 'DRAFT') return view;
  const resolvable = PUBLIC_RESOLVABLE_STATUSES.includes(campaign.status as CampaignStatus);
  if (campaign.visibility === 'PRIVATE') {
    if (isCreatorMember) return view;
    if (userId && resolvable) {
      const invited = await ctx.db.campaignInvitation.findFirst({
        where: {
          campaignId: campaign.id,
          creatorId: userId,
          type: 'ASSIGNED',
          status: 'PENDING',
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      });
      if (invited) return view;
    }
    throw new AppError('NOT_FOUND');
  }
  if (resolvable || isCreatorMember) return view;
  throw new AppError('NOT_FOUND');
}

/** Brand-side actions: 404 to outsiders, 403 to org members without the permission. */
export async function requireCampaignOrgPermission(
  ctx: AppContext,
  req: Request,
  campaignId: string,
  permission: OrgPermission,
): Promise<{ campaign: Campaign; org: OrgAccess }> {
  const campaign = await ctx.db.campaign.findFirst({ where: { id: campaignId, deletedAt: null } });
  if (!campaign) throw new AppError('NOT_FOUND');
  const org = await effectiveOrgAccess(ctx, req.auth!.userId, campaign.organizationId);
  if (!org) throw new AppError('NOT_FOUND');
  if (!org.permissions.has(permission)) throw new AppError('PERMISSION_DENIED');
  return { campaign, org };
}
