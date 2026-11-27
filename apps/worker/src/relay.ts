import type { Prisma, PrismaClient } from '@clipx/database';
import { renderEmail, type EmailTransport } from './email';

export interface RelayOptions {
  workerId: string;
  batchSize: number;
  maxAttempts: number;
  /** Lease after which a "processing" row is considered abandoned (crashed worker). */
  leaseMs: number;
  webOrigin: string;
}

interface ClaimedRow {
  id: string;
  topic: string;
  aggregate_id: string;
  payload: Record<string, unknown>;
  attempts: number;
}

/** Topics owned by this worker. Others stay pending for later-phase consumers. */
export const HANDLED_TOPICS = [
  'email.verification_requested',
  'email.account_exists_notice',
  'email.password_reset_requested',
  'email.password_changed_notice',
  'email.organization_invitation',
  // MS §41 notification emails queued by the API's notify(); recipient = aggregate id (user id).
  'email.notification',
] as const;

/**
 * Remove the raw one-time token from a delivered (or abandoned) email payload.
 * The token's SHA-256 hash lives in its own table, so the link keeps working;
 * only the plaintext copy in the outbox is erased.
 */
export function redactToken(payload: Record<string, unknown>): Record<string, unknown> {
  if (!('token' in payload)) return payload;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { token: _omit, ...rest } = payload;
  return { ...rest, tokenRedacted: true };
}

/** Exponential backoff: 30s, 60s, 120s ... capped at 1h. */
export function backoffMs(attempt: number): number {
  return Math.min(30_000 * 2 ** Math.max(0, attempt - 1), 3_600_000);
}

/**
 * One relay pass (MS §39 durable outbox). Rows are claimed with
 * FOR UPDATE SKIP LOCKED so several workers never take the same row. Delivery
 * is at-least-once; email handlers are safe to repeat.
 */
export async function relayOnce(
  db: PrismaClient,
  transport: EmailTransport,
  opts: RelayOptions,
): Promise<{ done: number; failed: number }> {
  // Reclaim rows whose worker died. A row that already used all attempts (e.g. it crashes
  // the process every time) is failed instead of retried forever, and its token erased.
  await db.$executeRaw`
    UPDATE outbox_events SET
      status = CASE WHEN attempts >= ${opts.maxAttempts} THEN 'failed'::outbox_status ELSE 'pending'::outbox_status END,
      payload = CASE WHEN attempts >= ${opts.maxAttempts} AND payload ? 'token'
                     THEN (payload - 'token') || '{"tokenRedacted": true}'::jsonb ELSE payload END,
      last_error = CASE WHEN attempts >= ${opts.maxAttempts} THEN 'lease expired after final attempt' ELSE last_error END,
      locked_at = NULL, locked_by = NULL
    WHERE status = 'processing' AND locked_at < now() - make_interval(secs => ${opts.leaseMs / 1000})`;

  const rows = await db.$queryRaw<ClaimedRow[]>`
    UPDATE outbox_events
    SET status = 'processing', locked_at = now(), locked_by = ${opts.workerId}, attempts = attempts + 1
    WHERE id IN (
      SELECT id FROM outbox_events
      WHERE status = 'pending' AND available_at <= now() AND topic = ANY(${[...HANDLED_TOPICS]}::text[])
      ORDER BY available_at
      LIMIT ${opts.batchSize}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, topic, aggregate_id, payload, attempts`;

  let done = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      let recipient: string | undefined;
      if (!row.payload.email && row.aggregate_id) {
        recipient = (
          await db.user.findUnique({ where: { id: row.aggregate_id }, select: { email: true } })
        )?.email;
      }
      const msg = renderEmail(row.topic, row.payload, opts.webOrigin, recipient);
      if (msg) await transport.send(msg);
      // Only finish the row if we still hold its lease (another worker may have reclaimed it).
      await db.outboxEvent.updateMany({
        where: { id: row.id, lockedBy: opts.workerId, status: 'processing' },
        data: {
          // The one-time token is only needed to build the link; drop it once sent (MS §45).
          payload: redactToken(row.payload) as Prisma.InputJsonValue,
          status: 'done',
          processedAt: new Date(),
          lockedAt: null,
          lockedBy: null,
          lastError: null,
        },
      });
      done++;
    } catch (e) {
      const attempts = row.attempts; // already counted when the row was claimed
      const terminal = attempts >= opts.maxAttempts;
      await db.outboxEvent.updateMany({
        where: { id: row.id, lockedBy: opts.workerId, status: 'processing' },
        data: {
          // A terminally failed email will never be sent: drop its token too. Retries keep it.
          ...(terminal ? { payload: redactToken(row.payload) as Prisma.InputJsonValue } : {}),
          status: terminal ? 'failed' : 'pending',
          availableAt: new Date(Date.now() + backoffMs(attempts)),
          lockedAt: null,
          lockedBy: null,
          // Error text only; never the payload (it can contain tokens).
          lastError: (e instanceof Error ? e.message : String(e)).slice(0, 1000),
        },
      });
      failed++;
    }
  }
  return { done, failed };
}
