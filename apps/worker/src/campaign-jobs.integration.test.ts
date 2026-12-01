import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadServerEnv } from '@clipx/config';
import {
  FAN_OUT_TX,
  NOTIFY_BATCH_SIZE,
  createPrismaClient,
  notify,
  submissionsClosedNotice,
  type PrismaClient,
} from '@clipx/database';
import { startTestDatabase, type TestDatabase } from '@clipx/database/testing';
import {
  campaignExpirationJob,
  campaignInvitationExpiryJob,
  campaignSchedulingJob,
  closeSubmissionsBySystem,
  type JobLog,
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

describe('campaign-invitation-expiry audit and outbox (R-7, STATE_MACHINES §0)', () => {
  let tok = 0;
  const staleInvitations = async (count: number) => {
    const c = await campaign({ visibility: 'PRIVATE', status: 'ACTIVE' });
    const rows = [];
    for (let i = 0; i < count; i++) {
      rows.push(
        await db.campaignInvitation.create({
          data: {
            campaignId: c.id,
            type: 'LINK',
            tokenHash: `r7-${++tok}`.padEnd(64, 'f'),
            expiresAt: ago(60_000),
            createdById: userId,
          },
        }),
      );
    }
    return { c, rows };
  };
  const expectOneEach = async (ids: string[], campaignId: string) => {
    for (const id of ids) {
      const audits = await db.auditLog.findMany({ where: { entityId: id } });
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: 'campaign.invitation_expired',
        entityType: 'campaign_invitation',
        organizationId: orgId,
        actorType: 'system',
        actorUserId: null,
        before: { status: 'PENDING' },
        after: { status: 'EXPIRED' },
        metadata: {
          from: 'PENDING',
          to: 'EXPIRED',
          reason: 'expires_at passed',
          job: 'campaign-invitation-expiry',
        },
      });
      const events = await db.outboxEvent.findMany({ where: { aggregateId: id } });
      expect(events.map((e) => e.topic)).toEqual(['campaign_invitation.expired']);
      expect(events[0]!.payload).toMatchObject({
        invitationId: id,
        campaignId,
        type: 'LINK',
        from: 'PENDING',
        to: 'EXPIRED',
      });
      expect((await db.campaignInvitation.findUniqueOrThrow({ where: { id } })).status).toBe(
        'EXPIRED',
      );
    }
  };

  it('writes one system audit row and one outbox row per expired invitation; a re-run writes nothing', async () => {
    const { c, rows } = await staleInvitations(3);
    const job = campaignInvitationExpiryJob();
    expect((await job.runOnce(db, new Date())).processed).toBe(3);
    expect((await job.runOnce(db, new Date())).processed).toBe(0);
    await expectOneEach(
      rows.map((r) => r.id),
      c.id,
    );
  });

  it('two concurrent runs expire each invitation exactly once', async () => {
    const { c, rows } = await staleInvitations(25);
    const job = campaignInvitationExpiryJob();
    const now = new Date();
    const results = await Promise.all([
      job.runOnce(db, now),
      job.runOnce(db, now),
      job.runOnce(db, now),
    ]);
    expect(results.reduce((s, r) => s + r.processed, 0)).toBe(25);
    await expectOneEach(
      rows.map((r) => r.id),
      c.id,
    );
  });
});

describe('campaign-expiration notifies members (R-8, C10/C11 campaign_ending)', () => {
  let m = 0;
  const person = async () =>
    db.user.create({
      data: {
        email: `member-${++m}-${Date.now()}@example.com`,
        displayName: 'M',
        passwordHash: 'x',
      },
    });
  const member = async (campaignId: string, status: 'ACTIVE' | 'LEFT' | 'REMOVED' = 'ACTIVE') => {
    const u = await person();
    await db.campaignMember.create({
      data: { campaignId, creatorId: u.id, joinedVia: 'OPEN_JOIN', status },
    });
    return u;
  };
  const closingCampaign = (title: string) =>
    campaign({
      title,
      status: 'ACTIVE',
      startsAt: ago(2 * DAY),
      submissionDeadlineAt: ago(1000),
      endsAt: ahead(DAY),
    });
  const notes = (userId: string) =>
    db.notification.findMany({ where: { userId, type: 'campaign_ending' } });
  const emails = (userId: string) =>
    db.outboxEvent.findMany({ where: { topic: 'email.notification', aggregateId: userId } });

  it('notifies ACTIVE members once, never non-members or LEFT/REMOVED members; re-runs add nothing', async () => {
    const c = await closingCampaign('Deadline Campaign');
    const a = await member(c.id);
    const b = await member(c.id);
    const left = await member(c.id, 'LEFT');
    const removed = await member(c.id, 'REMOVED');
    const outsider = await person();
    const job = campaignExpirationJob();
    await Promise.all([job.runOnce(db, new Date()), job.runOnce(db, new Date())]);
    await job.runOnce(db, new Date());
    expect(await status(c.id)).toBe('SUBMISSIONS_CLOSED');
    for (const u of [a, b]) {
      const rows = await notes(u.id);
      expect(rows).toHaveLength(1);
      // Same text, data and dedupe key as the manual close-submissions path.
      expect(rows[0]).toMatchObject({
        title: 'Campaign submissions closed',
        body: '"Deadline Campaign" is no longer accepting new submissions.',
        dedupeKey: `campaign_ending:${c.id}:v${c.version + 1}`,
        data: { campaignId: c.id, slug: c.slug },
        deletedAt: null,
      });
      expect(await emails(u.id)).toHaveLength(1);
    }
    for (const u of [left, removed, outsider]) {
      expect(await notes(u.id)).toHaveLength(0);
      expect(await emails(u.id)).toHaveLength(0);
    }
  });

  it('honours preferences: in-app off hides the row (dedupe still holds); email only when on', async () => {
    const c = await closingCampaign('Preference Campaign');
    const quiet = await member(c.id);
    const noEmail = await member(c.id);
    await db.notificationPreference.create({
      data: { userId: quiet.id, type: 'campaign_ending', inApp: false, email: true },
    });
    await db.notificationPreference.create({
      data: { userId: noEmail.id, type: 'campaign_ending', inApp: true, email: false },
    });
    const job = campaignExpirationJob();
    await job.runOnce(db, new Date());
    await job.runOnce(db, new Date());
    const hidden = await notes(quiet.id);
    expect(hidden).toHaveLength(1);
    expect(hidden[0]!.deletedAt).not.toBeNull();
    expect(await emails(quiet.id)).toHaveLength(1);
    const visible = await notes(noEmail.id);
    expect(visible).toHaveLength(1);
    expect(visible[0]!.deletedAt).toBeNull();
    expect(await emails(noEmail.id)).toHaveLength(0);
  });

  it('notifies nothing when the transition does not happen or is rolled back', async () => {
    const c = await closingCampaign('Stale Campaign');
    const u = await member(c.id);
    // Stale version: the guarded UPDATE matches nothing, so nobody is notified.
    const moved = await db.$transaction((tx) =>
      closeSubmissionsBySystem(tx, { ...c, version: c.version - 1 }, 'ACTIVE', 'test'),
    );
    expect(moved).toBe(false);
    expect(await notes(u.id)).toHaveLength(0);
    // Same transaction: a failure after the notification rolls the notification back too.
    await expect(
      db.$transaction(async (tx) => {
        expect(await closeSubmissionsBySystem(tx, c, 'ACTIVE', 'test')).toBe(true);
        throw new Error('fail after transition');
      }),
    ).rejects.toThrow('fail after transition');
    expect(await status(c.id)).toBe('ACTIVE');
    expect(await notes(u.id)).toHaveLength(0);
    expect(await emails(u.id)).toHaveLength(0);
    expect(await db.auditLog.count({ where: { entityId: c.id } })).toBe(0);
  });
});

// ───────────── F4 and F2 (review findings): bounded fan-out, isolation, invitation notices ─────────────

/** Collects what a job logs instead of printing it. */
function captureLog() {
  const errors: { obj: Record<string, unknown>; msg: string }[] = [];
  const log: JobLog = { error: (obj, msg) => errors.push({ obj, msg }) };
  return { log, errors };
}

let bulk = 0;
/** `count` users created with one statement. */
async function people(count: number): Promise<string[]> {
  const tag = `bulk-${++bulk}-${Date.now().toString(36)}`;
  const rows = await db.user.createManyAndReturn({
    data: Array.from({ length: count }, (_, i) => ({
      email: `${tag}-${i}@example.com`,
      displayName: `P${i}`,
      passwordHash: 'x',
    })),
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** An ACTIVE campaign past its submission deadline with `count` ACTIVE members. */
async function dueCampaign(title: string, count: number) {
  const c = await campaign({
    title,
    status: 'ACTIVE',
    startsAt: ago(2 * DAY),
    submissionDeadlineAt: ago(1000),
    endsAt: ahead(DAY),
  });
  const members = await people(count);
  await db.campaignMember.createMany({
    data: members.map((creatorId) => ({
      campaignId: c.id,
      creatorId,
      joinedVia: 'OPEN_JOIN' as const,
    })),
  });
  return { c, members, key: `campaign_ending:${c.id}:v${c.version + 1}` };
}

const endingNotes = (dedupeKey: string) => db.notification.count({ where: { dedupeKey } });
const endingEmails = (dedupeKey: string) =>
  db.outboxEvent.count({
    where: { topic: 'email.notification', payload: { path: ['dedupeKey'], equals: dedupeKey } },
  });

/**
 * A real database failure for one row only: a temporary trigger that raises when a row with the
 * given value is inserted. `remove()` drops it again.
 */
async function fault(table: 'notifications' | 'outbox_events', column: string, value: string) {
  const name = `test_fault_${++bulk}`;
  await db.$executeRawUnsafe(`
    CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.${column} = '${value}' THEN
        RAISE EXCEPTION 'test fault on ${table} for %', NEW.${column};
      END IF;
      RETURN NEW;
    END $$`);
  await db.$executeRawUnsafe(
    `CREATE TRIGGER ${name} BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION ${name}()`,
  );
  return {
    async remove() {
      await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${name} ON ${table}`);
      await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${name}()`);
    },
  };
}

describe('campaign-expiration fan-out is set-based and bounded (F4)', () => {
  beforeAll(async () => {
    // Earlier tests leave due campaigns behind on purpose (rolled-back closes); settle them.
    await campaignExpirationJob().runOnce(db, new Date());
  });

  /** The pre-fix fan-out, measured here: one notify() call (three round trips) per member. */
  async function perMemberCostMs(sample: number): Promise<number> {
    const { c, members } = await dueCampaign('Baseline Campaign', sample);
    // Not due for the job: this campaign only provides members to notify one by one.
    await db.campaign.update({
      where: { id: c.id },
      data: { submissionDeadlineAt: ahead(DAY) },
    });
    const notice = submissionsClosedNotice(c, 99);
    const t0 = performance.now();
    await db.$transaction(
      async (tx) => {
        for (const userId of members) {
          await notify(tx, { userId, ...notice, data: { campaignId: c.id, slug: c.slug } });
        }
      },
      { timeout: 120_000 },
    );
    return (performance.now() - t0) / sample;
  }

  it('closes a campaign with 5,001 ACTIVE members inside the transaction timeout, far below the per-member cost', async () => {
    // Before the fix this size could not close at all on the test database: about 1.3 ms per
    // member, so the 5 s default transaction timeout was hit and the close rolled back.
    const count = 10 * NOTIFY_BATCH_SIZE + 1;
    expect(count).toBeGreaterThanOrEqual(2500);
    const { c, key } = await dueCampaign('Large Campaign', count);
    const perMember = await perMemberCostMs(200);
    const { log, errors } = captureLog();
    const job = campaignExpirationJob({ log });

    const t0 = performance.now();
    const result = await job.runOnce(db, new Date());
    const elapsed = performance.now() - t0;
    process.stdout.write(
      `[F4] ${count} ACTIVE members closed and notified in ${elapsed.toFixed(0)} ms ` +
        `(per-member loop measured at ${perMember.toFixed(2)} ms/member, ` +
        `about ${(perMember * count).toFixed(0)} ms for this campaign)\n`,
    );

    expect(errors).toEqual([]);
    expect(result).toEqual({ processed: 1, failed: 0 });
    expect(await status(c.id)).toBe('SUBMISSIONS_CLOSED');
    expect(await endingNotes(key)).toBe(count);
    expect(await endingEmails(key)).toBe(count);
    // Inside the job's explicit budget, inside the 5 s default the per-member loop ran under,
    // and well under what one notify() per member costs on this machine.
    expect(elapsed).toBeLessThan(FAN_OUT_TX.timeout);
    expect(elapsed).toBeLessThan(5_000);
    expect(elapsed).toBeLessThan((perMember * count) / 5);

    // A re-run and two concurrent runs add nothing.
    const again = await job.runOnce(db, new Date());
    const both = await Promise.all([job.runOnce(db, new Date()), job.runOnce(db, new Date())]);
    expect([again, ...both]).toEqual(Array(3).fill({ processed: 0, failed: 0 }));
    expect(await endingNotes(key)).toBe(count);
    expect(await endingEmails(key)).toBe(count);
    expect(await db.auditLog.count({ where: { entityId: c.id } })).toBe(1);
  }, 180_000);

  it('two concurrent runs close and notify a multi-batch campaign exactly once', async () => {
    const count = NOTIFY_BATCH_SIZE + 1;
    const { c, members, key } = await dueCampaign('Raced Campaign', count);
    const job = campaignExpirationJob(captureLog());
    const now = new Date();
    const results = await Promise.all([job.runOnce(db, now), job.runOnce(db, now)]);
    expect(results.map((r) => r.processed).sort()).toEqual([0, 1]);
    expect(results.map((r) => r.failed)).toEqual([0, 0]);
    expect(await db.campaign.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({
      status: 'SUBMISSIONS_CLOSED',
      version: c.version + 1,
    });
    expect(await endingNotes(key)).toBe(count);
    expect(await endingEmails(key)).toBe(count);
    const perUser = await db.notification.groupBy({
      by: ['userId'],
      where: { userId: { in: members }, type: 'campaign_ending' },
      _count: true,
    });
    expect(perUser).toHaveLength(count);
    expect(perUser.every((g) => g._count === 1)).toBe(true);
    expect(await db.auditLog.count({ where: { entityId: c.id } })).toBe(1);
    expect(
      await db.outboxEvent.count({
        where: { aggregateId: c.id, topic: 'campaign.submissions_closed' },
      }),
    ).toBe(1);
  }, 120_000);
});

describe('campaign-expiration isolates failures (F4)', () => {
  beforeAll(async () => {
    await campaignExpirationJob().runOnce(db, new Date());
  });

  const application = async (campaignId: string) => {
    const [creatorId] = await people(1);
    return db.campaignApplication.create({
      data: {
        campaignId,
        creatorId: creatorId!,
        message: 'Please consider me',
        expiresAt: ago(1000),
      },
    });
  };

  it('a campaign that fails does not stop later campaigns or application expiry, and closes on the next run once the fault is gone', async () => {
    // Three due campaigns; the job takes them in id order, so the first one is the one that fails.
    const made = [
      await dueCampaign('Due One', 3),
      await dueCampaign('Due Two', 3),
      await dueCampaign('Due Three', 3),
    ].sort((a, b) => (a.c.id < b.c.id ? -1 : 1));
    const [bad, ...good] = made as [(typeof made)[number], ...typeof made];
    const open = await campaign({ status: 'ACTIVE', startsAt: ago(DAY), endsAt: ahead(DAY) });
    const stale = await application(open.id);

    const f = await fault('notifications', 'dedupe_key', bad.key);
    const { log, errors } = captureLog();
    const job = campaignExpirationJob({ log });
    try {
      // The fault is real: this campaign's own transaction fails and rolls back.
      await expect(
        db.$transaction((tx) => closeSubmissionsBySystem(tx, bad.c, 'ACTIVE', 'test')),
      ).rejects.toThrow(/test fault/);

      const first = await job.runOnce(db, new Date());
      expect(first).toEqual({ processed: good.length + 1, failed: 1 });
      // The failed campaign: not transitioned, not recorded, nobody notified.
      expect(await db.campaign.findUniqueOrThrow({ where: { id: bad.c.id } })).toMatchObject({
        status: 'ACTIVE',
        version: bad.c.version,
      });
      expect(await db.auditLog.count({ where: { entityId: bad.c.id } })).toBe(0);
      expect(await db.outboxEvent.count({ where: { aggregateId: bad.c.id } })).toBe(0);
      expect(await endingNotes(bad.key)).toBe(0);
      expect(await endingEmails(bad.key)).toBe(0);
      // Everything after it still ran: the other campaigns and the application expiry.
      for (const g of good) {
        expect(await status(g.c.id)).toBe('SUBMISSIONS_CLOSED');
        expect(await endingNotes(g.key)).toBe(3);
        expect(await endingEmails(g.key)).toBe(3);
      }
      expect(
        (await db.campaignApplication.findUniqueOrThrow({ where: { id: stale.id } })).status,
      ).toBe('EXPIRED');
      // The failure was logged with the campaign it belongs to.
      expect(errors).toHaveLength(1);
      expect(errors[0]!.obj).toMatchObject({ job: 'campaign-expiration', campaignId: bad.c.id });
      expect(String((errors[0]!.obj.err as Error).message)).toMatch(/test fault/);

      // Still failing on the next run: retried, and again it blocks nothing.
      const late = await dueCampaign('Due Later', 2);
      expect(await job.runOnce(db, new Date())).toEqual({ processed: 1, failed: 1 });
      expect(await status(late.c.id)).toBe('SUBMISSIONS_CLOSED');
      expect(await status(bad.c.id)).toBe('ACTIVE');
      for (const g of good) expect(await endingNotes(g.key)).toBe(3);
    } finally {
      await f.remove();
    }

    // Fault removed: the same campaign closes and notifies each member exactly once.
    expect(await job.runOnce(db, new Date())).toEqual({ processed: 1, failed: 0 });
    expect(await db.campaign.findUniqueOrThrow({ where: { id: bad.c.id } })).toMatchObject({
      status: 'SUBMISSIONS_CLOSED',
      version: bad.c.version + 1,
    });
    expect(await endingNotes(bad.key)).toBe(3);
    expect(await endingEmails(bad.key)).toBe(3);
    expect(await db.auditLog.count({ where: { entityId: bad.c.id } })).toBe(1);
    expect(await job.runOnce(db, new Date())).toEqual({ processed: 0, failed: 0 });
    expect(await endingNotes(bad.key)).toBe(3);
  }, 120_000);

  it('an application expiry that fails does not stop the others and is retried', async () => {
    const open = await campaign({ status: 'ACTIVE', startsAt: ago(DAY), endsAt: ahead(DAY) });
    const apps = [
      await application(open.id),
      await application(open.id),
      await application(open.id),
    ].sort((a, b) => (a.id < b.id ? -1 : 1));
    const [bad, ...good] = apps as [(typeof apps)[number], ...typeof apps];
    const f = await fault('outbox_events', 'aggregate_id', bad.id);
    const { log, errors } = captureLog();
    const job = campaignExpirationJob({ log });
    const appRow = (id: string) => db.campaignApplication.findUniqueOrThrow({ where: { id } });
    try {
      expect(await job.runOnce(db, new Date())).toEqual({ processed: good.length, failed: 1 });
      expect(await appRow(bad.id)).toMatchObject({ status: 'PENDING', version: bad.version });
      expect(await db.auditLog.count({ where: { entityId: bad.id } })).toBe(0);
      for (const g of good) expect((await appRow(g.id)).status).toBe('EXPIRED');
      expect(errors).toHaveLength(1);
      expect(errors[0]!.obj).toMatchObject({ job: 'campaign-expiration', applicationId: bad.id });
    } finally {
      await f.remove();
    }
    expect(await job.runOnce(db, new Date())).toEqual({ processed: 1, failed: 0 });
    expect(await appRow(bad.id)).toMatchObject({ status: 'EXPIRED', version: bad.version + 1 });
    expect(await db.auditLog.count({ where: { entityId: bad.id } })).toBe(1);
  });
});

describe('campaign-scheduling notifies pending assigned invitations (F2, C7)', () => {
  let tok = 0;
  type InvStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'REVOKED' | 'EXPIRED';
  const invite = async (
    campaignId: string,
    o: { status?: InvStatus; expiresAt?: Date; type?: 'ASSIGNED' | 'LINK' } = {},
  ) => {
    const type = o.type ?? 'ASSIGNED';
    const [creatorId] = await people(1);
    const inv = await db.campaignInvitation.create({
      data: {
        campaignId,
        type,
        creatorId: type === 'ASSIGNED' ? creatorId! : null,
        tokenHash: `f2-${++tok}`.padEnd(64, 'a'),
        maxUses: type === 'ASSIGNED' ? 1 : null,
        expiresAt: o.expiresAt ?? ahead(7 * DAY),
        status: o.status ?? 'PENDING',
        createdById: userId,
      },
    });
    return { id: inv.id, creatorId: creatorId! };
  };
  const scheduledPrivate = async (title: string, startsAt = ago(60_000)) => {
    const c = await campaign({
      title,
      status: 'SCHEDULED',
      visibility: 'PRIVATE',
      startsAt,
      endsAt: ahead(30 * DAY),
    });
    await fund(c.id);
    return c;
  };
  const invitationNotes = (creatorId: string) =>
    db.notification.findMany({ where: { userId: creatorId, type: 'campaign_invitation' } });
  const invitationEmails = (creatorId: string) =>
    db.outboxEvent.count({ where: { topic: 'email.notification', aggregateId: creatorId } });

  it('notifies each PENDING, unexpired ASSIGNED invitation exactly once when the campaign goes live', async () => {
    const c = await scheduledPrivate('Invite Only Launch');
    const a = await invite(c.id);
    const b = await invite(c.id);
    const never = [
      await invite(c.id, { status: 'REVOKED' }),
      await invite(c.id, { status: 'EXPIRED' }),
      await invite(c.id, { status: 'DECLINED' }),
      await invite(c.id, { status: 'ACCEPTED' }),
      // Still PENDING in the table, but past expires_at (the expiry job has not run yet).
      await invite(c.id, { expiresAt: ago(1000) }),
      await invite(c.id, { type: 'LINK' }),
    ];
    // Not live yet: nobody has been told.
    for (const x of [a, b, ...never]) expect(await invitationNotes(x.creatorId)).toHaveLength(0);

    const job = campaignSchedulingJob(sandboxEnv(), captureLog());
    const now = new Date();
    const results = await Promise.all([job.runOnce(db, now), job.runOnce(db, now)]);
    expect(results.map((r) => r.processed).sort()).toEqual([0, 1]);
    expect((await job.runOnce(db, new Date())).processed).toBe(0);
    expect(await status(c.id)).toBe('ACTIVE');

    for (const x of [a, b]) {
      const rows = await invitationNotes(x.creatorId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        title: 'You are invited to a private campaign',
        body: 'You were invited to join "Invite Only Launch".',
        dedupeKey: `campaign_invitation:${x.id}`,
        deletedAt: null,
      });
      expect(rows[0]!.data).toEqual({
        campaignId: c.id,
        campaignSlug: c.slug,
        invitationId: x.id,
      });
      expect(await invitationEmails(x.creatorId)).toBe(1);
    }
    for (const x of never) {
      expect(await invitationNotes(x.creatorId)).toHaveLength(0);
      expect(await invitationEmails(x.creatorId)).toBe(0);
    }
    // The activation itself is recorded once, as before.
    expect(await db.auditLog.count({ where: { entityId: c.id } })).toBe(1);
    expect(
      await db.outboxEvent.count({ where: { aggregateId: c.id, topic: 'campaign.active' } }),
    ).toBe(1);
  });

  it('notifies nobody while the campaign stays SCHEDULED (future start or no funding)', async () => {
    const future = await scheduledPrivate('Future Launch', ahead(DAY));
    const unfunded = await campaign({
      status: 'SCHEDULED',
      visibility: 'PRIVATE',
      startsAt: ago(1000),
      endsAt: ahead(DAY),
    });
    const x = await invite(future.id);
    const y = await invite(unfunded.id);
    await campaignSchedulingJob(sandboxEnv(), captureLog()).runOnce(db, new Date());
    expect(await status(future.id)).toBe('SCHEDULED');
    expect(await status(unfunded.id)).toBe('SCHEDULED');
    expect(await invitationNotes(x.creatorId)).toHaveLength(0);
    expect(await invitationNotes(y.creatorId)).toHaveLength(0);
  });

  it('an activation that fails leaves that campaign SCHEDULED and un-notified, and does not stop the others', async () => {
    const made = [await scheduledPrivate('Launch One'), await scheduledPrivate('Launch Two')].sort(
      (p, q) => (p.id < q.id ? -1 : 1),
    );
    const [bad, good] = made as [(typeof made)[number], (typeof made)[number]];
    const badInvite = await invite(bad.id);
    const goodInvite = await invite(good.id);
    const f = await fault('notifications', 'dedupe_key', `campaign_invitation:${badInvite.id}`);
    const { log, errors } = captureLog();
    const job = campaignSchedulingJob(sandboxEnv(), { log });
    try {
      expect(await job.runOnce(db, new Date())).toEqual({ processed: 1, failed: 1 });
      expect(await db.campaign.findUniqueOrThrow({ where: { id: bad.id } })).toMatchObject({
        status: 'SCHEDULED',
        version: bad.version,
      });
      expect(await db.auditLog.count({ where: { entityId: bad.id } })).toBe(0);
      expect(await invitationNotes(badInvite.creatorId)).toHaveLength(0);
      expect(await status(good.id)).toBe('ACTIVE');
      expect(await invitationNotes(goodInvite.creatorId)).toHaveLength(1);
      expect(errors).toHaveLength(1);
      expect(errors[0]!.obj).toMatchObject({ job: 'campaign-scheduling', campaignId: bad.id });
    } finally {
      await f.remove();
    }
    expect(await job.runOnce(db, new Date())).toEqual({ processed: 1, failed: 0 });
    expect(await status(bad.id)).toBe('ACTIVE');
    expect(await invitationNotes(badInvite.creatorId)).toHaveLength(1);
    expect(await invitationNotes(goodInvite.creatorId)).toHaveLength(1);
  });
});
