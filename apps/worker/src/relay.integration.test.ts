import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '@clipx/database';
import { startTestDatabase, type TestDatabase } from '@clipx/database/testing';
import { renderEmail, type EmailMessage, type EmailTransport } from './email';
import { backoffMs, relayOnce } from './relay';

let tdb: TestDatabase;
let db: PrismaClient;
const opts = {
  workerId: 'test',
  batchSize: 10,
  maxAttempts: 2,
  leaseMs: 60_000,
  webOrigin: 'http://localhost:3000',
};

beforeAll(async () => {
  tdb = await startTestDatabase();
  db = createPrismaClient(tdb.url);
}, 180_000);
afterAll(async () => {
  await db?.$disconnect();
  await tdb?.stop();
});

const memory = (): EmailTransport & { sent: EmailMessage[] } => {
  const sent: EmailMessage[] = [];
  return { sent, send: async (m) => void sent.push(m) };
};

describe('outbox relay', () => {
  it('delivers pending emails once and marks them done', async () => {
    const ev = await db.outboxEvent.create({
      data: {
        topic: 'email.verification_requested',
        aggregateType: 'user',
        aggregateId: 'u1',
        payload: { email: 'a@example.com', token: 'tok_abc', displayName: 'Asha' },
      },
    });
    const t = memory();
    expect(await relayOnce(db, t, opts)).toEqual({ done: 1, failed: 0 });
    expect(t.sent[0]).toMatchObject({ to: 'a@example.com' });
    expect(t.sent[0]!.text).toContain('/verify-email?token=tok_abc');
    const after = await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } });
    expect(after.status).toBe('done');
    // The plaintext one-time token is erased once the email is sent.
    expect(after.payload).toEqual({
      email: 'a@example.com',
      displayName: 'Asha',
      tokenRedacted: true,
    });
    expect(await relayOnce(db, t, opts)).toEqual({ done: 0, failed: 0 });
    expect(t.sent).toHaveLength(1);
  });

  it('retries with backoff, then marks failed without storing the payload in the error', async () => {
    const ev = await db.outboxEvent.create({
      data: {
        topic: 'email.password_reset_requested',
        aggregateType: 'user',
        aggregateId: 'u2',
        payload: { email: 'b@example.com', token: 'secret-token' },
      },
    });
    const broken: EmailTransport = {
      send: async () => {
        throw new Error('SMTP down');
      },
    };
    await relayOnce(db, broken, opts);
    let row = await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } });
    expect(row).toMatchObject({ status: 'pending', attempts: 1, lastError: 'SMTP down' });
    expect(row.payload).toMatchObject({ token: 'secret-token' }); // kept while a retry is pending
    expect(row.availableAt.getTime()).toBeGreaterThan(Date.now() + 20_000);
    await db.outboxEvent.update({ where: { id: ev.id }, data: { availableAt: new Date() } });
    await relayOnce(db, broken, opts);
    row = await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } });
    expect(row.status).toBe('failed');
    expect(row.lastError).not.toContain('secret-token');
    expect(JSON.stringify(row.payload)).not.toContain('secret-token'); // erased on terminal failure
  });

  it('leaves topics it does not own untouched', async () => {
    const ev = await db.outboxEvent.create({
      data: { topic: 'ledger.something', aggregateType: 'x', aggregateId: '1', payload: {} },
    });
    await relayOnce(db, memory(), opts);
    expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } })).status).toBe(
      'pending',
    );
  });

  it('reclaims rows abandoned by a crashed worker', async () => {
    const ev = await db.outboxEvent.create({
      data: {
        topic: 'email.password_changed_notice',
        aggregateType: 'user',
        aggregateId: 'nobody',
        payload: { email: 'c@example.com' },
        status: 'processing',
        lockedAt: new Date(Date.now() - 10 * 60_000),
        lockedBy: 'dead',
      },
    });
    await relayOnce(db, memory(), opts);
    expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } })).status).toBe('done');
  });
});

describe('outbox relay lease safety', () => {
  it('fails (and redacts) a row that exhausted its attempts instead of retrying forever', async () => {
    const ev = await db.outboxEvent.create({
      data: {
        topic: 'email.verification_requested',
        aggregateType: 'user',
        aggregateId: 'u3',
        payload: { email: 'd@example.com', token: 'crash-token' },
        status: 'processing',
        attempts: opts.maxAttempts,
        lockedAt: new Date(Date.now() - 10 * 60_000),
        lockedBy: 'crashed',
      },
    });
    const t = memory();
    await relayOnce(db, t, opts);
    const row = await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } });
    expect(row.status).toBe('failed');
    expect(JSON.stringify(row.payload)).not.toContain('crash-token');
    expect(t.sent).toHaveLength(0);
  });

  it('does not overwrite a row another worker reclaimed while we were sending', async () => {
    const ev = await db.outboxEvent.create({
      data: {
        topic: 'email.password_changed_notice',
        aggregateType: 'user',
        aggregateId: 'u4',
        payload: { email: 'e@example.com' },
      },
    });
    const slow: EmailTransport = {
      send: async () => {
        // Simulate lease expiry + reclaim by another worker during a slow SMTP call.
        await db.outboxEvent.update({ where: { id: ev.id }, data: { lockedBy: 'worker-b' } });
      },
    };
    expect(await relayOnce(db, slow, opts)).toEqual({ done: 1, failed: 0 });
    const row = await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } });
    expect(row).toMatchObject({ status: 'processing', lockedBy: 'worker-b' });
  });
});

describe('email rendering and backoff', () => {
  it('renders known topics and ignores unknown ones', () => {
    expect(
      renderEmail(
        'email.organization_invitation',
        { email: 'x@y.in', token: 't', organizationName: 'Acme', role: 'brand_admin' },
        'http://w',
      )?.text,
    ).toContain('brand admin');
    expect(renderEmail('unknown.topic', { email: 'x@y.in' }, 'http://w')).toBeNull();
  });
  it('backs off exponentially with a cap', () => {
    expect(backoffMs(1)).toBe(30_000);
    expect(backoffMs(2)).toBe(60_000);
    expect(backoffMs(20)).toBe(3_600_000);
  });
});
