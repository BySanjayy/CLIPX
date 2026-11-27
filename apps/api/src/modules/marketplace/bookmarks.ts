import type { Request } from 'express';
import { z } from 'zod';
import { PUBLIC_RESOLVABLE_STATUSES, type MembershipStatus, type PageMeta } from '@clipx/contracts';
import type { AppContext } from '../../context';
import { iso } from '../../lib/http';
import { loadCampaignForViewer } from '../campaigns/access';
import { buildCards } from './discovery';
import { loadCreatorContext } from './eligibility';
import { membershipDto } from './joining';
import {
  campaignSummary,
  decodeCursor,
  encodeCursor,
  idCursorArgs,
  idPage,
  summaryInclude,
} from './shared';

const bookmarkCursorSchema = z.strictObject({ campaignId: z.uuid() });

/**
 * GET /creators/me/bookmarks. Only campaigns the viewer can still see are returned: a saved
 * campaign that became private, unpublished or deleted silently drops out.
 */
export async function myBookmarks(
  ctx: AppContext,
  req: Request,
  q: { limit: number; cursor?: string },
) {
  const uid = req.auth!.userId;
  const after = q.cursor ? decodeCursor(bookmarkCursorSchema, q.cursor) : null;
  const rows = await ctx.db.campaignBookmark.findMany({
    where: {
      creatorId: uid,
      campaign: {
        deletedAt: null,
        OR: [
          {
            visibility: { in: ['PUBLIC', 'APPLICATION_ONLY'] },
            status: { in: [...PUBLIC_RESOLVABLE_STATUSES] },
          },
          { members: { some: { creatorId: uid, status: 'ACTIVE' } } },
        ],
      },
    },
    orderBy: [{ createdAt: 'desc' }, { campaignId: 'desc' }],
    take: q.limit + 1,
    ...(after
      ? {
          cursor: { creatorId_campaignId: { creatorId: uid, campaignId: after.campaignId } },
          skip: 1,
        }
      : {}),
  });
  const page = rows.slice(0, q.limit);
  const meta: PageMeta = {
    limit: q.limit,
    nextCursor:
      rows.length > q.limit
        ? encodeCursor({ campaignId: page[page.length - 1]!.campaignId })
        : null,
  };
  const viewer = await loadCreatorContext(ctx, uid);
  const cards = await buildCards(
    ctx,
    page.map((b) => b.campaignId),
    viewer,
  );
  const cardOf = new Map(cards.map((c) => [c.id, c]));
  const data = page.flatMap((b) => {
    const campaign = cardOf.get(b.campaignId);
    return campaign ? [{ savedAt: iso(b.createdAt), campaign }] : [];
  });
  return { data, meta };
}

/** POST /creators/me/bookmarks/:campaignId (idempotent; the campaign must be visible). */
export async function addBookmark(ctx: AppContext, req: Request, campaignId: string) {
  const uid = req.auth!.userId;
  const { campaign } = await loadCampaignForViewer(ctx, req, { id: campaignId });
  const r = await ctx.db.campaignBookmark.createMany({
    data: [{ creatorId: uid, campaignId: campaign.id }],
    skipDuplicates: true,
  });
  const row = await ctx.db.campaignBookmark.findUniqueOrThrow({
    where: { creatorId_campaignId: { creatorId: uid, campaignId: campaign.id } },
  });
  return { created: r.count === 1, body: { campaignId: campaign.id, savedAt: iso(row.createdAt) } };
}

/** DELETE /creators/me/bookmarks/:campaignId (idempotent). */
export async function removeBookmark(ctx: AppContext, req: Request, campaignId: string) {
  await ctx.db.campaignBookmark.deleteMany({ where: { creatorId: req.auth!.userId, campaignId } });
}

/** GET /creators/me/campaigns: the viewer's memberships with a campaign summary. */
export async function myCampaigns(
  ctx: AppContext,
  req: Request,
  q: { status?: MembershipStatus; limit: number; cursor?: string },
) {
  const rows = await ctx.db.campaignMember.findMany({
    where: { creatorId: req.auth!.userId, ...(q.status ? { status: q.status } : {}) },
    include: { campaign: { include: summaryInclude } },
    orderBy: [{ joinedAt: 'desc' }, { id: 'desc' }],
    take: q.limit + 1,
    ...idCursorArgs(q.cursor),
  });
  const { page, meta } = idPage(rows, q.limit);
  return {
    data: page.map((m) => ({
      membership: membershipDto(m),
      campaign: campaignSummary(m.campaign),
    })),
    meta,
  };
}
