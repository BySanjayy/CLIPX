import type { Request } from 'express';
import type {
  ApplicationDto,
  ApplicationStatus,
  CreateApplicationRequest,
  PageMeta,
} from '@clipx/contracts';
import type { Prisma, Tx } from '@clipx/database';
import type { AppContext } from '../../context';
import { audit, outbox } from '../../lib/audit';
import { AppError, iso } from '../../lib/http';
import { withIdempotency } from '../../lib/idempotency';
import { notify, type NotifyInput } from '../../lib/notify';
import { effectiveOrgAccess } from '../../lib/org-access';
import { loadCampaignForViewer, requireCampaignOrgPermission } from '../campaigns/access';
import {
  blockerError,
  campaignAvailability,
  evaluateCreator,
  factsInclude,
  loadCreatorContext,
  toFacts,
} from './eligibility';
import { admitCreator, assertNotMember } from './joining';
import {
  campaignSummary,
  idCursorArgs,
  idPage,
  isUniqueViolation,
  lockCampaign,
  summaryInclude,
} from './shared';

const applicationInclude = {
  campaign: { include: summaryInclude },
  // Reviewers see the public profile name or handle, never the account name (D-032 F3), so
  // the account name is not even loaded.
  creator: {
    select: {
      id: true,
      creatorProfile: { select: { handle: true, displayName: true } },
    },
  },
} as const;

type ApplicationRow = Prisma.CampaignApplicationGetPayload<{ include: typeof applicationInclude }>;

export function applicationDto(a: ApplicationRow): ApplicationDto {
  const answers = Array.isArray(a.answers)
    ? (a.answers as { question?: unknown; answer?: unknown }[]).map((x) => ({
        question: String(x?.question ?? ''),
        answer: String(x?.answer ?? ''),
      }))
    : [];
  return {
    id: a.id,
    campaignId: a.campaignId,
    campaign: campaignSummary(a.campaign),
    creator: {
      id: a.creator.id,
      handle: a.creator.creatorProfile?.handle ?? null,
      displayName:
        a.creator.creatorProfile?.displayName ?? a.creator.creatorProfile?.handle ?? 'Creator',
    },
    message: a.message,
    portfolioUrls: a.portfolioUrls,
    relevantPlatform: a.relevantPlatform,
    experience: a.experience,
    answers,
    status: a.status,
    declineReason: a.declineReason,
    decidedAt: a.decidedAt ? iso(a.decidedAt) : null,
    expiresAt: a.expiresAt ? iso(a.expiresAt) : null,
    createdAt: iso(a.createdAt),
    updatedAt: iso(a.updatedAt),
    version: a.version,
  };
}

const REVIEWER_ROLES = ['brand_owner', 'brand_admin', 'agency_owner'];

/** In-app + email notification to the campaign organization's owners and admins. */
async function notifyOrgReviewers(
  tx: Tx,
  organizationId: string,
  input: Omit<NotifyInput, 'userId'>,
) {
  const reviewers = await tx.organizationMember.findMany({
    where: { organizationId, role: { key: { in: REVIEWER_ROLES } } },
    select: { userId: true },
  });
  for (const r of reviewers) await notify(tx, { ...input, userId: r.userId });
}

/** A1 (STATE_MACHINES §2): POST /campaigns/:id/applications. Idempotency-Key required. */
export async function createApplication(
  ctx: AppContext,
  req: Request,
  campaignId: string,
  input: CreateApplicationRequest,
) {
  const uid = req.auth!.userId;
  return withIdempotency(ctx, req, async (tx) => {
    const { campaign } = await loadCampaignForViewer(ctx, req, { id: campaignId });
    await assertNotMember(tx, campaignId, uid);
    const full = await tx.campaign.findUniqueOrThrow({
      where: { id: campaignId },
      include: factsInclude,
    });
    const facts = toFacts(full);
    const availability = campaignAvailability(facts);
    if (availability) throw blockerError(availability);
    if (campaign.visibility !== 'APPLICATION_ONLY') {
      throw new AppError(
        'CONFLICT',
        campaign.visibility === 'PUBLIC'
          ? 'This campaign does not take applications. Join it directly.'
          : 'This campaign does not take applications.',
      );
    }
    const pending = await tx.campaignApplication.findFirst({
      where: { campaignId, creatorId: uid, status: 'PENDING' },
      select: { id: true },
    });
    if (pending) {
      throw new AppError('CONFLICT', 'You already have a pending application for this campaign.', {
        applicationId: pending.id,
      });
    }
    const creator = await loadCreatorContext(ctx, uid);
    const activeMembers = await tx.campaignMember.count({
      where: { campaignId, status: 'ACTIVE' },
    });
    const { blocker } = evaluateCreator(facts, creator, activeMembers);
    if (blocker) throw blockerError(blocker);

    const questions = full.applicationQuestions;
    if (input.answers.length !== questions.length) {
      throw new AppError('VALIDATION_FAILED', 'Answer every application question.', {
        fields: { answers: `Expected ${questions.length} answer(s)` },
      });
    }
    if (input.relevantPlatform && !facts.platforms.includes(input.relevantPlatform)) {
      throw new AppError('VALIDATION_FAILED', undefined, {
        fields: { relevantPlatform: 'Choose one of the campaign platforms' },
      });
    }
    let created;
    try {
      created = await tx.campaignApplication.create({
        data: {
          campaignId,
          creatorId: uid,
          message: input.message,
          portfolioUrls: input.portfolioUrls,
          relevantPlatform: input.relevantPlatform ?? null,
          experience: input.experience ?? null,
          answers: questions.map((question, i) => ({ question, answer: input.answers[i]! })),
        },
        include: applicationInclude,
      });
    } catch (e) {
      // Concurrent duplicate: the partial unique index allows one PENDING per creator+campaign.
      if (isUniqueViolation(e)) {
        throw new AppError('CONFLICT', 'You already have a pending application for this campaign.');
      }
      throw e;
    }
    await audit(tx, req, {
      action: 'campaign.application_created',
      entityType: 'campaign_application',
      entityId: created.id,
      organizationId: full.organizationId,
      after: { status: 'PENDING', campaignId, creatorId: uid },
    });
    await outbox(tx, 'campaign.application_created', 'campaign_application', created.id, {
      campaignId,
      creatorId: uid,
    });
    await notifyOrgReviewers(tx, full.organizationId, {
      type: 'campaign_application_received',
      title: 'New campaign application',
      body: `A creator applied to "${full.title}".`,
      data: { campaignId, applicationId: created.id },
      dedupeKey: `campaign_application_received:${created.id}`,
    });
    return { status: 201, body: applicationDto(created) };
  });
}

/** GET /campaigns/:id/applications for brand reviewers (filter by status, cursor). */
export async function listCampaignApplications(
  ctx: AppContext,
  req: Request,
  campaignId: string,
  q: { status?: ApplicationStatus; limit: number; cursor?: string },
): Promise<{ data: ApplicationDto[]; meta: PageMeta }> {
  await requireCampaignOrgPermission(ctx, req, campaignId, 'campaign:applications:review');
  const rows = await ctx.db.campaignApplication.findMany({
    where: { campaignId, ...(q.status ? { status: q.status } : {}) },
    include: applicationInclude,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: q.limit + 1,
    ...idCursorArgs(q.cursor),
  });
  const { page, meta } = idPage(rows, q.limit);
  return { data: page.map(applicationDto), meta };
}

/** Applicant or a brand reviewer of the campaign's organization; everyone else 404. */
export async function getApplication(ctx: AppContext, req: Request, id: string) {
  const app = await ctx.db.campaignApplication.findUnique({
    where: { id },
    include: applicationInclude,
  });
  if (!app) throw new AppError('NOT_FOUND');
  if (app.creatorId === req.auth!.userId) return applicationDto(app);
  const access = await effectiveOrgAccess(ctx, req.auth!.userId, app.campaign.organizationId);
  if (!access) throw new AppError('NOT_FOUND');
  if (!access.permissions.has('campaign:applications:review')) {
    throw new AppError('PERMISSION_DENIED');
  }
  return applicationDto(app);
}

/**
 * A2/A3: accept or decline (brand reviewer). Accept re-runs every join check for the
 * applicant and creates the membership in the same transaction. The campaign row lock
 * plus the status+version guarded update make concurrent decisions resolve to one winner.
 */
export async function decideApplication(
  ctx: AppContext,
  req: Request,
  id: string,
  accept: boolean,
  input: { expectedVersion: number; reason?: string },
): Promise<ApplicationDto> {
  const app = await ctx.db.campaignApplication.findUnique({
    where: { id },
    select: { campaignId: true, creatorId: true },
  });
  if (!app) throw new AppError('NOT_FOUND');
  const { campaign } = await requireCampaignOrgPermission(
    ctx,
    req,
    app.campaignId,
    'campaign:applications:review',
  );
  // P-2: a reviewer who is also the applicant never decides their own application (like
  // submission review, PERMISSIONS_MATRIX §4.1); another authorized reviewer must. Checked
  // after authorization and before any write.
  if (app.creatorId === req.auth!.userId) {
    throw new AppError('PERMISSION_DENIED', 'You cannot decide your own application.', {
      reason: 'reviewer_is_applicant',
    });
  }
  const creator = accept ? await loadCreatorContext(ctx, app.creatorId) : null;
  return ctx.db.$transaction(async (tx) => {
    await lockCampaign(tx, app.campaignId);
    const current = await tx.campaignApplication.findUniqueOrThrow({ where: { id } });
    if (current.status !== 'PENDING') {
      throw new AppError(
        'CONFLICT',
        `This application is already ${current.status.toLowerCase()}.`,
        {
          status: current.status,
        },
      );
    }
    if (current.version !== input.expectedVersion) {
      throw new AppError('CONFLICT', 'This application changed. Reload and try again.', {
        currentVersion: current.version,
      });
    }
    const to = accept ? 'ACCEPTED' : 'DECLINED';
    const r = await tx.campaignApplication.updateMany({
      where: { id, status: 'PENDING', version: input.expectedVersion },
      data: {
        status: to,
        decidedById: req.auth!.userId,
        decidedAt: new Date(),
        ...(accept ? {} : { declineReason: input.reason ?? null }),
        version: { increment: 1 },
      },
    });
    if (r.count !== 1)
      throw new AppError('CONFLICT', 'This application changed. Reload and try again.');
    if (creator) {
      await admitCreator(tx, req, {
        campaignId: app.campaignId,
        creator,
        joinedVia: 'APPLICATION',
        applicationId: id,
      });
    }
    await audit(tx, req, {
      action: accept ? 'campaign.application_accepted' : 'campaign.application_declined',
      entityType: 'campaign_application',
      entityId: id,
      organizationId: campaign.organizationId,
      before: { status: 'PENDING' },
      after: { status: to },
      ...(input.reason ? { metadata: { reason: input.reason } } : {}),
    });
    await outbox(tx, `campaign.application_${to.toLowerCase()}`, 'campaign_application', id, {
      campaignId: app.campaignId,
      creatorId: app.creatorId,
    });
    await notify(tx, {
      userId: app.creatorId,
      type: accept ? 'application_accepted' : 'application_declined',
      title: accept ? 'Application accepted' : 'Application declined',
      body: accept
        ? `Your application to "${campaign.title}" was accepted. You are now a member.`
        : `Your application to "${campaign.title}" was declined.`,
      data: { campaignId: app.campaignId, applicationId: id },
      dedupeKey: `application_${to.toLowerCase()}:${id}`,
    });
    return applicationDto(
      await tx.campaignApplication.findUniqueOrThrow({
        where: { id },
        include: applicationInclude,
      }),
    );
  });
}

/** A4: the applicant withdraws a PENDING application. */
export async function withdrawApplication(
  ctx: AppContext,
  req: Request,
  id: string,
  expectedVersion: number | undefined,
): Promise<ApplicationDto> {
  const app = await ctx.db.campaignApplication.findUnique({
    where: { id },
    include: { campaign: { select: { organizationId: true } } },
  });
  if (!app || app.creatorId !== req.auth!.userId) throw new AppError('NOT_FOUND');
  if (app.status !== 'PENDING') {
    throw new AppError('CONFLICT', `This application is already ${app.status.toLowerCase()}.`, {
      status: app.status,
    });
  }
  return ctx.db.$transaction(async (tx) => {
    const r = await tx.campaignApplication.updateMany({
      where: {
        id,
        status: 'PENDING',
        ...(expectedVersion !== undefined ? { version: expectedVersion } : {}),
      },
      data: { status: 'WITHDRAWN', version: { increment: 1 } },
    });
    if (r.count !== 1)
      throw new AppError('CONFLICT', 'This application changed. Reload and try again.');
    await audit(tx, req, {
      action: 'campaign.application_withdrawn',
      entityType: 'campaign_application',
      entityId: id,
      organizationId: app.campaign.organizationId,
      before: { status: 'PENDING' },
      after: { status: 'WITHDRAWN' },
    });
    await outbox(tx, 'campaign.application_withdrawn', 'campaign_application', id, {
      campaignId: app.campaignId,
      creatorId: app.creatorId,
    });
    return applicationDto(
      await tx.campaignApplication.findUniqueOrThrow({
        where: { id },
        include: applicationInclude,
      }),
    );
  });
}

/** GET /creators/me/applications. */
export async function myApplications(
  ctx: AppContext,
  req: Request,
  q: { status?: ApplicationStatus; limit: number; cursor?: string },
) {
  const rows = await ctx.db.campaignApplication.findMany({
    where: { creatorId: req.auth!.userId, ...(q.status ? { status: q.status } : {}) },
    include: applicationInclude,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: q.limit + 1,
    ...idCursorArgs(q.cursor),
  });
  const { page, meta } = idPage(rows, q.limit);
  return { data: page.map(applicationDto), meta };
}
