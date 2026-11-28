import { Router } from 'express';
import { z } from 'zod';
import {
  CAMPAIGN_STATUSES,
  SUSPENSION_VISIBLE_STATUSES,
  adminDecisionSchema,
  pageQuerySchema,
} from '@clipx/contracts';
import type { AppContext } from '../../context';
import { requireCapability } from '../../lib/capabilities';
import { AppError, iso, parse, send } from '../../lib/http';
import { hasPlatformPermission } from '../../lib/org-access';
import { withIdempotency } from '../../lib/idempotency';
import { requireAuth, requirePlatformPermission, requireRecentAuth } from '../../middleware/auth';
import { campaignDetail } from './detail';
import * as svc from './service';

const idParam = z.object({ id: z.uuid() });
const queueQuery = pageQuerySchema
  .extend({
    cursor: z.uuid().optional(),
    // Reviewers never see drafts (they are private to the organization).
    status: z
      .enum(CAMPAIGN_STATUSES)
      .refine((s) => s !== 'DRAFT', 'Drafts are not reviewable')
      .default('PENDING_REVIEW'),
  })
  .strict();

/**
 * Admin campaign review (MS §38, D-026, D-035), mounted at /api/v1/admin/campaigns.
 * Mutations: ADMIN_APPROVALS_ENABLED gate first (off = 403 FEATURE_DISABLED), then the
 * permission (approve, reject, reinstate: admin:campaigns:review; suspend:
 * admin:campaigns:suspend), then recent re-authentication (D-019), then the body (a reason is
 * required for every decision). Staff who belong to the campaign's organization are refused
 * (conflict of interest).
 */
export function adminCampaignRoutes(ctx: AppContext): Router {
  const r = Router();

  // Reviewers see every non-draft state. A suspend-only holder (risk reviewer, D-035) sees
  // only the states it can suspend from, plus SUSPENDED; any other filter is refused.
  const canList = (req: Parameters<typeof hasPlatformPermission>[0]) =>
    hasPlatformPermission(req, 'admin:campaigns:review') ||
    hasPlatformPermission(req, 'admin:campaigns:suspend');
  r.get('/', requireAuth, async (req, res) => {
    if (!canList(req)) throw new AppError('PERMISSION_DENIED');
    const { limit, cursor, status } = parse(queueQuery, req.query);
    if (
      !hasPlatformPermission(req, 'admin:campaigns:review') &&
      !SUSPENSION_VISIBLE_STATUSES.includes(status)
    ) {
      throw new AppError(
        'PERMISSION_DENIED',
        'Your role can only see campaigns that can be suspended or are suspended.',
        { allowedStatuses: SUSPENSION_VISIBLE_STATUSES },
      );
    }
    const rows = await ctx.db.campaign.findMany({
      where: { status, deletedAt: null },
      include: {
        organization: { select: { id: true, name: true } },
        brand: { select: { id: true, name: true } },
      },
      orderBy: [{ submittedForReviewAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, limit);
    send(
      req,
      res,
      200,
      page.map((c) => ({
        id: c.id,
        slug: c.slug,
        title: c.title,
        status: c.status,
        visibility: c.visibility,
        contentType: c.contentType,
        rewardModel: c.rewardModel,
        requestedRewardBudgetMinor: c.requestedRewardBudgetMinor?.toString() ?? null,
        currency: c.currency,
        organization: c.organization,
        brand: c.brand,
        submittedForReviewAt: c.submittedForReviewAt ? iso(c.submittedForReviewAt) : null,
        reviewedAt: c.reviewedAt ? iso(c.reviewedAt) : null,
        version: c.version,
      })),
      { limit, nextCursor: rows.length > limit ? page[page.length - 1]!.id : null },
    );
  });

  const guardsFor = (decision: 'approve' | 'reject' | 'suspend' | 'reinstate') => [
    requireCapability(ctx, 'ADMIN_APPROVALS_ENABLED', null, 'disabled'),
    requirePlatformPermission(
      decision === 'suspend' ? 'admin:campaigns:suspend' : 'admin:campaigns:review',
    ),
    requireRecentAuth(ctx),
  ];
  for (const decision of ['approve', 'reject', 'suspend', 'reinstate'] as const) {
    r.post(`/:id/${decision}`, ...guardsFor(decision), async (req, res) => {
      const { id } = parse(idParam, req.params);
      const c = await ctx.db.campaign.findFirst({
        where: { id, deletedAt: null, status: { not: 'DRAFT' } },
      });
      if (!c) throw new AppError('NOT_FOUND');
      const body = parse(adminDecisionSchema, req.body ?? {});
      const result = await withIdempotency(
        ctx,
        req,
        async (tx) => {
          await svc.adminDecision(ctx, tx, { userId: req.auth!.userId, req }, c, decision, body);
          return {
            status: 200,
            body: await campaignDetail(ctx, tx, id, { access: 'reviewer', isCreatorMember: false }),
          };
        },
        { required: false },
      );
      if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
      send(req, res, result.status, result.body);
    });
  }

  return r;
}
