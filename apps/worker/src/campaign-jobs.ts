import type { ServerEnv } from '@clipx/config';
import {
  isFlagEnabled,
  notifyCampaignMembers,
  submissionsClosedNotice,
  type PrismaClient,
} from '@clipx/database';
import { fundingGateFor } from '@clipx/integrations';
import type { JobHandler } from './jobs';

/**
 * Campaign lifecycle jobs (D-024, BACKGROUND_JOBS #4/#5, STATE_MACHINES C7/C10/C11/A5).
 * Every state change is a guarded UPDATE ... WHERE id AND status AND version, with the audit
 * row and outbox event in the same transaction, so duplicate or concurrent runs transition
 * a row exactly once.
 */

const BATCH = 100;

type Db = PrismaClient;
type Tx = Parameters<Parameters<Db['$transaction']>[0]>[0];

async function systemTransition(
  tx: Tx,
  row: { id: string; organizationId: string; version: number },
  from: 'SCHEDULED' | 'ACTIVE' | 'PAUSED',
  to: 'ACTIVE' | 'SUBMISSIONS_CLOSED',
  job: string,
  reason: string,
): Promise<boolean> {
  const r = await tx.campaign.updateMany({
    where: { id: row.id, status: from, version: row.version, deletedAt: null },
    data: { status: to, version: { increment: 1 } },
  });
  if (r.count !== 1) return false;
  const version = row.version + 1;
  await tx.auditLog.create({
    data: {
      action: to === 'ACTIVE' ? 'campaign.activated' : 'campaign.submissions_closed',
      entityType: 'campaign',
      entityId: row.id,
      organizationId: row.organizationId,
      actorType: 'system',
      before: { status: from, version: row.version },
      after: { status: to, version },
      metadata: { from, to, reason, job },
    },
  });
  await tx.outboxEvent.create({
    data: {
      topic: `campaign.${to.toLowerCase()}`,
      aggregateType: 'campaign',
      aggregateId: row.id,
      payload: {
        campaignId: row.id,
        organizationId: row.organizationId,
        from,
        to,
        version,
        actorUserId: null,
        job,
      },
    },
  });
  return true;
}

/**
 * C10/C11 by the system (deadline or end date passed): the transition and the "Campaign
 * ending" notice to every ACTIVE member, in the caller's transaction, with the same text and
 * dedupe key as the brand's close-submissions (R-8). Nothing is notified unless this call made
 * the transition, so a retried or concurrent run sends nothing more.
 */
export async function closeSubmissionsBySystem(
  tx: Tx,
  row: { id: string; organizationId: string; version: number; slug: string; title: string },
  from: 'ACTIVE' | 'PAUSED',
  reason: string,
): Promise<boolean> {
  const moved = await systemTransition(
    tx,
    row,
    from,
    'SUBMISSIONS_CLOSED',
    'campaign-expiration',
    reason,
  );
  if (moved) await notifyCampaignMembers(tx, row, submissionsClosedNotice(row, row.version + 1));
  return moved;
}

/**
 * C7: SCHEDULED -> ACTIVE once `starts_at <= now`, only while the funding gate still reports
 * (simulated) funding that covers the requested budget. Production's gate is always unfunded
 * in Phase 2, so nothing activates there (D-022).
 */
export function campaignSchedulingJob(env: ServerEnv): JobHandler {
  return {
    name: 'campaign-scheduling',
    intervalMs: 30_000,
    async runOnce(db, now) {
      const gate = fundingGateFor(env, db, await isFlagEnabled(db, 'sandbox.funding'));
      const due = await db.campaign.findMany({
        where: { status: 'SCHEDULED', deletedAt: null, startsAt: { lte: now } },
        select: { id: true, organizationId: true, version: true, requestedRewardBudgetMinor: true },
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        take: BATCH,
      });
      let processed = 0;
      for (const c of due) {
        const funding = await gate.getStatus(c.id, c.requestedRewardBudgetMinor);
        if (funding.status !== 'simulated_funded') continue;
        const moved = await db.$transaction((tx) =>
          systemTransition(
            tx,
            c,
            'SCHEDULED',
            'ACTIVE',
            'campaign-scheduling',
            'start time reached',
          ),
        );
        if (moved) processed++;
      }
      return { processed };
    },
  };
}

/** Campaign states in which a PENDING application can no longer be decided (A5). */
const NOT_ACCEPTING = [
  'PAUSED',
  'SUBMISSIONS_CLOSED',
  'SETTLING',
  'COMPLETED',
  'ARCHIVED',
  'CANCELLED',
  'SUSPENDED',
] as const;

/** Invitations expired per transaction (each row: guarded UPDATE + audit + outbox). */
const INVITATION_BATCH = 200;
/** Bound on batches per run so one run cannot hold the scheduler indefinitely. */
const INVITATION_MAX_BATCHES = 50;

/**
 * PENDING campaign invitations past expires_at -> EXPIRED (R-7, STATE_MACHINES §0). Access checks
 * already ignore expired rows; this keeps stored state and the one-pending-per-creator index
 * accurate, and records each transition: a system audit row and a `campaign_invitation.expired`
 * outbox event per invitation.
 *
 * Rows are claimed with FOR UPDATE SKIP LOCKED inside the transaction that changes them, and the
 * UPDATE is guarded on status = PENDING, so overlapping or retried runs (and the API's own sweep
 * or revocation of the same row) transition and record each invitation exactly once.
 */
export function campaignInvitationExpiryJob(): JobHandler {
  return {
    name: 'campaign-invitation-expiry',
    intervalMs: 300_000,
    async runOnce(db, now) {
      let processed = 0;
      for (let batch = 0; batch < INVITATION_MAX_BATCHES; batch++) {
        const n = await db.$transaction(async (tx) => {
          const claimed = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM campaign_invitations
             WHERE status = 'PENDING' AND expires_at <= ${now}
             ORDER BY expires_at, id
             LIMIT ${INVITATION_BATCH}
             FOR UPDATE SKIP LOCKED`;
          if (!claimed.length) return 0;
          const expired = await tx.campaignInvitation.updateManyAndReturn({
            where: { id: { in: claimed.map((r) => r.id) }, status: 'PENDING' },
            data: { status: 'EXPIRED' },
            select: { id: true, campaignId: true, type: true, creatorId: true, expiresAt: true },
          });
          const orgs = new Map(
            (
              await tx.campaign.findMany({
                where: { id: { in: [...new Set(expired.map((i) => i.campaignId))] } },
                select: { id: true, organizationId: true },
              })
            ).map((c) => [c.id, c.organizationId]),
          );
          for (const inv of expired) {
            const reason = 'expires_at passed';
            await tx.auditLog.create({
              data: {
                action: 'campaign.invitation_expired',
                entityType: 'campaign_invitation',
                entityId: inv.id,
                organizationId: orgs.get(inv.campaignId) ?? null,
                actorType: 'system',
                actorUserId: null,
                before: { status: 'PENDING' },
                after: { status: 'EXPIRED' },
                metadata: {
                  type: inv.type,
                  from: 'PENDING',
                  to: 'EXPIRED',
                  reason,
                  job: 'campaign-invitation-expiry',
                  expiresAt: inv.expiresAt.toISOString(),
                },
              },
            });
            await tx.outboxEvent.create({
              data: {
                topic: 'campaign_invitation.expired',
                aggregateType: 'campaign_invitation',
                aggregateId: inv.id,
                payload: {
                  invitationId: inv.id,
                  campaignId: inv.campaignId,
                  type: inv.type,
                  creatorId: inv.creatorId,
                  from: 'PENDING',
                  to: 'EXPIRED',
                  reason,
                },
              },
            });
          }
          return expired.length;
        });
        processed += n;
        if (n < INVITATION_BATCH) break;
      }
      return { processed };
    },
  };
}

/**
 * C10/C11: ACTIVE or PAUSED -> SUBMISSIONS_CLOSED when the submission deadline or the end
 * date has passed, notifying members (R-8). A5: PENDING applications -> EXPIRED when their
 * `expires_at` passed or the campaign is no longer ACTIVE.
 */
export function campaignExpirationJob(): JobHandler {
  return {
    name: 'campaign-expiration',
    intervalMs: 60_000,
    async runOnce(db, now) {
      let processed = 0;
      const closing = await db.campaign.findMany({
        where: {
          status: { in: ['ACTIVE', 'PAUSED'] },
          deletedAt: null,
          OR: [{ submissionDeadlineAt: { lte: now } }, { endsAt: { lte: now } }],
        },
        select: {
          id: true,
          organizationId: true,
          version: true,
          status: true,
          slug: true,
          title: true,
          endsAt: true,
          submissionDeadlineAt: true,
        },
        orderBy: { id: 'asc' },
        take: BATCH,
      });
      for (const c of closing) {
        const reason =
          c.submissionDeadlineAt && c.submissionDeadlineAt <= now
            ? 'submission deadline passed'
            : 'end date passed';
        const moved = await db.$transaction((tx) =>
          closeSubmissionsBySystem(tx, c, c.status as 'ACTIVE' | 'PAUSED', reason),
        );
        if (moved) processed++;
      }

      const stale = await db.campaignApplication.findMany({
        where: {
          status: 'PENDING',
          OR: [
            { expiresAt: { lte: now } },
            { campaign: { status: { in: [...NOT_ACCEPTING] } } },
            { campaign: { deletedAt: { not: null } } },
          ],
        },
        select: {
          id: true,
          version: true,
          campaignId: true,
          creatorId: true,
          expiresAt: true,
          campaign: { select: { organizationId: true, status: true } },
        },
        orderBy: { id: 'asc' },
        take: BATCH,
      });
      for (const a of stale) {
        const reason =
          a.expiresAt && a.expiresAt <= now
            ? 'application expired'
            : `campaign is ${a.campaign.status.toLowerCase()}`;
        const moved = await db.$transaction(async (tx) => {
          const r = await tx.campaignApplication.updateMany({
            where: { id: a.id, status: 'PENDING', version: a.version },
            data: { status: 'EXPIRED', version: { increment: 1 } },
          });
          if (r.count !== 1) return false;
          await tx.auditLog.create({
            data: {
              action: 'campaign_application.expired',
              entityType: 'campaign_application',
              entityId: a.id,
              organizationId: a.campaign.organizationId,
              actorType: 'system',
              before: { status: 'PENDING', version: a.version },
              after: { status: 'EXPIRED', version: a.version + 1 },
              metadata: { from: 'PENDING', to: 'EXPIRED', reason, job: 'campaign-expiration' },
            },
          });
          await tx.outboxEvent.create({
            data: {
              topic: 'campaign_application.expired',
              aggregateType: 'campaign_application',
              aggregateId: a.id,
              payload: {
                applicationId: a.id,
                campaignId: a.campaignId,
                creatorId: a.creatorId,
                from: 'PENDING',
                to: 'EXPIRED',
                reason,
              },
            },
          });
          return true;
        });
        if (moved) processed++;
      }
      return { processed };
    },
  };
}
