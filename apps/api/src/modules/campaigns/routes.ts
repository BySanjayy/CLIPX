import { brandFeedRows, PLATFORM_TEAM_NAME } from '../../lib/actors';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  campaignDraftPatchSchema,
  createCampaignSchema,
  pageQuerySchema,
  submitForReviewSchema,
  transitionSchema,
  type OrgPermission,
} from '@clipx/contracts';
import { FAN_OUT_TX, type CampaignModel, type Tx } from '@clipx/database';
import type { AppContext } from '../../context';
import { audit } from '../../lib/audit';
import { fundingGate, requireCapability } from '../../lib/capabilities';
import { AppError, iso, parse, send } from '../../lib/http';
import { withIdempotency, type IdempotentResult } from '../../lib/idempotency';
import { requireOrgAccess } from '../../lib/org-access';
import { requireAuth, requireVerifiedEmail } from '../../middleware/auth';
import { sendFileContent, toFileDto } from '../files/routes';
import { loadCampaignForViewer, requireCampaignOrgPermission, type CampaignView } from './access';
import { isBuilderComplete } from './builder';
import { orgDetail, viewDetail } from './detail';
import {
  BUDGET_READ_PERMISSION,
  PHASE3_AVAILABILITY,
  budgetVisibleTo,
  toFundingDto,
  toRuleVersionDto,
  toSandboxFundingDto,
} from './dto';
import * as svc from './service';

export { adminCampaignRoutes } from './admin';

const idParam = z.object({ id: z.uuid() });
const assetParam = z.object({ id: z.uuid(), assetId: z.uuid() });
const slugParam = z.object({
  slug: z
    .string()
    .max(100)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
});
const assetBodySchema = z.strictObject({
  fileId: z.uuid(),
  kind: z.enum(svc.ASSET_KINDS),
  access: z.enum(svc.ASSET_ACCESS).default('MEMBERS_ONLY'),
});
const emptyBodySchema = z.strictObject({});
const pageQuery = pageQuerySchema.extend({ cursor: z.uuid().optional() }).strict();

const actorOf = (req: Request): svc.Actor => ({ userId: req.auth!.userId, req });

function sendResult<T>(req: Request, res: Response, result: IdempotentResult<T>) {
  if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
  send(req, res, result.status, result.body);
}

function ifMatchVersion(req: Request): number {
  const v = Number(req.get('if-match')?.replace(/^W\//, '').replace(/"/g, ''));
  if (!Number.isInteger(v) || v < 1 || v > 2_147_483_647) {
    throw new AppError(
      'VALIDATION_FAILED',
      'If-Match header with the current version is required.',
      { fields: { 'If-Match': 'Required' } },
    );
  }
  return v;
}

/** CSV cell: quoted when needed; formula-looking values neutralised (CSV injection). */
function csvCell(v: unknown): string {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Campaign API (MS §35) mounted at /api/v1/campaigns after the discovery router, which owns
 * GET /, join/leave/membership, applications and invitations.
 */
export function campaignRoutes(ctx: AppContext): Router {
  const r = Router();

  // ───────────── create and read ─────────────

  r.post('/', requireAuth, requireVerifiedEmail, async (req, res) => {
    const input = parse(createCampaignSchema, req.body);
    const access = await requireOrgAccess(ctx, req, input.organizationId, 'campaign:create');
    const result = await withIdempotency(ctx, req, async (tx) => {
      const c = await svc.createDraft(tx, actorOf(req), input.organizationId, input.title);
      return { status: 201, body: await orgDetail(ctx, tx, c.id, access) };
    });
    sendResult(req, res, result);
  });

  r.get('/by-slug/:slug', async (req, res) => {
    const { slug } = parse(slugParam, req.params);
    send(req, res, 200, await viewDetail(ctx, await loadCampaignForViewer(ctx, req, { slug })));
  });

  r.get('/:id', async (req, res) => {
    const { id } = parse(idParam, req.params);
    send(req, res, 200, await viewDetail(ctx, await loadCampaignForViewer(ctx, req, { id })));
  });

  // ───────────── builder (MS §15, D-027) ─────────────

  r.patch('/:id', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { campaign, org } = await requireCampaignOrgPermission(ctx, req, id, 'campaign:read');
    const ifMatch = ifMatchVersion(req);
    const patch = parse(campaignDraftPatchSchema, req.body ?? {});
    const { saved, body } = await ctx.db.$transaction(async (tx) => {
      const saved = await svc.saveDraft(tx, actorOf(req), org, campaign, ifMatch, patch);
      return { saved, body: await orgDetail(ctx, tx, id, org) };
    });
    res.setHeader('ETag', `"${saved.version}"`);
    send(req, res, 200, body);
  });

  r.get('/:id/builder-status', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { campaign } = await requireCampaignOrgPermission(ctx, req, id, 'campaign:read');
    const steps = await svc.currentBuilderStatus(ctx.db, id);
    send(req, res, 200, {
      campaignId: id,
      status: campaign.status,
      version: campaign.version,
      complete: isBuilderComplete(steps),
      steps,
    });
  });

  r.delete('/:id', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { campaign } = await requireCampaignOrgPermission(ctx, req, id, 'campaign:update');
    await ctx.db.$transaction((tx) => svc.softDeleteDraft(tx, actorOf(req), campaign));
    res.status(204).end();
  });

  r.post('/:id/duplicate', requireAuth, requireVerifiedEmail, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { campaign, org } = await requireCampaignOrgPermission(ctx, req, id, 'campaign:create');
    parse(emptyBodySchema, req.body ?? {});
    const result = await withIdempotency(ctx, req, async (tx) => {
      const copy = await svc.duplicateCampaign(tx, actorOf(req), org, campaign);
      return { status: 201, body: await orgDetail(ctx, tx, copy.id, org) };
    });
    sendResult(req, res, result);
  });

  // ───────────── lifecycle (STATE_MACHINES §1) ─────────────

  /** Lifecycle actions need campaign:publish; optional Idempotency-Key makes retries safe. */
  const lifecycle = <S extends z.ZodType>(
    path: string,
    schema: S,
    run: (tx: Tx, req: Request, c: CampaignModel, body: z.infer<S>) => Promise<unknown>,
  ) =>
    r.post(`/:id/${path}`, requireAuth, async (req, res) => {
      const { id } = parse(idParam, req.params);
      const { campaign, org } = await requireCampaignOrgPermission(
        ctx,
        req,
        id,
        'campaign:publish',
      );
      const body = parse(schema, req.body ?? {});
      const result = await withIdempotency(
        ctx,
        req,
        async (tx) => {
          await run(tx, req, campaign, body);
          return { status: 200, body: await orgDetail(ctx, tx, id, org) };
        },
        // Pause, resume and close notify members or invitees in batches (D-039 F2, F4).
        { required: false, tx: FAN_OUT_TX },
      );
      sendResult(req, res, result);
    });

  lifecycle('submit-for-review', submitForReviewSchema, (tx, req, c, b) =>
    svc.submitForReview(tx, actorOf(req), c, b.expectedVersion),
  );
  lifecycle('publish', transitionSchema, (tx, req, c, b) =>
    svc.publishCampaign(ctx, tx, actorOf(req), c, { ...b, mode: 'publish' }),
  );
  lifecycle('schedule', transitionSchema, (tx, req, c, b) =>
    svc.publishCampaign(ctx, tx, actorOf(req), c, { ...b, mode: 'schedule' }),
  );
  for (const action of ['pause', 'resume', 'close-submissions', 'cancel', 'archive'] as const) {
    lifecycle(action, transitionSchema, (tx, req, c, b) =>
      svc.brandTransition(tx, actorOf(req), c, action, b),
    );
  }
  /** C12 (SUBMISSIONS_CLOSED -> SETTLING) needs Phase 3 settlement. */
  r.post('/:id/end', requireAuth, async (req) => {
    const { id } = parse(idParam, req.params);
    await requireCampaignOrgPermission(ctx, req, id, 'campaign:publish');
    throw new AppError(
      'FEATURE_DISABLED',
      'Ending a campaign needs settlement, which arrives in Phase 3.',
    );
  });

  // ───────────── rules (BR-208) ─────────────

  r.get('/:id/rules', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const view = await loadCampaignForViewer(ctx, req, { id });
    const v = view.campaign.activeRuleVersionId
      ? await ctx.db.campaignRuleVersion.findUnique({
          where: { id: view.campaign.activeRuleVersionId },
        })
      : null;
    const hideBudget = !!view.org && !budgetVisibleTo(view.org.permissions, view.campaign);
    send(req, res, 200, v ? toRuleVersionDto(v, !!view.org, hideBudget) : null);
  });

  r.get('/:id/rule-versions', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { campaign, org } = await requireCampaignOrgPermission(ctx, req, id, 'campaign:read');
    const hideBudget = !budgetVisibleTo(org.permissions, campaign);
    const versions = await ctx.db.campaignRuleVersion.findMany({
      where: { campaignId: id },
      orderBy: { versionNumber: 'desc' },
      take: 200,
    });
    send(
      req,
      res,
      200,
      versions.map((v) => toRuleVersionDto(v, true, hideBudget)),
    );
  });

  // ───────────── assets (D-025: only clean files are served) ─────────────

  /** Members-only assets: organization viewers, reviewers and active creator members. */
  const seesMembersOnly = (v: CampaignView) => !!v.org || v.isReviewer || v.isCreatorMember;

  r.get('/:id/assets', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const view = await loadCampaignForViewer(ctx, req, { id });
    const assets = await ctx.db.campaignAsset.findMany({
      where: {
        campaignId: id,
        deletedAt: null,
        ...(seesMembersOnly(view) ? {} : { access: 'PUBLIC' as const }),
        file: view.org ? { deletedAt: null } : { deletedAt: null, scanStatus: 'clean' as const },
      },
      include: { file: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 200,
    });
    send(
      req,
      res,
      200,
      assets.map((a) => ({
        id: a.id,
        kind: a.kind,
        access: a.access,
        createdAt: iso(a.createdAt),
        file: toFileDto(a.file),
      })),
    );
  });

  r.post('/:id/assets', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { campaign } = await requireCampaignOrgPermission(ctx, req, id, 'campaign:update');
    const input = parse(assetBodySchema, req.body ?? {});
    const result = await withIdempotency(
      ctx,
      req,
      async (tx) => {
        const a = await svc.addAsset(tx, actorOf(req), campaign, input);
        return {
          status: 201,
          body: {
            id: a.id,
            kind: a.kind,
            access: a.access,
            createdAt: iso(a.createdAt),
            file: toFileDto(a.file),
          },
        };
      },
      { required: false },
    );
    sendResult(req, res, result);
  });

  r.delete('/:id/assets/:assetId', requireAuth, async (req, res) => {
    const { id, assetId } = parse(assetParam, req.params);
    const { campaign } = await requireCampaignOrgPermission(ctx, req, id, 'campaign:update');
    await ctx.db.$transaction((tx) => svc.removeAsset(tx, actorOf(req), campaign, assetId));
    res.status(204).end();
  });

  r.get('/:id/assets/:assetId/content', async (req, res) => {
    const { id, assetId } = parse(assetParam, req.params);
    const view = await loadCampaignForViewer(ctx, req, { id });
    const asset = await ctx.db.campaignAsset.findFirst({
      where: { id: assetId, campaignId: id, deletedAt: null, file: { deletedAt: null } },
      include: { file: true },
    });
    if (!asset) throw new AppError('NOT_FOUND');
    if (asset.access !== 'PUBLIC' && !seesMembersOnly(view)) throw new AppError('NOT_FOUND');
    if (!view.org && asset.file.scanStatus !== 'clean') throw new AppError('NOT_FOUND');
    await sendFileContent(res, asset.file);
  });

  // ───────────── budget and money placeholders ─────────────

  // D-035 (PERMISSIONS_MATRIX §4.1): budget, budget history, pricing, analytics, activity and
  // export need analytics:read (campaign_budget:read / campaign_analytics:read): owners,
  // admins, analysts and delegated agency owners/managers; not moderators or members.
  r.get('/:id/budget', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { campaign } = await requireCampaignOrgPermission(ctx, req, id, BUDGET_READ_PERMISSION);
    const funding = await (
      await fundingGate(ctx)
    ).getStatus(id, campaign.requestedRewardBudgetMinor);
    send(req, res, 200, {
      campaignId: id,
      currency: campaign.currency,
      requestedRewardBudgetMinor: campaign.requestedRewardBudgetMinor?.toString() ?? null,
      funding: toFundingDto(funding),
      committedMinor: null,
      rewardedMinor: null,
      remainingMinor: null,
      availability: PHASE3_AVAILABILITY,
    });
  });

  /** D-028: fee, tax and processing values are never invented; they are unconfigured. */
  r.get('/:id/pricing-estimate', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { campaign } = await requireCampaignOrgPermission(ctx, req, id, BUDGET_READ_PERMISSION);
    const unconfigured = { status: 'unconfigured' as const, amountMinor: null };
    send(req, res, 200, {
      campaignId: id,
      currency: campaign.currency,
      rewardModel: campaign.rewardModel,
      rewardRules: campaign.rewardRules,
      requestedRewardBudgetMinor: campaign.requestedRewardBudgetMinor?.toString() ?? null,
      platformFee: unconfigured,
      taxes: unconfigured,
      processingCharges: unconfigured,
      totalPayable: unconfigured,
      note: 'Platform fees, taxes and processing charges are not configured yet. This is not a quote.',
    });
  });

  const gated = (method: 'get' | 'post', path: string, permission: OrgPermission, phase: string) =>
    r[method](`/:id/${path}`, requireAuth, async (req) => {
      const { id } = parse(idParam, req.params);
      await requireCampaignOrgPermission(ctx, req, id, permission);
      throw new AppError('FEATURE_DISABLED', `This is available from ${phase}.`, { phase });
    });
  gated('get', 'budget-history', BUDGET_READ_PERMISSION, 'Phase 3');
  gated('get', 'analytics', 'analytics:read', 'Phase 3');
  for (const p of ['funding/quote', 'funding/order', 'topups/quote', 'topups/order']) {
    gated('post', p, 'campaign:read', 'Phase 4');
  }

  // ───────────── creators, activity, export ─────────────

  const memberQuery = pageQuery.extend({
    status: z.enum(['ACTIVE', 'LEFT', 'REMOVED']).optional(),
  });

  r.get('/:id/creators', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    await requireCampaignOrgPermission(ctx, req, id, 'campaign:read');
    const { limit, cursor, status } = parse(memberQuery, req.query);
    const rows = await ctx.db.campaignMember.findMany({
      where: { campaignId: id, ...(status ? { status } : {}) },
      include: {
        creator: { select: { creatorProfile: { select: { handle: true, displayName: true } } } },
        acceptedRuleVersion: { select: { versionNumber: true } },
      },
      orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, limit);
    send(
      req,
      res,
      200,
      page.map((m) => ({
        id: m.id,
        creatorId: m.creatorId,
        displayName:
          m.creator.creatorProfile?.displayName ?? m.creator.creatorProfile?.handle ?? 'Creator',
        handle: m.creator.creatorProfile?.handle ?? null,
        status: m.status,
        joinedVia: m.joinedVia,
        joinedAt: iso(m.joinedAt),
        leftAt: m.leftAt ? iso(m.leftAt) : null,
        acceptedRuleVersionNumber: m.acceptedRuleVersion?.versionNumber ?? null,
      })),
      { limit, nextCursor: rows.length > limit ? page[page.length - 1]!.id : null },
    );
  });

  r.get('/:id/activity', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { campaign, org } = await requireCampaignOrgPermission(ctx, req, id, 'analytics:read');
    const { limit, cursor } = parse(pageQuery, req.query);
    // Same rule as the organization feed: before/after snapshots only for direct members
    // who can change the organization; never IP or user agent.
    const showSnapshots = org.via === 'member' && org.permissions.has('org:update');
    const rows = await ctx.db.auditLog.findMany({
      where: { entityType: 'campaign', entityId: id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      // No IP address, user agent or request internals (MS §45).
      select: {
        id: true,
        action: true,
        actorUserId: true,
        actorType: true,
        before: true,
        after: true,
        metadata: true,
        createdAt: true,
      },
    });
    const page = rows.slice(0, limit);
    // Same identities as the organization feed (lib/actors.ts): staff as "Platform team" (no
    // id), also for past admin rows of former staff; creators by public profile name only.
    // Snapshots never carry a staff user id: metadata.initiatedByUserId (P-6) is returned as
    // metadata.initiatedBy, resolved by the same rules.
    const viewOf = await brandFeedRows(ctx.db, campaign.organizationId, page, {
      snapshots: showSnapshots,
    });
    send(
      req,
      res,
      200,
      page.map((a) => {
        const view = viewOf(a);
        const who = view.actor;
        return {
          id: a.id,
          action: a.action,
          actor:
            who.kind === 'none'
              ? { userId: null, displayName: null, type: a.actorType }
              : who.kind === 'staff'
                ? { userId: null, displayName: PLATFORM_TEAM_NAME, type: 'staff' }
                : { userId: who.userId, displayName: who.displayName, type: a.actorType },
          before: view.before,
          after: view.after,
          metadata: view.metadata,
          createdAt: iso(a.createdAt),
        };
      }),
      { limit, nextCursor: rows.length > limit ? page[page.length - 1]!.id : null },
    );
  });

  r.get('/:id/export', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { campaign } = await requireCampaignOrgPermission(ctx, req, id, 'analytics:read');
    const members = await ctx.db.campaignMember.findMany({
      where: { campaignId: id },
      include: {
        creator: { select: { creatorProfile: { select: { handle: true, displayName: true } } } },
        acceptedRuleVersion: { select: { versionNumber: true } },
      },
      orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
      take: 10_000,
    });
    const header = [
      'member_id',
      'creator_id',
      'display_name',
      'handle',
      'status',
      'joined_via',
      'joined_at',
      'left_at',
      'accepted_rule_version',
    ];
    const lines = [header.join(',')].concat(
      members.map((m) =>
        [
          m.id,
          m.creatorId,
          m.creator.creatorProfile?.displayName ?? m.creator.creatorProfile?.handle ?? 'Creator',
          m.creator.creatorProfile?.handle ?? '',
          m.status,
          m.joinedVia,
          iso(m.joinedAt),
          m.leftAt ? iso(m.leftAt) : '',
          m.acceptedRuleVersion?.versionNumber ?? '',
        ]
          .map(csvCell)
          .join(','),
      ),
    );
    await ctx.db.$transaction((tx) =>
      audit(tx, req, {
        action: 'campaign.creators_exported',
        entityType: 'campaign',
        entityId: id,
        organizationId: campaign.organizationId,
        metadata: { rows: members.length, format: 'csv' },
      }),
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="campaign-${campaign.slug}-creators.csv"`,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).send(`${lines.join('\r\n')}\r\n`);
  });

  // ───────────── simulated funding (D-022) ─────────────

  r.post(
    '/:id/sandbox-funding',
    requireCapability(ctx, 'SANDBOX_FUNDING_ENABLED', 'sandbox.funding', 'not_found'),
    requireAuth,
    async (req, res) => {
      const { id } = parse(idParam, req.params);
      await requireCampaignOrgPermission(ctx, req, id, 'billing:fund');
      parse(emptyBodySchema, req.body ?? {});
      const result = await withIdempotency(ctx, req, async (tx) => {
        const c = await tx.campaign.findFirst({ where: { id, deletedAt: null } });
        if (!c) throw new AppError('NOT_FOUND');
        const record = await svc.recordSandboxFunding(ctx, tx, actorOf(req), c);
        return { status: 201, body: toSandboxFundingDto(record) };
      });
      sendResult(req, res, result);
    },
  );

  return r;
}
