import type { OrgPermission } from '@clipx/contracts';
import type { PrismaClient, Tx } from '@clipx/database';
import type { AppContext } from '../../context';
import type { OrgAccess } from '../../lib/org-access';
import type { CampaignView } from './access';
import { builderStatus, minRewardBudgetMinor } from './builder';
import { loadAggregate, toCampaignDto, type ViewerAccess } from './dto';
import { fundingGateOn } from './service';

/** Campaign detail for one viewer (MS §35). Builder status only for org viewers/reviewers. */
export async function campaignDetail(
  ctx: AppContext,
  db: Tx | PrismaClient,
  id: string,
  viewer: { access: ViewerAccess; isCreatorMember: boolean; permissions?: Set<OrgPermission> },
) {
  const agg = await loadAggregate(db, id);
  const funding = await (
    await fundingGateOn(ctx, db)
  ).getStatus(id, agg.requestedRewardBudgetMinor);
  const activeCreators = await db.campaignMember.count({
    where: { campaignId: id, status: 'ACTIVE' },
  });
  const builder =
    viewer.access === 'public'
      ? undefined
      : builderStatus(
          {
            campaign: agg,
            requirements: agg.requirements,
            platforms: agg.platforms.map((p) => p.platform),
          },
          { now: new Date(), minBudget: await minRewardBudgetMinor(db) },
        );
  return toCampaignDto(agg, { ...viewer, funding, activeCreators, builder });
}

export const orgDetail = (ctx: AppContext, db: Tx | PrismaClient, id: string, org: OrgAccess) =>
  campaignDetail(ctx, db, id, {
    access: 'organization',
    isCreatorMember: false,
    permissions: org.permissions,
  });

export function viewDetail(ctx: AppContext, view: CampaignView) {
  const access: ViewerAccess = view.org ? 'organization' : view.isReviewer ? 'reviewer' : 'public';
  return campaignDetail(ctx, ctx.db, view.campaign.id, {
    access,
    isCreatorMember: view.isCreatorMember,
    ...(view.org ? { permissions: view.org.permissions } : {}),
  });
}
