/**
 * Review batch C, finding F3: the outbox relay on a database whose default TimeZone is not UTC.
 *
 * The relay claims rows with `available_at <= now()` in raw SQL, while the retry time after a
 * failed delivery (`availableAt = now + backoff`) is written through Prisma. Both must be the
 * same clock: a failed email is not retried before its backoff and is retried after it. Each
 * block runs against a database whose default TimeZone is UTC, Asia/Kolkata (fixed +05:30) or
 * America/New_York (DST).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '@clipx/database';
import { startTestDatabase, type TestDatabase } from '@clipx/database/testing';
import type { EmailMessage, EmailTransport } from './email';
import { backoffMs, relayOnce } from './relay';

const ZONES = ['UTC', 'Asia/Kolkata', 'America/New_York'] as const;

const opts = {
  workerId: 'tz-test',
  batchSize: 10,
  maxAttempts: 3,
  leaseMs: 60_000,
  webOrigin: 'http://localhost:3000',
};

const working = (): EmailTransport & { sent: EmailMessage[] } => {
  const sent: EmailMessage[] = [];
  return { sent, send: async (m) => void sent.push(m) };
};
const broken: EmailTransport = {
  send: async () => {
    throw new Error('SMTP down');
  },
};

describe.each(ZONES)('outbox relay on a database whose default TimeZone is %s', (zone) => {
  let tdb: TestDatabase;
  let db: PrismaClient;

  beforeAll(async () => {
    tdb = await startTestDatabase({ timeZone: zone });
    db = createPrismaClient(tdb.url);
  }, 180_000);
  afterAll(async () => {
    await db?.$disconnect();
    await tdb?.stop();
  });

  /** Seconds until the server's own clock reaches the row's available_at. */
  const waitSeconds = async (id: string) =>
    (
      await db.$queryRaw<{ wait: number }[]>`
        SELECT extract(epoch FROM (available_at - now()))::float8 AS wait
        FROM outbox_events WHERE id = ${id}::uuid`
    )[0]!.wait;

  const resetEmail = (n: number) =>
    db.outboxEvent.create({
      data: {
        topic: 'email.password_reset_requested',
        aggregateType: 'user',
        aggregateId: `tz-${zone}-${n}`,
        payload: { email: `tz${n}@example.com`, token: 'tz-secret-token' },
      },
    });

  it('a failed email is not retried before its backoff and is retried after it', async () => {
    const ev = await resetEmail(1);
    // A new event is due at once: the first pass attempts it.
    expect(await relayOnce(db, broken, opts)).toEqual({ done: 0, failed: 1 });
    let row = await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } });
    expect(row).toMatchObject({ status: 'pending', attempts: 1, lastError: 'SMTP down' });
    expect(row.availableAt.getTime()).toBeGreaterThan(Date.now() + 20_000);

    // Before the backoff has passed, even a working transport is not given the email.
    const transport = working();
    expect(await relayOnce(db, transport, opts)).toEqual({ done: 0, failed: 0 });
    expect(transport.sent).toHaveLength(0);
    row = await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } });
    expect(row).toMatchObject({ status: 'pending', attempts: 1 });

    // The backoff passes (the retry time moves one second into the past, as the clock would).
    await db.outboxEvent.update({
      where: { id: ev.id },
      data: { availableAt: new Date(Date.now() - 1000) },
    });
    expect(await relayOnce(db, transport, opts)).toEqual({ done: 1, failed: 0 });
    expect(transport.sent).toHaveLength(1);
    expect(transport.sent[0]).toMatchObject({ to: 'tz1@example.com' });
    row = await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } });
    expect(row).toMatchObject({ status: 'done', attempts: 2, lastError: null });
  });

  it('available_at is on the server clock: due at once when new, 30 s ahead after one failure', async () => {
    const ev = await resetEmail(2);
    expect(Math.abs(await waitSeconds(ev.id))).toBeLessThan(5);
    await relayOnce(db, broken, opts);
    const row = await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } });
    expect(row).toMatchObject({ status: 'pending', attempts: 1 });
    expect(backoffMs(1)).toBe(30_000);
    expect(row.availableAt.getTime()).toBeGreaterThan(Date.now() + 20_000);
    expect(row.availableAt.getTime()).toBeLessThanOrEqual(Date.now() + 30_000);
    const wait = await waitSeconds(ev.id);
    expect(wait).toBeGreaterThan(20);
    expect(wait).toBeLessThanOrEqual(30);
  });
});
