import { randomBytes } from 'node:crypto';
import type { Request } from 'express';
import {
  ENABLED_PLATFORMS,
  EDITABLE_STATUSES,
  JOINABLE_STATUSES,
  SUSPENDABLE_STATUSES,
  canTransition,
  type CampaignDraftPatch,
  type CampaignStatus,
  type OrgPermission,
  type Platform,
} from '@clipx/contracts';
import type {
  CampaignModel as Campaign,
  CampaignUncheckedUpdateManyInput,
  Prisma,
  PrismaClient,
  Tx,
} from '@clipx/database';
import { isFlagEnabled, notifyPendingCampaignInvitations } from '@clipx/database';
import { fundingGateFor, type FundingGate } from '@clipx/integrations';
import type { AppContext } from '../../context';
import { audit, outbox, type AuditInput } from '../../lib/audit';
import { AppError } from '../../lib/http';
import { recordAcceptances } from '../../lib/legal';
import {
  notify,
  notifyCampaignMembers,
  submissionsClosedNotice,
  type NotificationType,
} from '../../lib/notify';
import { effectiveOrgAccess, hasOrgAffiliation, type OrgAccess } from '../../lib/org-access';
import {
  builderStatus,
  isBuilderComplete,
  minRewardBudgetMinor,
  rewardRuleIssues,
} from './builder';
import { loadAggregate, ruleSnapshot, type CampaignAggregate } from './dto';

/**
 * Campaign domain operations (MS §15, §16; STATE_MACHINES §1). Routes do the HTTP-level
 * authorization; these functions enforce the state machine, optimistic concurrency and
 * the audit/outbox side effects, all inside the caller's transaction. The dev seed calls
 * the same functions, so seeded campaigns follow the real lifecycle.
 */
export interface Actor {
  userId: string;
  /** The HTTP request (audit request id/IP), or null for scripts. */
  req: Request | null;
}

// ───────────── slugs ─────────────

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function campaignSlugBase(title: string): string {
  const s = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return SLUG_RE.test(s) ? s : 'campaign';
}

/** Unambiguous lowercase alphabet (no 0/o/1/l); 32 symbols, so `byte % 32` is unbiased. */
const SLUG_SUFFIX_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

function slugSuffix(): string {
  return [...randomBytes(8)].map((b) => SLUG_SUFFIX_ALPHABET[b % 32]).join('');
}

/**
 * F12: every campaign slug is `<title-base>-<8 random chars>` (40 bits), whether or not the
 * base is in use, so a new slug never reveals that another organization already has (or had)
 * a campaign with that title. Collisions of the random part are retried.
 */
export async function uniqueCampaignSlug(tx: Tx, title: string, exceptId?: string) {
  const base = campaignSlugBase(title);
  for (let i = 0; i < 10; i++) {
    const candidate = `${base}-${slugSuffix()}`;
    const taken = await tx.campaign.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!taken || taken.id === exceptId) return candidate;
  }
  throw new AppError('CONFLICT', 'Could not generate a unique campaign URL. Try again.');
}

// ───────────── helpers ─────────────

export function requirePermission(access: OrgAccess, permission: OrgPermission) {
  if (!access.permissions.has(permission)) throw new AppError('PERMISSION_DENIED');
}

/**
 * Same selection as lib/capabilities `fundingGate` (env gate + `sandbox.funding` flag, D-022),
 * but reading through the given client: inside a transaction this reuses the transaction's
 * connection instead of taking a second one from the pool. The gate only uses model
 * delegates, which a transaction client has.
 */
export async function fundingGateOn(ctx: AppContext, db: Tx | PrismaClient): Promise<FundingGate> {
  const client = db as unknown as PrismaClient;
  return fundingGateFor(ctx.env, client, await isFlagEnabled(client, 'sandbox.funding'));
}

/** A request stand-in for scripts (acceptance rows then carry no IP/user agent). */
const scriptRequest = { ip: undefined, get: () => undefined } as unknown as Request;

function statusErr(c: Campaign, message?: string) {
  return new AppError('INVALID_CAMPAIGN_TRANSITION', message, { status: c.status });
}

function versionErr(current: number) {
  return new AppError(
    'CAMPAIGN_VERSION_CONFLICT',
    'This campaign was changed by someone else. Reload and try again.',
    { currentVersion: current },
  );
}

/** Lowercase outbox topic for a status (`campaign.<status>`, STATE_MACHINES §0). */
export const statusTopic = (s: CampaignStatus) => `campaign.${s.toLowerCase()}`;

/**
 * P-6: an automatic consequence of a human action (C4 after approval, C22 after an asset change,
 * invitations revoked when a campaign leaves PRIVATE) is the system's transition. It is audited
 * with actorType 'system' and no actor user; the user and the action that caused it go into
 * metadata.
 */
export interface CausedBy {
  initiatedByUserId: string;
  causedByAction: string;
}

/**
 * Audit row for a system action (STATE_MACHINES §0): actorType 'system', actorUserId null.
 * Written directly because lib/audit falls back to the signed-in user when no actor is given.
 * The request id is kept so the row traces back to the request that caused it.
 */
export async function systemAudit(
  tx: Tx,
  req: Request | null,
  input: Omit<AuditInput, 'actorUserId' | 'actorType'>,
): Promise<void> {
  await tx.auditLog.create({
    data: {
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      organizationId: input.organizationId ?? null,
      actorUserId: null,
      actorType: 'system',
      requestId: req?.requestId ?? null,
      ...(input.before !== undefined ? { before: input.before } : {}),
      ...(input.after !== undefined ? { after: input.after } : {}),
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
    },
  });
}

export interface TransitionInput {
  to: CampaignStatus;
  /** Source states this action accepts (a subset of the transition table). */
  from: readonly CampaignStatus[];
  expectedVersion: number;
  reason?: string | null;
  action: string;
  data?: CampaignUncheckedUpdateManyInput;
  actorType?: 'user' | 'admin';
  /** Set for an automatic consequence of a human action: recorded as a system transition. */
  causedBy?: CausedBy;
  /** Runs after the guarded UPDATE succeeded (row is locked); returns extra audit metadata. */
  after?: (newVersion: number) => Promise<Record<string, Prisma.InputJsonValue>>;
}

/**
 * One lifecycle transition: version check, allowed (from, to) check, guarded
 * UPDATE ... WHERE id AND version AND status, audit row with from/to/reason, outbox event.
 */
export async function applyTransition(
  tx: Tx,
  actor: Actor,
  c: Campaign,
  t: TransitionInput,
): Promise<{ from: CampaignStatus; to: CampaignStatus; version: number }> {
  const from = c.status as CampaignStatus;
  if (t.expectedVersion !== c.version) throw versionErr(c.version);
  if (!t.from.includes(from) || !canTransition(from, t.to)) {
    throw new AppError('INVALID_CAMPAIGN_TRANSITION', undefined, { from, to: t.to });
  }
  const r = await tx.campaign.updateMany({
    where: { id: c.id, version: t.expectedVersion, status: from, deletedAt: null },
    data: { ...t.data, status: t.to, version: { increment: 1 } },
  });
  if (r.count !== 1) {
    const now = await tx.campaign.findUnique({ where: { id: c.id }, select: { version: true } });
    throw versionErr(now?.version ?? c.version);
  }
  const version = t.expectedVersion + 1;
  const extra = t.after ? await t.after(version) : {};
  const sys = t.causedBy;
  const entry = {
    action: t.action,
    entityType: 'campaign',
    entityId: c.id,
    organizationId: c.organizationId,
    before: { status: from, version: t.expectedVersion },
    after: { status: t.to, version },
    metadata: {
      from,
      to: t.to,
      reason: t.reason ?? null,
      ...extra,
      ...(sys
        ? { initiatedByUserId: sys.initiatedByUserId, causedByAction: sys.causedByAction }
        : {}),
    },
  };
  if (sys) {
    await systemAudit(tx, actor.req, entry);
  } else {
    await audit(tx, actor.req, {
      ...entry,
      actorUserId: actor.userId,
      actorType: t.actorType ?? 'user',
    });
  }
  await outbox(tx, statusTopic(t.to), 'campaign', c.id, {
    campaignId: c.id,
    organizationId: c.organizationId,
    from,
    to: t.to,
    version,
    actorUserId: sys ? null : actor.userId,
    ...(sys ? { initiatedByUserId: sys.initiatedByUserId } : {}),
  });
  await announceInvitationsIfJoinable(tx, c, t.to);
  return { from, to: t.to, version };
}

/**
 * F2: assigned invitations are announced when they can be used. A creator can open a private
 * campaign, and finds its invitation under GET /creators/me/invitations, only once the campaign
 * is joinable, so an invitation created earlier is recorded without notifying. Every transition
 * into a joinable state calls this in its own transaction: C9 resume and C18 reinstate here, C7
 * activation in the worker (publish only reaches SCHEDULED; apps/worker campaign-scheduling
 * runs the same helper). Each invitation is announced once however often the campaign
 * re-enters the state (dedupe key `campaign_invitation:<invitationId>`).
 */
async function announceInvitationsIfJoinable(tx: Tx, c: Campaign, to: CampaignStatus) {
  if (JOINABLE_STATUSES.includes(to)) await notifyPendingCampaignInvitations(tx, c);
}

// ───────────── campaign invitation events (R-7, STATE_MACHINES §0) ─────────────

/** Outbox topic per invitation transition: `campaign_invitation.<to_state>`, LINK use `.used`. */
export const invitationTopic = (
  to: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'REVOKED' | 'EXPIRED' | 'USED',
) => `campaign_invitation.${to.toLowerCase()}`;

/** Outbox row for one campaign invitation transition (never the token or its hash). */
export async function invitationOutbox(
  tx: Tx,
  inv: { id: string; campaignId: string; type: string; creatorId: string | null },
  from: string | null,
  to: string,
  topic: string,
  extra: Record<string, Prisma.InputJsonValue | null> = {},
): Promise<void> {
  await outbox(tx, topic, 'campaign_invitation', inv.id, {
    invitationId: inv.id,
    campaignId: inv.campaignId,
    type: inv.type,
    creatorId: inv.creatorId,
    from,
    to,
    ...extra,
  });
}

async function reload(tx: Tx, id: string): Promise<Campaign> {
  const c = await tx.campaign.findFirst({ where: { id, deletedAt: null } });
  if (!c) throw new AppError('NOT_FOUND');
  return c;
}

/**
 * Notify every ACTIVE creator member of the campaign (dedupe per event; shared with the worker).
 * Set-based and bounded (F4): one statement per NOTIFY_BATCH_SIZE members, in the caller's
 * transaction.
 */
async function notifyMembers(
  tx: Tx,
  c: Campaign,
  type: NotificationType,
  title: string,
  body: string,
  dedupeKey: string,
) {
  await notifyCampaignMembers(tx, c, { type, title, body, dedupeKey });
}

/** Owners and admins of the campaign's organization (review decisions, MS §38). */
async function notifyOrgManagers(
  tx: Tx,
  c: Campaign,
  title: string,
  body: string,
  dedupeKey: string,
) {
  const managers = await tx.organizationMember.findMany({
    where: {
      organizationId: c.organizationId,
      role: { key: { in: ['brand_owner', 'brand_admin', 'agency_owner'] } },
    },
    select: { userId: true },
  });
  for (const m of managers) {
    await notify(tx, {
      userId: m.userId,
      type: 'campaign_review_decision',
      title,
      body,
      data: { campaignId: c.id, status: c.status },
      dedupeKey,
    });
  }
}

// ───────────── create, edit, delete, duplicate ─────────────

export async function createDraft(
  tx: Tx,
  actor: Actor,
  organizationId: string,
  title: string,
): Promise<Campaign> {
  const org = await tx.organization.findUniqueOrThrow({ where: { id: organizationId } });
  if (org.type !== 'brand') {
    throw new AppError(
      'VALIDATION_FAILED',
      'Campaigns belong to a brand organization. Agencies create them in a client organization.',
      { fields: { organizationId: 'Choose a brand organization' } },
    );
  }
  const c = await tx.campaign.create({
    data: {
      organizationId,
      title,
      slug: await uniqueCampaignSlug(tx, title),
      createdById: actor.userId,
      applicationQuestions: [],
    },
  });
  await audit(tx, actor.req, {
    action: 'campaign.created',
    entityType: 'campaign',
    entityId: c.id,
    organizationId,
    actorUserId: actor.userId,
    after: { status: c.status, title, slug: c.slug, version: c.version },
  });
  return c;
}

const MAX_BIGINT = 9_223_372_036_854_775_807n;

const toDate = (v: string | null | undefined) =>
  v === undefined ? undefined : v === null ? null : new Date(v);

async function requireUsableFile(
  tx: Tx,
  fileId: string,
  organizationId: string,
  userId: string,
  field: string,
) {
  const f = await tx.file.findFirst({ where: { id: fileId, deletedAt: null } });
  const usable =
    f &&
    (f.organizationId === organizationId ||
      (f.organizationId === null && f.ownerUserId === userId));
  if (!usable) {
    throw new AppError('VALIDATION_FAILED', undefined, { fields: { [field]: 'File not found' } });
  }
  if (f.scanStatus !== 'clean') {
    throw new AppError('UPLOAD_REJECTED', 'This file has not passed a malware scan yet.', {
      fields: { [field]: 'File is not available yet' },
      scanStatus: f.scanStatus,
    });
  }
  return f;
}

/**
 * Builder autosave (MS §15). Allowed only in DRAFT and REJECTED (editing REJECTED returns
 * it to DRAFT, C20). Nothing is persisted when any part of the patch is invalid.
 */
export async function saveDraft(
  tx: Tx,
  actor: Actor,
  access: OrgAccess,
  c: Campaign,
  ifMatch: number,
  patch: CampaignDraftPatch,
): Promise<Campaign> {
  const keys = Object.keys(patch) as (keyof CampaignDraftPatch)[];
  if (keys.includes('requestedRewardBudgetMinor')) {
    requirePermission(access, 'campaign:budget:update');
  }
  if (keys.some((k) => k !== 'requestedRewardBudgetMinor') || keys.length === 0) {
    requirePermission(access, 'campaign:update');
  }
  if (!EDITABLE_STATUSES.includes(c.status as CampaignStatus)) {
    throw statusErr(c, 'This campaign can no longer be edited in its current state.');
  }
  if (ifMatch !== c.version) throw versionErr(c.version);

  const data: CampaignUncheckedUpdateManyInput = {};
  const fields: Record<string, string> = {};

  // Step 1
  if (patch.title !== undefined) {
    data.title = patch.title;
    // URL follows the title until the campaign is first published.
    if (!c.activeRuleVersionId && patch.title !== c.title) {
      data.slug = await uniqueCampaignSlug(tx, patch.title, c.id);
    }
  }
  if (patch.brandId !== undefined) {
    if (patch.brandId) {
      const brand = await tx.organizationBrand.findFirst({
        where: { id: patch.brandId, organizationId: c.organizationId, archivedAt: null },
        select: { id: true },
      });
      if (!brand) fields.brandId = 'Brand not found in this organization';
    }
    data.brandId = patch.brandId;
  }
  if (patch.categoryId !== undefined) {
    if (patch.categoryId) {
      const cat = await tx.campaignCategory.findFirst({
        where: { id: patch.categoryId, isActive: true },
        select: { id: true },
      });
      if (!cat) fields.categoryId = 'Category not found';
    }
    data.categoryId = patch.categoryId;
  }
  for (const k of ['shortDescription', 'description', 'objective', 'customFormatNote'] as const) {
    if (patch[k] !== undefined) data[k] = patch[k];
  }
  if (patch.contentType !== undefined) data.contentType = patch.contentType;
  for (const k of ['thumbnailFileId', 'coverFileId'] as const) {
    const v = patch[k];
    if (v === undefined) continue;
    if (v) await requireUsableFile(tx, v, c.organizationId, actor.userId, k);
    data[k] = v;
  }

  // Step 3: exactly one reward model (BR-202)
  const modelChanged = patch.rewardModel !== undefined && patch.rewardModel !== c.rewardModel;
  const model = patch.rewardModel !== undefined ? patch.rewardModel : c.rewardModel;
  if (patch.rewardModel !== undefined) data.rewardModel = patch.rewardModel;
  if (patch.rewardRules !== undefined) {
    if (!model) {
      throw new AppError(
        'INCOMPATIBLE_REWARD_SETTINGS',
        'Choose a reward model before entering reward settings.',
        { fields: { rewardModel: 'Required' } },
      );
    }
    const { unknownFields, errors } = rewardRuleIssues(model, patch.rewardRules, 'partial');
    if (unknownFields.length > 0) {
      throw new AppError('INCOMPATIBLE_REWARD_SETTINGS', undefined, {
        rewardModel: model,
        unknownFields,
        fields: Object.fromEntries(
          unknownFields.map((f) => [`rewardRules.${f}`, `Not a ${model} setting`]),
        ),
      });
    }
    for (const e of errors) fields[e.field] ??= e.message;
    data.rewardRules = patch.rewardRules as Prisma.InputJsonValue;
  } else if (modelChanged) {
    // Switching models never carries the previous model's settings over.
    data.rewardRules = {};
  }

  // Step 4: platforms (enabled ones only, REQ-18.04)
  let platforms: string[] | undefined;
  if (patch.platforms !== undefined) {
    platforms = [...new Set(patch.platforms)];
    const unsupported = platforms.filter(
      (p) => !(ENABLED_PLATFORMS as readonly string[]).includes(p),
    );
    if (unsupported.length > 0) {
      throw new AppError('UNSUPPORTED_PLATFORM', undefined, {
        platforms: unsupported,
        supported: ENABLED_PLATFORMS,
      });
    }
  }
  let reqs: NonNullable<CampaignDraftPatch['requirements']> | undefined;
  if (patch.requirements !== undefined) {
    reqs = patch.requirements;
    const existing = await tx.campaignRequirements.findUnique({ where: { campaignId: c.id } });
    const min =
      reqs.minDurationSeconds !== undefined
        ? reqs.minDurationSeconds
        : (existing?.minDurationSeconds ?? null);
    const max =
      reqs.maxDurationSeconds !== undefined
        ? reqs.maxDurationSeconds
        : (existing?.maxDurationSeconds ?? null);
    if (min != null && max != null && max < min) {
      fields['requirements.maxDurationSeconds'] =
        'Maximum duration must be at least the minimum duration';
    }
  }

  // Step 5
  if (patch.requestedRewardBudgetMinor !== undefined) {
    const v =
      patch.requestedRewardBudgetMinor === null ? null : BigInt(patch.requestedRewardBudgetMinor);
    // Storage limit of the BIGINT column, not a business limit.
    if (v !== null && v > MAX_BIGINT) fields.requestedRewardBudgetMinor = 'Amount is too large';
    data.requestedRewardBudgetMinor = v;
  }

  // Step 6: dates (the database also enforces start < end and start < deadline)
  const dateKeys = ['startsAt', 'endsAt', 'submissionDeadlineAt', 'reviewDeadlineAt'] as const;
  const dates = Object.fromEntries(
    dateKeys.map((k) => {
      const v = toDate(patch[k]);
      if (v !== undefined) data[k] = v;
      return [k, v === undefined ? c[k] : v];
    }),
  ) as Record<(typeof dateKeys)[number], Date | null>;
  if (dates.startsAt && dates.endsAt && dates.endsAt <= dates.startsAt) {
    fields.endsAt = 'The end date must be after the start date';
  }
  if (
    dates.startsAt &&
    dates.submissionDeadlineAt &&
    dates.submissionDeadlineAt <= dates.startsAt
  ) {
    fields.submissionDeadlineAt = 'The submission deadline must be after the start date';
  }
  for (const k of [
    'trackingPeriodDays',
    'settlementIntervalDays',
    'holdDurationDays',
    'maxCreators',
  ] as const) {
    if (patch[k] !== undefined) data[k] = patch[k];
  }

  // Step 7
  if (patch.visibility !== undefined) data.visibility = patch.visibility;
  if (patch.applicationQuestions !== undefined) {
    data.applicationQuestions = patch.applicationQuestions;
  }

  if (Object.keys(fields).length > 0)
    throw new AppError('VALIDATION_FAILED', undefined, { fields });

  const returningToDraft = c.status === 'REJECTED';
  const r = await tx.campaign.updateMany({
    where: { id: c.id, version: ifMatch, status: c.status, deletedAt: null },
    data: {
      ...data,
      ...(returningToDraft ? { status: 'DRAFT' as const } : {}),
      version: { increment: 1 },
    },
  });
  if (r.count !== 1) throw versionErr(c.version + 1);

  if (
    c.visibility === 'PRIVATE' &&
    data.visibility !== undefined &&
    data.visibility !== 'PRIVATE'
  ) {
    await revokeInvitationsLeavingPrivate(tx, actor, c);
  }

  if (reqs) {
    const values = Object.fromEntries(
      Object.entries(reqs).filter(([, v]) => v !== undefined),
    ) as typeof reqs;
    await tx.campaignRequirements.upsert({
      where: { campaignId: c.id },
      create: {
        campaignId: c.id,
        requiredHashtags: [],
        requiredMentions: [],
        languages: [],
        geoCountries: [],
        exampleVideoUrls: [],
        ...values,
      },
      update: values,
    });
  }
  if (platforms) {
    await tx.campaignPlatform.deleteMany({ where: { campaignId: c.id } });
    if (platforms.length > 0) {
      await tx.campaignPlatform.createMany({
        data: platforms.map((p) => ({ campaignId: c.id, platform: p as Platform })),
      });
    }
  }

  const version = c.version + 1;
  await audit(tx, actor.req, {
    action: 'campaign.draft_saved',
    entityType: 'campaign',
    entityId: c.id,
    organizationId: c.organizationId,
    actorUserId: actor.userId,
    before: {
      version: c.version,
      ...(keys.includes('requestedRewardBudgetMinor')
        ? { requestedRewardBudgetMinor: c.requestedRewardBudgetMinor?.toString() ?? null }
        : {}),
    },
    after: {
      version,
      ...(keys.includes('requestedRewardBudgetMinor')
        ? { requestedRewardBudgetMinor: patch.requestedRewardBudgetMinor ?? null }
        : {}),
    },
    metadata: { changedFields: keys.sort() },
  });
  if (returningToDraft) await recordReturnedToDraft(tx, actor, c, version);
  return tx.campaign.findUniqueOrThrow({ where: { id: c.id } });
}

/**
 * C20 (REJECTED -> DRAFT, "brand edits to resubmit"): the audit row and outbox event for an edit
 * that already moved the row (`version` is the new version). The builder save and asset changes
 * both record it here, so either kind of edit lets the brand resubmit.
 */
async function recordReturnedToDraft(
  tx: Tx,
  actor: Actor,
  c: Campaign,
  version: number,
  extra: Record<string, Prisma.InputJsonValue> = {},
) {
  await audit(tx, actor.req, {
    action: 'campaign.returned_to_draft',
    entityType: 'campaign',
    entityId: c.id,
    organizationId: c.organizationId,
    actorUserId: actor.userId,
    before: { status: 'REJECTED', version: c.version },
    after: { status: 'DRAFT', version },
    metadata: { from: 'REJECTED', to: 'DRAFT', reason: 'edited after rejection', ...extra },
  });
  await outbox(tx, statusTopic('DRAFT'), 'campaign', c.id, {
    campaignId: c.id,
    organizationId: c.organizationId,
    from: 'REJECTED',
    to: 'DRAFT',
    version,
    actorUserId: actor.userId,
  });
}

/**
 * F6: a campaign leaving PRIVATE revokes its PENDING invitations. This is an automatic
 * consequence of the brand's save (P-6), so each one is a system transition naming the user
 * and action behind it. UPDATE ... RETURNING yields exactly the rows this statement changed, so
 * each gets one audit row and one outbox event even if another request races it.
 */
async function revokeInvitationsLeavingPrivate(tx: Tx, actor: Actor, c: Campaign) {
  const revoked = await tx.campaignInvitation.updateManyAndReturn({
    where: { campaignId: c.id, status: 'PENDING' },
    data: { status: 'REVOKED' },
    select: { id: true, campaignId: true, type: true, creatorId: true },
  });
  for (const inv of revoked) {
    await systemAudit(tx, actor.req, {
      action: 'campaign.invitation_revoked',
      entityType: 'campaign_invitation',
      entityId: inv.id,
      organizationId: c.organizationId,
      before: { status: 'PENDING' },
      after: { status: 'REVOKED' },
      metadata: {
        type: inv.type,
        from: 'PENDING',
        to: 'REVOKED',
        reason: 'campaign is no longer private',
        initiatedByUserId: actor.userId,
        causedByAction: 'campaign.draft_saved',
      },
    });
    await invitationOutbox(tx, inv, 'PENDING', 'REVOKED', invitationTopic('REVOKED'), {
      reason: 'campaign is no longer private',
    });
  }
}

/** MS §35: delete only eligible drafts; anything with a funding record is preserved. */
export async function softDeleteDraft(tx: Tx, actor: Actor, c: Campaign): Promise<void> {
  if (c.status !== 'DRAFT') throw statusErr(c, 'Only draft campaigns can be deleted.');
  const funded = await tx.sandboxFundingRecord.count({ where: { campaignId: c.id } });
  if (funded > 0) {
    throw new AppError(
      'CONFLICT',
      'Campaigns with funding records are kept and cannot be deleted.',
    );
  }
  const r = await tx.campaign.updateMany({
    where: { id: c.id, status: 'DRAFT', deletedAt: null, version: c.version },
    data: { deletedAt: new Date(), version: { increment: 1 } },
  });
  if (r.count !== 1) throw versionErr(c.version + 1);
  await audit(tx, actor.req, {
    action: 'campaign.deleted',
    entityType: 'campaign',
    entityId: c.id,
    organizationId: c.organizationId,
    actorUserId: actor.userId,
    before: { status: c.status, version: c.version },
    metadata: { softDelete: true },
  });
}

/** New DRAFT copying the editable fields; dates and review state are never copied. */
export async function duplicateCampaign(
  tx: Tx,
  actor: Actor,
  access: OrgAccess,
  source: Campaign,
): Promise<Campaign> {
  const src = await loadAggregate(tx, source.id);
  const title = `Copy of ${src.title}`.slice(0, 120);
  const copyBudget = access.permissions.has('campaign:budget:update');
  const c = await tx.campaign.create({
    data: {
      organizationId: src.organizationId,
      brandId: src.brandId,
      categoryId: src.categoryId,
      title,
      slug: await uniqueCampaignSlug(tx, title),
      shortDescription: src.shortDescription,
      description: src.description,
      objective: src.objective,
      thumbnailFileId: src.thumbnailFileId,
      coverFileId: src.coverFileId,
      contentType: src.contentType,
      customFormatNote: src.customFormatNote,
      rewardModel: src.rewardModel,
      rewardRules: (src.rewardRules ?? {}) as Prisma.InputJsonValue,
      requestedRewardBudgetMinor: copyBudget ? src.requestedRewardBudgetMinor : null,
      visibility: src.visibility,
      trackingPeriodDays: src.trackingPeriodDays,
      settlementIntervalDays: src.settlementIntervalDays,
      holdDurationDays: src.holdDurationDays,
      maxCreators: src.maxCreators,
      applicationQuestions: src.applicationQuestions ?? [],
      createdById: actor.userId,
    },
  });
  if (src.requirements) {
    const { campaignId: _id, updatedAt: _u, ...req } = src.requirements;
    await tx.campaignRequirements.create({
      data: {
        ...req,
        requiredHashtags: req.requiredHashtags ?? [],
        requiredMentions: req.requiredMentions ?? [],
        languages: req.languages ?? [],
        geoCountries: req.geoCountries ?? [],
        exampleVideoUrls: req.exampleVideoUrls ?? [],
        campaignId: c.id,
      },
    });
  }
  if (src.platforms.length > 0) {
    await tx.campaignPlatform.createMany({
      data: src.platforms.map((p) => ({ campaignId: c.id, platform: p.platform })),
    });
  }
  await audit(tx, actor.req, {
    action: 'campaign.duplicated',
    entityType: 'campaign',
    entityId: c.id,
    organizationId: c.organizationId,
    actorUserId: actor.userId,
    after: { status: c.status, title, slug: c.slug, version: c.version },
    metadata: { sourceCampaignId: src.id, budgetCopied: copyBudget },
  });
  return c;
}

// ───────────── lifecycle (STATE_MACHINES §1) ─────────────

export const BRAND_CANCELLABLE: readonly CampaignStatus[] = [
  'DRAFT',
  'PENDING_REVIEW',
  'APPROVED',
  'FUNDING_REQUIRED',
  'SCHEDULED',
  'ACTIVE',
  'PAUSED',
  'SUBMISSIONS_CLOSED',
];
export const SUSPENDABLE: readonly CampaignStatus[] = SUSPENDABLE_STATUSES;

export async function currentBuilderStatus(db: Tx | PrismaClient, id: string, now = new Date()) {
  const agg = await loadAggregate(db, id);
  return builderStatus(
    {
      campaign: agg,
      requirements: agg.requirements,
      platforms: agg.platforms.map((p) => p.platform),
    },
    { now, minBudget: await minRewardBudgetMinor(db) },
  );
}

/** C1: all eight steps valid; step-8 acceptances recorded (BR-207). */
export async function submitForReview(tx: Tx, actor: Actor, c: Campaign, expectedVersion: number) {
  if (expectedVersion !== c.version) throw versionErr(c.version);
  if (c.status !== 'DRAFT') {
    throw new AppError('INVALID_CAMPAIGN_TRANSITION', undefined, {
      from: c.status,
      to: 'PENDING_REVIEW',
    });
  }
  const steps = await currentBuilderStatus(tx, c.id);
  if (!isBuilderComplete(steps)) {
    throw new AppError('CAMPAIGN_INCOMPLETE', undefined, {
      steps,
      incompleteSteps: steps.filter((s) => !s.complete).map((s) => s.step),
    });
  }
  await recordAcceptances(
    tx,
    actor.req ?? scriptRequest,
    actor.userId,
    ['content_rights', 'campaign_policy', 'commercial_terms'],
    'campaign_submit',
    { organizationId: c.organizationId, campaignId: c.id },
  );
  return applyTransition(tx, actor, c, {
    to: 'PENDING_REVIEW',
    from: ['DRAFT'],
    expectedVersion,
    action: 'campaign.submitted_for_review',
    data: { submittedForReviewAt: new Date() },
    after: async () => ({
      acceptances: ['content_rights', 'campaign_policy', 'commercial_terms'],
    }),
  });
}

/**
 * C5/C6: publish (start now) or schedule (future start). Requires the funding gate to report
 * simulated funding covering the requested budget (D-022); freezes rule version n+1 (BR-208).
 * The campaign-scheduling job activates it (C7).
 */
export async function publishCampaign(
  ctx: AppContext,
  tx: Tx,
  actor: Actor,
  c: Campaign,
  input: { expectedVersion: number; reason?: string; mode: 'publish' | 'schedule' },
) {
  if (input.expectedVersion !== c.version) throw versionErr(c.version);
  const allowed: CampaignStatus[] = ['APPROVED', 'FUNDING_REQUIRED'];
  if (!allowed.includes(c.status as CampaignStatus)) {
    throw new AppError('INVALID_CAMPAIGN_TRANSITION', undefined, {
      from: c.status,
      to: 'SCHEDULED',
    });
  }
  const funding = await (
    await fundingGateOn(ctx, tx)
  ).getStatus(c.id, c.requestedRewardBudgetMinor);
  if (funding.status !== 'simulated_funded') throw new AppError('CAMPAIGN_NOT_FUNDED');

  const now = new Date();
  let startsAt = c.startsAt;
  if (input.mode === 'schedule') {
    if (!startsAt || startsAt <= now) {
      throw new AppError('VALIDATION_FAILED', 'Set a future start date to schedule.', {
        fields: { startsAt: 'Must be in the future to schedule' },
      });
    }
  } else if (!startsAt || startsAt <= now) {
    startsAt = now;
  }
  const fields: Record<string, string> = {};
  if (c.endsAt && c.endsAt <= startsAt) fields.endsAt = 'The end date has passed';
  if (c.submissionDeadlineAt && c.submissionDeadlineAt <= startsAt) {
    fields.submissionDeadlineAt = 'The submission deadline has passed';
  }
  if (Object.keys(fields).length > 0) {
    throw new AppError('VALIDATION_FAILED', 'Update the schedule before publishing.', { fields });
  }

  return applyTransition(tx, actor, c, {
    to: 'SCHEDULED',
    from: allowed,
    expectedVersion: input.expectedVersion,
    reason: input.reason ?? null,
    action: input.mode === 'publish' ? 'campaign.published' : 'campaign.scheduled',
    data: { startsAt },
    after: async () => {
      const agg = await loadAggregate(tx, c.id);
      if (!agg.rewardModel || !agg.contentType) throw new AppError('CAMPAIGN_INCOMPLETE');
      const last = await tx.campaignRuleVersion.aggregate({
        where: { campaignId: c.id },
        _max: { versionNumber: true },
      });
      const versionNumber = (last._max.versionNumber ?? 0) + 1;
      const rv = await tx.campaignRuleVersion.create({
        data: {
          campaignId: c.id,
          versionNumber,
          rewardModel: agg.rewardModel,
          contentType: agg.contentType,
          visibility: agg.visibility,
          snapshot: ruleSnapshot(agg) as Prisma.InputJsonValue,
          createdById: actor.userId,
        },
      });
      await tx.campaign.update({ where: { id: c.id }, data: { activeRuleVersionId: rv.id } });
      return {
        ruleVersionId: rv.id,
        ruleVersionNumber: versionNumber,
        startsAt: startsAt!.toISOString(),
        funding: { status: funding.status, simulated: true },
      };
    },
  });
}

/** Brand actions with no extra guard data (C8-C11, C14-C16, C21). */
export async function brandTransition(
  tx: Tx,
  actor: Actor,
  c: Campaign,
  action: 'pause' | 'resume' | 'close-submissions' | 'cancel' | 'archive',
  input: { expectedVersion: number; reason?: string },
) {
  const base = { expectedVersion: input.expectedVersion, reason: input.reason ?? null };
  switch (action) {
    case 'pause': {
      const r = await applyTransition(tx, actor, c, {
        ...base,
        to: 'PAUSED',
        from: ['ACTIVE'],
        action: 'campaign.paused',
      });
      await notifyMembers(
        tx,
        c,
        'campaign_paused',
        'Campaign paused',
        `"${c.title}" is paused. New submissions are on hold until it resumes.`,
        `campaign_paused:${c.id}:v${r.version}`,
      );
      return r;
    }
    case 'resume': {
      if (c.version === input.expectedVersion && c.status === 'PAUSED') {
        const now = new Date();
        if (
          (c.endsAt && c.endsAt <= now) ||
          (c.submissionDeadlineAt && c.submissionDeadlineAt <= now)
        ) {
          throw statusErr(c, 'The campaign end date or submission deadline has passed.');
        }
      }
      return applyTransition(tx, actor, c, {
        ...base,
        to: 'ACTIVE',
        from: ['PAUSED'],
        action: 'campaign.resumed',
      });
    }
    case 'close-submissions': {
      const r = await applyTransition(tx, actor, c, {
        ...base,
        to: 'SUBMISSIONS_CLOSED',
        from: ['ACTIVE', 'PAUSED'],
        action: 'campaign.submissions_closed',
      });
      // Same notice as the deadline job (apps/worker campaign-expiration, R-8).
      await notifyCampaignMembers(tx, c, submissionsClosedNotice(c, r.version));
      return r;
    }
    case 'cancel':
      // Phase 2 has no creator reward obligations yet (Phase 3), so C16 has nothing to settle.
      return applyTransition(tx, actor, c, {
        ...base,
        to: 'CANCELLED',
        from: BRAND_CANCELLABLE,
        action: 'campaign.cancelled',
      });
    case 'archive':
      return applyTransition(tx, actor, c, {
        ...base,
        to: 'ARCHIVED',
        from: ['COMPLETED', 'CANCELLED', 'REJECTED'],
        action: 'campaign.archived',
      });
  }
}

// ───────────── assets (MS §35, D-025) ─────────────

export const ASSET_KINDS = [
  'THUMBNAIL',
  'COVER',
  'SOURCE_MATERIAL',
  'EXAMPLE_VIDEO',
  'BRAND_KIT',
] as const;
export const ASSET_ACCESS = ['PUBLIC', 'MEMBERS_ONLY'] as const;
type AssetKind = (typeof ASSET_KINDS)[number];
type AssetAccess = (typeof ASSET_ACCESS)[number];

/**
 * F5: what reviewers approved must not change silently.
 * - DRAFT, REJECTED: assets change freely (the campaign has not been approved). A change on a
 *   REJECTED campaign is a brand edit, so it returns the campaign to DRAFT (C20, R-4).
 * - APPROVED, FUNDING_REQUIRED, SCHEDULED: any asset change is material; it is applied and
 *   the approval is invalidated in the same transaction (C22: back to PENDING_REVIEW).
 * - PENDING_REVIEW and every live or final state: refused with ASSETS_LOCKED.
 */
const ASSETS_EDITABLE: readonly CampaignStatus[] = ['DRAFT', 'REJECTED'];
const ASSETS_RE_REVIEW: readonly CampaignStatus[] = ['APPROVED', 'FUNDING_REQUIRED', 'SCHEDULED'];

async function lockForAssetChange(tx: Tx, c: Campaign): Promise<Campaign> {
  // Serialise with lifecycle changes so the state checked here is the state changed.
  await tx.$queryRaw`SELECT id FROM campaigns WHERE id = ${c.id}::uuid FOR UPDATE`;
  const fresh = await reload(tx, c.id);
  const status = fresh.status as CampaignStatus;
  if (!ASSETS_EDITABLE.includes(status) && !ASSETS_RE_REVIEW.includes(status)) {
    throw new AppError(
      'ASSETS_LOCKED',
      status === 'PENDING_REVIEW'
        ? 'Campaign files cannot change while the campaign is in review.'
        : 'Campaign files cannot change once the campaign has started or ended.',
      { status },
    );
  }
  return fresh;
}

/**
 * State consequence of an asset change on the locked row:
 * - REJECTED -> DRAFT (C20): the brand's own edit, recorded like a builder save.
 * - APPROVED, FUNDING_REQUIRED, SCHEDULED -> PENDING_REVIEW (C22): an automatic consequence,
 *   recorded as a system transition naming the user and the asset action (P-6).
 */
async function afterAssetChange(
  tx: Tx,
  actor: Actor,
  fresh: Campaign,
  change: 'asset_added' | 'asset_removed',
) {
  if (fresh.status === 'REJECTED') {
    const r = await tx.campaign.updateMany({
      where: { id: fresh.id, status: 'REJECTED', version: fresh.version, deletedAt: null },
      data: { status: 'DRAFT', version: { increment: 1 } },
    });
    // The row is locked FOR UPDATE, so this cannot miss; guarded anyway.
    if (r.count !== 1) throw versionErr(fresh.version + 1);
    await recordReturnedToDraft(tx, actor, fresh, fresh.version + 1, { change });
    return;
  }
  if (!ASSETS_RE_REVIEW.includes(fresh.status as CampaignStatus)) return;
  await applyTransition(tx, actor, fresh, {
    to: 'PENDING_REVIEW',
    from: ASSETS_RE_REVIEW,
    expectedVersion: fresh.version,
    action: 'campaign.approval_invalidated',
    reason: `Campaign files changed after approval (${change}); the campaign needs review again.`,
    data: {
      submittedForReviewAt: new Date(),
      reviewedById: null,
      reviewedAt: null,
      reviewNote: null,
    },
    causedBy: { initiatedByUserId: actor.userId, causedByAction: `campaign.${change}` },
    after: async () => ({ change }),
  });
}

export async function addAsset(
  tx: Tx,
  actor: Actor,
  c: Campaign,
  input: { fileId: string; kind: AssetKind; access: AssetAccess },
) {
  const fresh = await lockForAssetChange(tx, c);
  await requireUsableFile(tx, input.fileId, fresh.organizationId, actor.userId, 'fileId');
  const dup = await tx.campaignAsset.findFirst({
    where: { campaignId: fresh.id, fileId: input.fileId, deletedAt: null },
    select: { id: true },
  });
  if (dup) throw new AppError('CONFLICT', 'This file is already attached to the campaign.');
  const asset = await tx.campaignAsset.create({
    data: { campaignId: fresh.id, fileId: input.fileId, kind: input.kind, access: input.access },
    include: { file: true },
  });
  await audit(tx, actor.req, {
    action: 'campaign.asset_added',
    entityType: 'campaign',
    entityId: fresh.id,
    organizationId: fresh.organizationId,
    actorUserId: actor.userId,
    metadata: {
      assetId: asset.id,
      fileId: input.fileId,
      kind: input.kind,
      access: input.access,
      campaignStatus: fresh.status,
    },
  });
  await afterAssetChange(tx, actor, fresh, 'asset_added');
  return asset;
}

export async function removeAsset(tx: Tx, actor: Actor, c: Campaign, assetId: string) {
  const fresh = await lockForAssetChange(tx, c);
  const r = await tx.campaignAsset.updateMany({
    where: { id: assetId, campaignId: fresh.id, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  if (r.count !== 1) throw new AppError('NOT_FOUND');
  await audit(tx, actor.req, {
    action: 'campaign.asset_removed',
    entityType: 'campaign',
    entityId: fresh.id,
    organizationId: fresh.organizationId,
    actorUserId: actor.userId,
    metadata: { assetId, campaignStatus: fresh.status },
  });
  await afterAssetChange(tx, actor, fresh, 'asset_removed');
}

// ───────────── sandbox funding (D-022) ─────────────

/**
 * Records SIMULATED funding (test only, no money moved). Never creates ledger, payment,
 * quote or order records. Does not change the campaign state; publish reads the gate.
 */
export async function recordSandboxFunding(ctx: AppContext, tx: Tx, actor: Actor, c: Campaign) {
  if (ctx.env.APP_ENV === 'production') throw new AppError('NOT_FOUND');
  if (c.status !== 'APPROVED' && c.status !== 'FUNDING_REQUIRED') {
    throw statusErr(c, 'Simulated funding can be recorded only after the campaign is approved.');
  }
  if (c.requestedRewardBudgetMinor == null) {
    throw new AppError('CAMPAIGN_INCOMPLETE', 'Set a reward budget first.', {
      fields: { requestedRewardBudgetMinor: 'Required' },
    });
  }
  const gate = await fundingGateOn(ctx, tx);
  const before = await gate.getStatus(c.id, c.requestedRewardBudgetMinor);
  const record = await tx.sandboxFundingRecord.create({
    data: {
      campaignId: c.id,
      simulatedRewardBudgetMinor: c.requestedRewardBudgetMinor,
      currency: c.currency,
      isSimulated: true,
      appEnv: ctx.env.APP_ENV,
      createdById: actor.userId,
    },
  });
  const afterStatus = (await gate.getStatus(c.id, c.requestedRewardBudgetMinor)).status;
  await audit(tx, actor.req, {
    action: 'campaign.sandbox_funding_recorded',
    entityType: 'campaign',
    entityId: c.id,
    organizationId: c.organizationId,
    actorUserId: actor.userId,
    before: { fundingStatus: before.status },
    after: { fundingStatus: afterStatus },
    metadata: {
      simulated: true,
      from: before.status,
      to: afterStatus,
      sandboxFundingRecordId: record.id,
      simulatedRewardBudgetMinor: record.simulatedRewardBudgetMinor.toString(),
      appEnv: record.appEnv,
    },
  });
  return record;
}

// ───────────── admin review (MS §38, D-026) ─────────────

/** Conflict of interest: a reviewer may not act on their own organization's campaigns. */
export async function assertIndependentReviewer(
  ctx: AppContext,
  tx: Tx,
  reviewerId: string,
  c: Campaign,
) {
  // Direct membership or delegated agency access both count (read through the transaction).
  const inTx = { ...ctx, db: tx as unknown as PrismaClient };
  if (
    (await effectiveOrgAccess(inTx, reviewerId, c.organizationId)) ||
    (await hasOrgAffiliation(tx, reviewerId, c.organizationId))
  ) {
    throw new AppError(
      'PERMISSION_DENIED',
      'You cannot review a campaign of an organization you belong to.',
      { reason: 'reviewer_is_org_member' },
    );
  }
}

export async function adminDecision(
  ctx: AppContext,
  tx: Tx,
  actor: Actor,
  c: Campaign,
  decision: 'approve' | 'reject' | 'suspend' | 'reinstate',
  input: { expectedVersion: number; reason: string },
) {
  // MS §38 / D-035: every admin decision records a reason. The route validates the body with
  // adminDecisionSchema; this check also protects other callers (dev seed). Nothing is
  // written before it, so a refused decision leaves no audit record.
  const reason = input.reason?.trim() ?? '';
  if (!reason) {
    throw new AppError('VALIDATION_FAILED', 'A reason is required.', {
      fields: { reason: 'Enter a reason' },
    });
  }
  await assertIndependentReviewer(ctx, tx, actor.userId, c);
  const base = { expectedVersion: input.expectedVersion, reason, actorType: 'admin' as const };
  let result: { from: CampaignStatus; to: CampaignStatus; version: number };
  let title: string;
  let body: string;
  if (decision === 'approve') {
    result = await applyTransition(tx, actor, c, {
      ...base,
      to: 'APPROVED',
      from: ['PENDING_REVIEW'],
      action: 'campaign.approved',
      data: { reviewedById: actor.userId, reviewedAt: new Date(), reviewNote: reason },
    });
    title = 'Campaign approved';
    body = `"${c.title}" was approved.`;
    // C4: immediately require funding when the gate does not report it.
    const funding = await (
      await fundingGateOn(ctx, tx)
    ).getStatus(c.id, c.requestedRewardBudgetMinor);
    if (funding.status !== 'simulated_funded') {
      const fresh = await reload(tx, c.id);
      // An automatic consequence of the approval: the system's transition (P-6).
      result = await applyTransition(tx, actor, fresh, {
        expectedVersion: fresh.version,
        to: 'FUNDING_REQUIRED',
        from: ['APPROVED'],
        action: 'campaign.funding_required',
        causedBy: { initiatedByUserId: actor.userId, causedByAction: 'campaign.approved' },
        reason: 'funding not confirmed',
      });
      body = `"${c.title}" was approved. Funding is required before it can be published.`;
    }
  } else if (decision === 'reject') {
    result = await applyTransition(tx, actor, c, {
      ...base,
      to: 'REJECTED',
      from: ['PENDING_REVIEW'],
      action: 'campaign.rejected',
      data: { reviewedById: actor.userId, reviewedAt: new Date(), reviewNote: reason },
    });
    title = 'Campaign not approved';
    body = `"${c.title}" was not approved. Reason: ${reason}`;
  } else if (decision === 'suspend') {
    result = await applyTransition(tx, actor, c, {
      ...base,
      to: 'SUSPENDED',
      from: SUSPENDABLE,
      action: 'campaign.suspended',
      data: { statusBeforeSuspension: c.status },
    });
    title = 'Campaign suspended';
    body = `"${c.title}" was suspended by the platform. Reason: ${reason}`;
  } else {
    // C18: back to the state before suspension (not in the generic table).
    if (input.expectedVersion !== c.version) throw versionErr(c.version);
    const back = c.statusBeforeSuspension as CampaignStatus | null;
    if (c.status !== 'SUSPENDED' || !back) {
      throw new AppError('INVALID_CAMPAIGN_TRANSITION', undefined, { from: c.status });
    }
    const r = await tx.campaign.updateMany({
      where: { id: c.id, version: c.version, status: 'SUSPENDED', deletedAt: null },
      data: { status: back, statusBeforeSuspension: null, version: { increment: 1 } },
    });
    if (r.count !== 1) throw versionErr(c.version + 1);
    result = { from: 'SUSPENDED', to: back, version: c.version + 1 };
    await audit(tx, actor.req, {
      action: 'campaign.reinstated',
      entityType: 'campaign',
      entityId: c.id,
      organizationId: c.organizationId,
      actorUserId: actor.userId,
      actorType: 'admin',
      before: { status: 'SUSPENDED', version: c.version },
      after: { status: back, version: result.version },
      metadata: { from: 'SUSPENDED', to: back, reason },
    });
    await outbox(tx, statusTopic(back), 'campaign', c.id, {
      campaignId: c.id,
      organizationId: c.organizationId,
      from: 'SUSPENDED',
      to: back,
      version: result.version,
      actorUserId: actor.userId,
    });
    // C18 does not go through applyTransition; it can return the campaign to a joinable state.
    await announceInvitationsIfJoinable(tx, c, back);
    title = 'Campaign reinstated';
    body = `"${c.title}" was reinstated.`;
  }
  const fresh = await tx.campaign.findUniqueOrThrow({ where: { id: c.id } });
  await notifyOrgManagers(
    tx,
    fresh,
    title,
    body,
    `campaign_review:${c.id}:${decision}:v${result.version}`,
  );
  return result;
}

export type { CampaignAggregate };
