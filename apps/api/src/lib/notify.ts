import type { Prisma, Tx } from '@clipx/database';
import { outbox } from './audit';

import {
  NOTIFICATION_TYPES,
  isGatedNotificationType,
  type NotificationType,
} from '@clipx/contracts';

/** Re-exported for existing imports; the list lives in @clipx/contracts (shared with web). */
export { NOTIFICATION_TYPES, type NotificationType };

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
    await outbox(tx, 'email.notification', 'user', input.userId, {
      type: input.type,
      title: input.title.slice(0, 160),
      body: input.body.slice(0, 1000),
      dedupeKey: input.dedupeKey,
    });
  }
}
