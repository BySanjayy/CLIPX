/**
 * Review batch C, finding F3: time-zone correctness of the Prisma connection.
 *
 * The pg driver adapter sends a JS Date as UTC wall-clock text without an offset and reads a
 * timestamptz back as if its text were UTC. That is only correct when the session TimeZone is
 * UTC. On a server or database whose default is another zone, every instant written through
 * Prisma is stored shifted by the zone's offset, so raw SQL comparisons with now() are wrong
 * (expiry, scheduling, retry backoff), and in a zone with daylight saving time some instants
 * do not even survive a round trip.
 *
 * createPrismaClient must therefore run every pooled connection with session TimeZone UTC,
 * whatever the server, database or role default is. Each block below runs against a database
 * whose default TimeZone is UTC, Asia/Kolkata (fixed +05:30) or America/New_York (DST).
 */
import nodePg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from './client';
import { startTestDatabase, type TestDatabase } from './testing';

const ZONES = ['UTC', 'Asia/Kolkata', 'America/New_York'] as const;

/** New York: 02:00 EST -> 03:00 EDT at 07:00Z on 2026-03-08; 02:00 EDT -> 01:00 EST at 06:00Z on 2026-11-01. */
const DST_INSTANTS = [
  // Around the spring-forward instant.
  '2026-03-08T06:59:59.999Z',
  '2026-03-08T07:00:00.000Z',
  '2026-03-08T07:00:00.001Z',
  // UTC wall-clock times that do not exist as New York local time (02:00-03:00 is skipped).
  '2026-03-08T02:00:00.000Z',
  '2026-03-08T02:30:00.000Z',
  '2026-03-08T02:59:59.999Z',
  '2026-03-08T03:00:00.000Z',
  // Around the fall-back instant.
  '2026-11-01T05:59:59.999Z',
  '2026-11-01T06:00:00.000Z',
  '2026-11-01T06:00:00.001Z',
  // UTC wall-clock times that occur twice as New York local time (01:00-02:00 repeats).
  '2026-11-01T00:59:59.999Z',
  '2026-11-01T01:00:00.000Z',
  '2026-11-01T01:30:00.000Z',
  '2026-11-01T02:00:00.000Z',
  // Ordinary instants in winter and summer, and the IST midnight boundary.
  '2026-01-15T12:00:00.000Z',
  '2026-07-15T12:00:00.123Z',
  '2026-11-27T18:30:00.000Z',
];

let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(++seq).toString(36)}`;

describe.each(ZONES)('Prisma client on a database whose default TimeZone is %s', (zone) => {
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

  const outboxAt = (availableAt: Date) =>
    db.outboxEvent.create({
      data: {
        topic: 'test.timezone',
        aggregateType: 'test',
        aggregateId: uniq(),
        payload: {},
        availableAt,
      },
    });

  const expiringAt = (scope: string, key: string, expiresAt: Date) =>
    db.idempotencyRecord.create({
      data: { scope, key, requestFingerprint: 'f'.repeat(64), expiresAt },
    });

  it('the database default really is this zone for a client that does not choose one', async () => {
    const plain = new nodePg.Client({ connectionString: tdb.url });
    await plain.connect();
    try {
      const res = await plain.query<{ TimeZone: string }>('SHOW TimeZone');
      expect(res.rows[0]!.TimeZone).toBe(zone);
    } finally {
      await plain.end();
    }
  });

  it('runs every pooled connection with session TimeZone UTC', async () => {
    expect(await db.$queryRawUnsafe('SHOW TimeZone')).toEqual([{ TimeZone: 'UTC' }]);
    // Concurrent slow queries force the pool to open several connections.
    const sessions = await Promise.all(
      Array.from(
        { length: 6 },
        () =>
          db.$queryRaw<{ tz: string; pid: number }[]>`
          SELECT current_setting('TimeZone') AS tz, pg_backend_pid() AS pid,
                 (SELECT count(*)::int FROM pg_sleep(0.3)) AS slept`,
      ),
    );
    expect(sessions.map((s) => s[0]!.tz)).toEqual(Array(6).fill('UTC'));
    expect(new Set(sessions.map((s) => s[0]!.pid)).size).toBeGreaterThan(1);
    // Inside an interactive transaction, and after RESET ALL: UTC is the session default, not
    // a SET that a reset would undo.
    const inTx = await db.$transaction(async (tx) => {
      const first = await tx.$queryRaw<{ tz: string }[]>`SELECT current_setting('TimeZone') AS tz`;
      await tx.$executeRawUnsafe('RESET ALL');
      const second = await tx.$queryRaw<{ tz: string }[]>`SELECT current_setting('TimeZone') AS tz`;
      return [first[0]!.tz, second[0]!.tz];
    });
    expect(inTx).toEqual(['UTC', 'UTC']);
  });

  it('keeps UTC when the connection string carries its own options, and keeps those options', async () => {
    const url = new URL(tdb.url);
    url.searchParams.set('options', '-c TimeZone=Asia/Tokyo -c statement_timeout=12345');
    const other = createPrismaClient(url.toString());
    try {
      expect(await other.$queryRawUnsafe('SHOW TimeZone')).toEqual([{ TimeZone: 'UTC' }]);
      expect(await other.$queryRawUnsafe('SHOW statement_timeout')).toEqual([
        { statement_timeout: '12345ms' },
      ]);
    } finally {
      await other.$disconnect();
    }
  });

  // ALTER ROLE changes a server-wide default: only on the throwaway embedded cluster.
  it.skipIf(!!process.env.TEST_DATABASE_URL)(
    'keeps UTC when the role has its own default TimeZone',
    async () => {
      await db.$executeRawUnsafe(`ALTER ROLE CURRENT_USER SET timezone TO 'Pacific/Auckland'`);
      const fresh = createPrismaClient(tdb.url);
      try {
        expect(await fresh.$queryRawUnsafe('SHOW TimeZone')).toEqual([{ TimeZone: 'UTC' }]);
      } finally {
        await fresh.$disconnect();
        await db.$executeRawUnsafe('ALTER ROLE CURRENT_USER RESET timezone');
      }
    },
  );

  it('a Date written through Prisma is the same instant as now() in raw SQL', async () => {
    const ev = await outboxAt(new Date());
    const [stored] = await db.$queryRaw<{ skew: number }[]>`
      SELECT extract(epoch FROM (available_at - now()))::float8 AS skew
      FROM outbox_events WHERE id = ${ev.id}::uuid`;
    expect(Math.abs(stored!.skew)).toBeLessThan(5);
    // A Date bound as a raw SQL parameter.
    const [param] = await db.$queryRaw<{ skew: number }[]>`
      SELECT extract(epoch FROM (${new Date()}::timestamptz - now()))::float8 AS skew`;
    expect(Math.abs(param!.skew)).toBeLessThan(5);
    // The server's now(), and a column the server filled with now(), read back as the present.
    const [server] = await db.$queryRaw<{ now: Date }[]>`SELECT now() AS now`;
    expect(Math.abs(server!.now.getTime() - Date.now())).toBeLessThan(5000);
    const [raw] = await db.$queryRaw<{ id: string; created_at: Date }[]>`
      INSERT INTO outbox_events (id, topic, aggregate_type, aggregate_id, payload)
      VALUES (gen_random_uuid(), 'test.timezone', 'test', ${uniq()}, '{}'::jsonb)
      RETURNING id::text AS id, created_at`;
    expect(Math.abs(raw!.created_at.getTime() - Date.now())).toBeLessThan(5000);
    const viaModel = await db.outboxEvent.findUniqueOrThrow({ where: { id: raw!.id } });
    expect(Math.abs(viaModel.createdAt.getTime() - Date.now())).toBeLessThan(5000);
    expect(Math.abs(viaModel.availableAt.getTime() - Date.now())).toBeLessThan(5000);
  });

  it('stores and returns exact instants on both sides of the New York DST transitions', async () => {
    for (const isoInstant of DST_INSTANTS) {
      const instant = new Date(isoInstant);
      const ev = await outboxAt(instant);
      // Round trip through the model API.
      expect(ev.availableAt.toISOString(), isoInstant).toBe(isoInstant);
      const again = await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } });
      expect(again.availableAt.toISOString(), isoInstant).toBe(isoInstant);
      // The stored instant itself, computed by the server (independent of the session zone).
      const [row] = await db.$queryRaw<
        { ms: bigint; utc: string; same: boolean; available_at: Date }[]
      >`
        SELECT (extract(epoch FROM available_at) * 1000)::bigint AS ms,
               to_char(available_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS utc,
               available_at = ${isoInstant}::timestamptz AS same,
               available_at
        FROM outbox_events WHERE id = ${ev.id}::uuid`;
      expect(Number(row!.ms), isoInstant).toBe(instant.getTime());
      expect(row!.utc, isoInstant).toBe(isoInstant);
      expect(row!.same, isoInstant).toBe(true);
      expect(row!.available_at.toISOString(), isoInstant).toBe(isoInstant);
      // A Date filter finds exactly this row.
      expect(
        await db.outboxEvent.count({ where: { id: ev.id, availableAt: instant } }),
        isoInstant,
      ).toBe(1);
    }
    // One real hour apart stays one hour apart across the fall-back transition.
    const [gap] = await db.$queryRaw<{ seconds: number }[]>`
      SELECT extract(epoch FROM (${new Date('2026-11-01T06:30:00.000Z')}::timestamptz
        - ${new Date('2026-11-01T05:30:00.000Z')}::timestamptz))::float8 AS seconds`;
    expect(gap!.seconds).toBe(3600);
  });

  it('compares exactly one millisecond before and after an expiry', async () => {
    const scope = `tz-boundary-${uniq()}`;
    for (const isoExpiry of [
      '2026-03-08T07:00:00.000Z',
      '2026-11-01T06:00:00.000Z',
      '2026-11-27T18:30:00.000Z',
    ]) {
      const expiry = new Date(isoExpiry);
      const before = new Date(expiry.getTime() - 1);
      const after = new Date(expiry.getTime() + 1);
      const rec = await expiringAt(scope, isoExpiry, expiry);
      expect(rec.expiresAt.getTime()).toBe(expiry.getTime());
      // Against instants given to the server with an explicit offset (no session zone involved).
      const [abs] = await db.$queryRaw<
        { live_before: boolean; live_at: boolean; live_after: boolean }[]
      >`
        SELECT expires_at > ${before.toISOString()}::timestamptz AS live_before,
               expires_at > ${isoExpiry}::timestamptz AS live_at,
               expires_at > ${after.toISOString()}::timestamptz AS live_after
        FROM idempotency_records WHERE id = ${rec.id}::uuid`;
      expect(abs, isoExpiry).toEqual({ live_before: true, live_at: false, live_after: false });
      // Against Date parameters.
      const [bound] = await db.$queryRaw<
        { live_before: boolean; live_at: boolean; live_after: boolean }[]
      >`
        SELECT expires_at > ${before} AS live_before, expires_at > ${expiry} AS live_at,
               expires_at > ${after} AS live_after
        FROM idempotency_records WHERE id = ${rec.id}::uuid`;
      expect(bound, isoExpiry).toEqual({ live_before: true, live_at: false, live_after: false });
      // Through model filters.
      const live = (now: Date) =>
        db.idempotencyRecord.count({ where: { id: rec.id, expiresAt: { gt: now } } });
      expect([await live(before), await live(expiry), await live(after)], isoExpiry).toEqual([
        1, 0, 0,
      ]);
    }
  });

  it('raw "expires_at > now()" is true 60 s before the expiry and false 60 s after it', async () => {
    const scope = `tz-now-${uniq()}`;
    await expiringAt(scope, 'ahead', new Date(Date.now() + 60_000));
    await expiringAt(scope, 'passed', new Date(Date.now() - 60_000));
    const rows = await db.$queryRaw<{ key: string; live: boolean; seconds: number }[]>`
      SELECT key, expires_at > now() AS live,
             extract(epoch FROM (expires_at - now()))::float8 AS seconds
      FROM idempotency_records WHERE scope = ${scope} ORDER BY key`;
    expect(rows.map((r) => [r.key, r.live])).toEqual([
      ['ahead', true],
      ['passed', false],
    ]);
    expect(rows[0]!.seconds).toBeGreaterThan(50);
    expect(rows[0]!.seconds).toBeLessThanOrEqual(60);
    expect(rows[1]!.seconds).toBeLessThan(-60);
    expect(rows[1]!.seconds).toBeGreaterThan(-70);
  });
});
