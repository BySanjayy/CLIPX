import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadServerEnv } from '@clipx/config';
import { createPrismaClient, type PrismaClient } from '@clipx/database';
import { startTestDatabase, type TestDatabase } from '@clipx/database/testing';
import {
  campaignExpirationJob,
  campaignInvitationExpiryJob,
  campaignSchedulingJob,
} from './campaign-jobs';
import { PollingScheduler } from './jobs';

let tdb: TestDatabase;
let db: PrismaClient;
let userId: string;
let orgId: string;
let n = 0;

const base = {
  DATABASE_URL: 'postgresql://unused@localhost/db',
  JWT_ACCESS_SECRET: 'x'.repeat(40),
};
const sandboxEnv = () =>
  loadServerEnv({ ...base, APP_ENV: 'test', SANDBOX_FUNDING_ENABLED: 'true' });
const ago = (ms: number) => new Date(Date.now() - ms);
const ahead = (ms: number) => new Date(Date.now() + ms);
const DAY = 86_400_000;

beforeAll(async () => {
  tdb = await startTestDatabase();
  db = createPrismaClient(tdb.url);
  userId = (
    await db.user.create({
      data: { email: 'jobs@example.com', displayName: 'Jobs', passwordHash: 'x' },
    })
  ).id;
  orgId = (
    await db.organization.create({
      data: { type: 'brand', name: 'Jobs Org', slug: 'jobs-org', createdById: userId },
    })
  ).id;
}, 180_000);

afterAll(async () => {
  await db?.$disconnect();
  await tdb?.stop();
});

beforeEach(async () => {
  await db.featureFlag.upsert({
    where: { key: 'sandbox.funding' },
    create: { key: 'sandbox.funding', description: 'test', enabled: true },
    update: { enabled: true },
  });
});

async function campaign(data: Record<string, unknown>) {
  return db.campaign.create({
    data: {
      organizationId: orgId,
      createdById: userId,
      title: 'Job campaign',
      slug: `job-campaign-${++n}`,
      requestedRewardBudgetMinor: 500000n,
      ...data,
    },
  });
}

const fund = (campaignId: string, amount = 500000n) =>
  db.sandboxFundingRecord.create({
    data: { campaignId, simulatedRewardBudgetMinor: amount, appEnv: 'test', createdById: userId },
  });

const status = async (id: string) =>
  (await db.campaign.findUniqueOrThrow({ where: { id } })).status;

describe('campaign-scheduling (C7, BR-211)', () => {
  it('activates a due, funded campaign exactly once under concurrent runs', async () => {
    const c = await campaign({ status: 'SCHEDULED', startsAt: ago(60_000), endsAt: ahead(DAY) });
    await fund(c.id);
    const job = campaignSchedulingJob(sandboxEnv());
    const now = new Date();
    const results = await Promise.all([job.runOnce(db, now), job.runOnce(db, now)]);
    expect(results.map((r) => r.processed).sort()).toEqual([0, 1]);
    expect((await job.runOnce(db, new Date())).processed).toBe(0);
    const row = await db.campaign.findUniqueOrThrow({ where: { id: c.id } });
    expect(row).toMatchObject({ status: 'ACTIVE', version: c.version + 1 });
    const audits = await db.auditLog.findMany({ where: { entityId: c.id } });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: 'campaign.activated', actorType: 'system' });
    expect(audits[0]!.metadata).toMatchObject({ from: 'SCHEDULED', to: 'ACTIVE' });
    const events = await db.outboxEvent.findMany({ where: { aggregateId: c.id } });
    expect(events.map((e) => e.topic)).toEqual(['campaign.active']);
  });

  it('does not activate before the start time, without funding, or with the gate off', async () => {
    const future = await campaign({
      status: 'SCHEDULED',
      startsAt: ahead(DAY),
      endsAt: ahead(2 * DAY),
    });
    await fund(future.id);
    const unfunded = await campaign({
      status: 'SCHEDULED',
      startsAt: ago(1000),
      endsAt: ahead(DAY),
    });
    const short = await campaign({ status: 'SCHEDULED', startsAt: ago(1000), endsAt: ahead(DAY) });
    await fund(short.id, 100n); // simulated amount below the requested budget
    const gated = await campaign({ status: 'SCHEDULED', startsAt: ago(1000), endsAt: ahead(DAY) });
    await fund(gated.id);
    await db.featureFlag.update({ where: { key: 'sandbox.funding' }, data: { enabled: false } });
    expect((await campaignSchedulingJob(sandboxEnv()).runOnce(db, new Date())).processed).toBe(0);
    await db.featureFlag.update({ where: { key: 'sandbox.funding' }, data: { enabled: true } });
    // Env gate off (production behaves the same way): nothing is funded.
    const off = loadServerEnv({ ...base, APP_ENV: 'test' });
    expect((await campaignSchedulingJob(off).runOnce(db, new Date())).processed).toBe(0);
    expect(await status(gated.id)).toBe('SCHEDULED');
    // Gate back on: only the funded, due campaign moves.
    await campaignSchedulingJob(sandboxEnv()).runOnce(db, new Date());
    expect(await status(gated.id)).toBe('ACTIVE');
    expect(await status(future.id)).toBe('SCHEDULED');
    expect(await status(unfunded.id)).toBe('SCHEDULED');
    expect(await status(short.id)).toBe('SCHEDULED');
  });

  it('runs through the polling scheduler', async () => {
    const c = await campaign({ status: 'SCHEDULED', startsAt: ago(1000), endsAt: ahead(DAY) });
    await fund(c.id);
    const scheduler = new PollingScheduler([
      campaignSchedulingJob(sandboxEnv()),
      campaignExpirationJob(),
    ]);
    const ran = await scheduler.tick(db);
    expect(Object.keys(ran).sort()).toEqual(['campaign-expiration', 'campaign-scheduling']);
    expect(await status(c.id)).toBe('ACTIVE');
  });
});

describe('campaign-expiration (C10, C11, A5)', () => {
  it('closes submissions once when the deadline or end date passes', async () => {
    const byDeadline = await campaign({
      status: 'ACTIVE',
      startsAt: ago(2 * DAY),
      submissionDeadlineAt: ago(1000),
      endsAt: ahead(DAY),
    });
    const byEnd = await campaign({ status: 'PAUSED', startsAt: ago(2 * DAY), endsAt: ago(1000) });
    const open = await campaign({ status: 'ACTIVE', startsAt: ago(DAY), endsAt: ahead(DAY) });
    const job = campaignExpirationJob();
    const now = new Date();
    await Promise.all([job.runOnce(db, now), job.runOnce(db, now)]);
    await job.runOnce(db, new Date());
    expect(await status(byDeadline.id)).toBe('SUBMISSIONS_CLOSED');
    expect(await status(byEnd.id)).toBe('SUBMISSIONS_CLOSED');
    expect(await status(open.id)).toBe('ACTIVE');
    for (const [c, from, reason] of [
      [byDeadline, 'ACTIVE', 'submission deadline passed'],
      [byEnd, 'PAUSED', 'end date passed'],
    ] as const) {
      const audits = await db.auditLog.findMany({ where: { entityId: c.id } });
      expect(audits).toHaveLength(1);
      expect(audits[0]!.metadata).toMatchObject({ from, to: 'SUBMISSIONS_CLOSED', reason });
      expect(
        await db.outboxEvent.count({
          where: { aggregateId: c.id, topic: 'campaign.submissions_closed' },
        }),
      ).toBe(1);
    }
  });

  it('expires pending applications past expiry or on campaigns that stopped accepting', async () => {
    const active = await campaign({ status: 'ACTIVE', startsAt: ago(DAY), endsAt: ahead(DAY) });
    const closed = await campaign({ status: 'CANCELLED' });
    const creators = await Promise.all(
      [1, 2, 3, 4].map((i) =>
        db.user.create({
          data: { email: `applicant${i}@example.com`, displayName: `A${i}`, passwordHash: 'x' },
        }),
      ),
    );
    const app = (campaignId: string, creatorId: string, expiresAt: Date | null, s = 'PENDING') =>
      db.campaignApplication.create({
        data: {
          campaignId,
          creatorId,
          message: 'Please consider me',
          expiresAt,
          status: s as 'PENDING',
        },
      });
    const expired = await app(active.id, creators[0]!.id, ago(1000));
    const fresh = await app(active.id, creators[1]!.id, ahead(DAY));
    const onClosed = await app(closed.id, creators[2]!.id, null);
    const decided = await app(active.id, creators[3]!.id, ago(1000), 'DECLINED');
    const job = campaignExpirationJob();
    const now = new Date();
    await Promise.all([job.runOnce(db, now), job.runOnce(db, now)]);
    const st = async (id: string) =>
      (await db.campaignApplication.findUniqueOrThrow({ where: { id } })).status;
    expect(await st(expired.id)).toBe('EXPIRED');
    expect(await st(onClosed.id)).toBe('EXPIRED');
    expect(await st(fresh.id)).toBe('PENDING');
    expect(await st(decided.id)).toBe('DECLINED');
    for (const a of [expired, onClosed]) {
      expect(await db.auditLog.count({ where: { entityId: a.id } })).toBe(1);
      expect(
        await db.outboxEvent.count({
          where: { aggregateId: a.id, topic: 'campaign_application.expired' },
        }),
      ).toBe(1);
    }
    const audit = await db.auditLog.findFirstOrThrow({ where: { entityId: onClosed.id } });
    expect(audit.metadata).toMatchObject({ reason: 'campaign is cancelled' });
    expect((await job.runOnce(db, new Date())).processed).toBe(0);
  });
});

describe('campaign-invitation-expiry (security review F1)', () => {
  it('expires only PENDING invitations past expires_at; repeat runs are no-ops', async () => {
    const c = await campaign({ visibility: 'PRIVATE', status: 'ACTIVE' });
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 86_400_000);
    const mk = (tokenHash: string, expiresAt: Date, status: 'PENDING' | 'ACCEPTED' = 'PENDING') =>
      db.campaignInvitation.create({
        data: { campaignId: c.id, type: 'LINK', tokenHash, expiresAt, status, createdById: userId },
      });
    const stale = await mk('a'.repeat(64), past);
    const fresh = await mk('b'.repeat(64), future);
    const used = await mk('c'.repeat(64), past, 'ACCEPTED');
    const job = campaignInvitationExpiryJob();
    expect((await job.runOnce(db, new Date())).processed).toBe(1);
    const by = async (id: string) =>
      (await db.campaignInvitation.findUniqueOrThrow({ where: { id } })).status;
    expect(await by(stale.id)).toBe('EXPIRED');
    expect(await by(fresh.id)).toBe('PENDING');
    expect(await by(used.id)).toBe('ACCEPTED');
    expect((await job.runOnce(db, new Date())).processed).toBe(0);
  });
});
