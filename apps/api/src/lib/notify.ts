import type { Prisma, Tx } from '@clipx/database';
import { outbox } from './audit';

/**
 * MS §41 notification types used in Phase 2 (plus three Phase 2 additions, D-031).
 * Never include private financial detail in title/body/data (BR-1405).
 */
export const NOTIFICATION_TYPES = [
  'welcome',
  'campaign_recommendation',
  'campaign_application_received',
  'application_accepted',
  'application_declined',
  'campaign_paused',
  'campaign_ending',
  'support_ticket_update',
  // Phase 2 additions (not named in MS §41; needed by Phase 2 flows)
  'campaign_review_decision',
  'campaign_invitation',
  'agency_client_invitation',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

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
  const pref = await tx.notificationPreference.findUnique({
    where: { userId_type: { userId: input.userId, type: input.type } },
  });
  const inApp = pref?.inApp ?? true;
  const email = pref?.email ?? true;
  let created = false;
  if (inApp) {
    const res = await tx.notification.createMany({
      data: [
        {
          userId: input.userId,
          type: input.type,
          title: input.title.slice(0, 160),
          body: input.body.slice(0, 1000),
          data: input.data ?? {},
          dedupeKey: input.dedupeKey.slice(0, 200),
        },
      ],
      skipDuplicates: true,
    });
    created = res.count > 0;
  }
  const already = !created && inApp;
  if (email && !already) {
    await outbox(tx, 'email.notification', 'user', input.userId, {
      type: input.type,
      title: input.title.slice(0, 160),
      body: input.body.slice(0, 1000),
      dedupeKey: input.dedupeKey,
    });
  }
}
