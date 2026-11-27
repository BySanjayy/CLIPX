import type { JobHandler } from './jobs';

/**
 * Outbox retention (D-030, MS §45 "retention schedules"):
 * 1. An unsent email whose one-time token has already expired can never be useful:
 *    mark it failed and erase the token.
 * 2. Delivered or failed email events are purged after 30 days (the token tables keep
 *    only hashes; audit_logs keep the history).
 */
export const RETENTION = {
  purgeAfterDays: 30,
  /** Must match the API token lifetimes (D-019). */
  tokenTtlHours: {
    'email.verification_requested': 24,
    'email.password_reset_requested': 1,
    'email.organization_invitation': 24 * 7,
  } as Record<string, number>,
};

export const outboxRetentionJob: JobHandler = {
  name: 'outbox-retention',
  intervalMs: 10 * 60_000,
  async runOnce(db, now) {
    let processed = 0;
    for (const [topic, hours] of Object.entries(RETENTION.tokenTtlHours)) {
      processed += await db.$executeRaw`
        UPDATE outbox_events SET
          status = 'failed',
          payload = (payload - 'token') || '{"tokenRedacted": true}'::jsonb,
          last_error = 'token expired before delivery',
          locked_at = NULL, locked_by = NULL
        WHERE topic = ${topic} AND status = 'pending'
          AND created_at < ${new Date(now.getTime() - hours * 3_600_000)}`;
    }
    processed += await db.$executeRaw`
      DELETE FROM outbox_events
      WHERE topic LIKE 'email.%' AND status IN ('done', 'failed')
        AND created_at < ${new Date(now.getTime() - RETENTION.purgeAfterDays * 86_400_000)}`;
    return { processed };
  },
};
