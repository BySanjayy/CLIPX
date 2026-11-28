import { isGatedNotificationType, type NotificationType } from '@clipx/contracts';
import type { Prisma, Tx } from './client';

/**
 * In-app notifications and their email (MS §41), shared by the API and the worker so both
 * deliver through one code path: preferences, gated types and dedupe behave identically
 * whether a person or a job caused the event (R-8).
 */
export interface NotifyInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  /** UI routing data only (ids, paths). */
  data?: Prisma.InputJsonValue;
  /** Unique per user: the same event never notifies twice (replay-safe). */
  dedupeKey: string;
}

/**
 * Create the in-app notification and queue the email in the caller's transaction,
 * honouring the user's preferences. Idempotent by (userId, dedupeKey).
 */
export async function notify(tx: Tx, input: NotifyInput): Promise<void> {
  // Gated types (acceptance criterion 21) are never delivered: no row, no email.
  if (isGatedNotificationType(input.type)) return;
  const pref = await tx.notificationPreference.findUnique({
    where: { userId_type: { userId: input.userId, type: input.type } },
  });
  const inApp = pref?.inApp ?? true;
  const email = pref?.email ?? true;
  // The row is the dedupe record for BOTH channels: it is always written (hidden via
  // deletedAt when in-app is off), and email is queued only when the row is new, so a
  // replayed event never sends a second email.
  const res = await tx.notification.createMany({
    data: [
      {
        userId: input.userId,
        type: input.type,
        title: input.title.slice(0, 160),
        body: input.body.slice(0, 1000),
        data: input.data ?? {},
        dedupeKey: input.dedupeKey.slice(0, 200),
        deletedAt: inApp ? null : new Date(),
      },
    ],
    skipDuplicates: true,
  });
  if (res.count > 0 && email) {
    await tx.outboxEvent.create({
      data: {
        topic: 'email.notification',
        aggregateType: 'user',
        aggregateId: input.userId,
        payload: {
          type: input.type,
          title: input.title.slice(0, 160),
          body: input.body.slice(0, 1000),
          dedupeKey: input.dedupeKey,
        },
      },
    });
  }
}

export interface CampaignNotice {
  type: NotificationType;
  title: string;
  body: string;
  dedupeKey: string;
}

/** Notify every ACTIVE creator member of a campaign (one dedupe key per event). */
export async function notifyCampaignMembers(
  tx: Tx,
  campaign: { id: string; slug: string },
  notice: CampaignNotice,
): Promise<number> {
  const members = await tx.campaignMember.findMany({
    where: { campaignId: campaign.id, status: 'ACTIVE' },
    select: { creatorId: true },
    orderBy: { id: 'asc' },
  });
  for (const m of members) {
    await notify(tx, {
      userId: m.creatorId,
      ...notice,
      data: { campaignId: campaign.id, slug: campaign.slug },
    });
  }
  return members.length;
}

/**
 * C10/C11 "Campaign ending" notice: the same text and dedupe key whether the brand closes
 * submissions or the deadline job does. `version` is the campaign version after the change.
 */
export function submissionsClosedNotice(
  c: { id: string; title: string },
  version: number,
): CampaignNotice {
  return {
    type: 'campaign_ending',
    title: 'Campaign submissions closed',
    body: `"${c.title}" is no longer accepting new submissions.`,
    dedupeKey: `campaign_ending:${c.id}:v${version}`,
  };
}
