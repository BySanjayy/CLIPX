/**
 * notify() core (shared by the API and the worker, R-8): preferences, gated types and
 * replay-safe dedupe across both channels, all inside the caller's transaction.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient, type Tx } from './client';
import {
  NOTIFY_BATCH_SIZE,
  campaignInvitationNotice,
  notify,
  notifyCampaignMembers,
  notifyPendingCampaignInvitations,
  submissionsClosedNotice,
} from './notify';
import { startTestDatabase, type TestDatabase } from './testing';

let tdb: TestDatabase;
let db: PrismaClient;
let n = 0;

beforeAll(async () => {
  tdb = await startTestDatabase();
  db = createPrismaClient(tdb.url);
}, 120_000);

afterAll(async () => {
  await db?.$disconnect();
  await tdb?.stop();
});

const user = () =>
  db.user.create({
    data: { email: `notify-${++n}@example.com`, displayName: `N${n}`, passwordHash: 'x' },
  });
const rows = (userId: string) => db.notification.findMany({ where: { userId } });
const emails = (userId: string) =>
  db.outboxEvent.findMany({ where: { topic: 'email.notification', aggregateId: userId } });

describe('notify (MS §41)', () => {
  it('writes the in-app row and queues one email; a replay writes nothing more', async () => {
    const u = await user();
    const input = {
      userId: u.id,
      type: 'campaign_paused' as const,
      title: 'Campaign paused',
      body: 'Paused for now.',
      data: { campaignId: 'c1' },
      dedupeKey: 'campaign_paused:c1:v2',
    };
    await db.$transaction((tx) => notify(tx, input));
    await db.$transaction((tx) => notify(tx, input));
    const r = await rows(u.id);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({
      type: 'campaign_paused',
      data: { campaignId: 'c1' },
      deletedAt: null,
    });
    const e = await emails(u.id);
    expect(e).toHaveLength(1);
    expect(e[0]!.payload).toEqual({
      type: 'campaign_paused',
      title: 'Campaign paused',
      body: 'Paused for now.',
      dedupeKey: 'campaign_paused:c1:v2',
    });
  });

  it('honours preferences per channel and keeps the dedupe row when in-app is off', async () => {
    const off = await user();
    const noMail = await user();
    await db.notificationPreference.createMany({
      data: [
        { userId: off.id, type: 'campaign_ending', inApp: false, email: false },
        { userId: noMail.id, type: 'campaign_ending', inApp: true, email: false },
      ],
    });
    for (const u of [off, noMail]) {
      for (let i = 0; i < 2; i++) {
        await db.$transaction((tx) =>
          notify(tx, {
            userId: u.id,
            type: 'campaign_ending',
            title: 'Ending',
            body: 'Soon',
            dedupeKey: 'campaign_ending:x:v3',
          }),
        );
      }
      expect(await emails(u.id)).toHaveLength(0);
    }
    const hidden = await rows(off.id);
    expect(hidden).toHaveLength(1);
    expect(hidden[0]!.deletedAt).not.toBeNull();
    expect((await rows(noMail.id))[0]!.deletedAt).toBeNull();
  });

  it('never delivers gated types (no row, no email)', async () => {
    const u = await user();
    await db.$transaction((tx) =>
      notify(tx, {
        userId: u.id,
        type: 'campaign_recommendation',
        title: 'Try this',
        body: 'Recommended',
        dedupeKey: 'rec:1',
      }),
    );
    expect(await rows(u.id)).toHaveLength(0);
    expect(await emails(u.id)).toHaveLength(0);
  });

  it('rolls back with the caller transaction', async () => {
    const u = await user();
    await expect(
      db.$transaction(async (tx) => {
        await notify(tx, {
          userId: u.id,
          type: 'welcome',
          title: 'Welcome',
          body: 'Hi',
          dedupeKey: 'welcome',
        });
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await rows(u.id)).toHaveLength(0);
    expect(await emails(u.id)).toHaveLength(0);
  });

  it('notifyCampaignMembers reaches ACTIVE members only, with the campaign routing data', async () => {
    const owner = await user();
    const org = await db.organization.create({
      data: { type: 'brand', name: 'Notify Org', slug: `notify-org-${n}`, createdById: owner.id },
    });
    const c = await db.campaign.create({
      data: {
        organizationId: org.id,
        createdById: owner.id,
        title: 'Notify campaign',
        slug: `notify-campaign-${n}`,
      },
    });
    const active = await user();
    const left = await user();
    await db.campaignMember.createMany({
      data: [
        { campaignId: c.id, creatorId: active.id, joinedVia: 'OPEN_JOIN' },
        { campaignId: c.id, creatorId: left.id, joinedVia: 'OPEN_JOIN', status: 'LEFT' },
      ],
    });
    const notice = submissionsClosedNotice(c, 7);
    expect(notice).toEqual({
      type: 'campaign_ending',
      title: 'Campaign submissions closed',
      body: '"Notify campaign" is no longer accepting new submissions.',
      dedupeKey: `campaign_ending:${c.id}:v7`,
    });
    await db.$transaction((tx) => notifyCampaignMembers(tx, c, notice));
    await db.$transaction((tx) => notifyCampaignMembers(tx, c, notice));
    const got = await rows(active.id);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({
      type: 'campaign_ending',
      dedupeKey: notice.dedupeKey,
      data: { campaignId: c.id, slug: c.slug },
    });
    expect(await rows(left.id)).toHaveLength(0);
  });
});

// ───────────── F4: set-based, bounded fan-out ─────────────

/**
 * Runs `work` in a transaction of the shared client and returns every Prisma operation it made
 * (model calls and raw statements, one round trip each), to count round trips.
 */
async function operationsOf<T>(work: (tx: Tx) => Promise<T>) {
  const operations: string[] = [];
  const counting = db.$extends({
    query: {
      $allOperations({ model, operation, args, query }) {
        operations.push(model ? `${model}.${operation}` : operation);
        return query(args);
      },
    },
  });
  const result = await counting.$transaction((tx) => work(tx as unknown as Tx));
  return { result, operations };
}

describe('set-based fan-out (F4)', () => {
  let s = 0;
  const B = NOTIFY_BATCH_SIZE;

  /** A campaign with `count` ACTIVE members (plus one LEFT and one REMOVED), made in bulk. */
  async function campaignWithMembers(count: number) {
    const tag = `f4-${++s}-${Date.now().toString(36)}`;
    const owner = await db.user.create({
      data: { email: `${tag}-owner@example.com`, displayName: 'Owner', passwordHash: 'x' },
    });
    const org = await db.organization.create({
      data: { type: 'brand', name: `Org ${tag}`, slug: `org-${tag}`, createdById: owner.id },
    });
    const c = await db.campaign.create({
      data: {
        organizationId: org.id,
        createdById: owner.id,
        title: `Fan-out ${tag}`,
        slug: `fan-out-${tag}`,
      },
    });
    const users = await db.user.createManyAndReturn({
      data: Array.from({ length: count + 2 }, (_, i) => ({
        email: `${tag}-m${i}@example.com`,
        displayName: `M${i}`,
        passwordHash: 'x',
      })),
      select: { id: true },
    });
    const active = users.slice(0, count).map((u) => u.id);
    const [left, removed] = users.slice(count).map((u) => u.id) as [string, string];
    await db.campaignMember.createMany({
      data: [
        ...active.map((creatorId) => ({
          campaignId: c.id,
          creatorId,
          joinedVia: 'OPEN_JOIN' as const,
        })),
        { campaignId: c.id, creatorId: left, joinedVia: 'OPEN_JOIN', status: 'LEFT' },
        { campaignId: c.id, creatorId: removed, joinedVia: 'OPEN_JOIN', status: 'REMOVED' },
      ],
    });
    return { c, active, inactive: [left, removed] };
  }

  const notified = (dedupeKey: string) =>
    db.notification.findMany({
      where: { dedupeKey },
      select: { userId: true, deletedAt: true },
    });
  const emailed = async (dedupeKey: string) =>
    (
      await db.outboxEvent.findMany({
        where: { topic: 'email.notification', payload: { path: ['dedupeKey'], equals: dedupeKey } },
        select: { aggregateId: true },
      })
    ).map((e) => e.aggregateId);

  it.each([B - 1, B, B + 1, 2 * B + 1])(
    'batch boundary: %i ACTIVE members are each notified exactly once, in bounded statements',
    async (count) => {
      const { c, active, inactive } = await campaignWithMembers(count);
      const notice = submissionsClosedNotice(c, 2);
      const first = await operationsOf((tx) => notifyCampaignMembers(tx, c, notice));
      // One statement per batch of NOTIFY_BATCH_SIZE members (the last one short or empty),
      // never a few per member; the email rows are queued by the same statements.
      expect(first.operations).toEqual(Array(Math.floor(count / B) + 1).fill('$queryRaw'));
      expect(first.result).toEqual({ recipients: count, notified: count, emailed: count });

      const rows = await notified(notice.dedupeKey);
      expect(rows).toHaveLength(count);
      expect(new Set(rows.map((r) => r.userId))).toEqual(new Set(active));
      expect(rows.every((r) => r.deletedAt === null)).toBe(true);
      const mails = await emailed(notice.dedupeKey);
      expect(mails).toHaveLength(count);
      expect(new Set(mails)).toEqual(new Set(active));
      for (const id of inactive) expect(rows.filter((r) => r.userId === id)).toEqual([]);

      // A replay of the same event adds nothing on either channel.
      const again = await operationsOf((tx) => notifyCampaignMembers(tx, c, notice));
      expect(again.result).toEqual({ recipients: count, notified: 0, emailed: 0 });
      expect(again.operations).toHaveLength(first.operations.length);
      expect(await notified(notice.dedupeKey)).toHaveLength(count);
      expect(await emailed(notice.dedupeKey)).toHaveLength(count);
    },
    120_000,
  );

  it('the counter sees every round trip: notify() for one user makes three', async () => {
    const u = await user();
    const { operations } = await operationsOf((tx) =>
      notify(tx, {
        userId: u.id,
        type: 'campaign_ending',
        title: 'Ending',
        body: 'Soon',
        dedupeKey: 'campaign_ending:counter:v1',
      }),
    );
    expect(operations).toEqual([
      'NotificationPreference.findUnique',
      'Notification.createMany',
      'OutboxEvent.create',
    ]);
  });

  it('honours preferences inside a batch: in-app off hides the row, email only when on', async () => {
    const { c, active } = await campaignWithMembers(B + 1);
    const quiet = [active[0]!, active[B - 1]!]; // in-app off, email on
    const noEmail = [active[1]!, active[B]!]; // in-app on, email off
    const silent = [active[2]!]; // both off: the hidden row is still the dedupe record
    const otherType = [active[3]!]; // a preference for another type changes nothing here
    await db.notificationPreference.createMany({
      data: [
        ...quiet.map((userId) => ({ userId, type: 'campaign_ending', inApp: false, email: true })),
        ...noEmail.map((userId) => ({
          userId,
          type: 'campaign_ending',
          inApp: true,
          email: false,
        })),
        ...silent.map((userId) => ({
          userId,
          type: 'campaign_ending',
          inApp: false,
          email: false,
        })),
        ...otherType.map((userId) => ({
          userId,
          type: 'campaign_paused',
          inApp: false,
          email: false,
        })),
      ],
    });
    const notice = submissionsClosedNotice(c, 2);
    for (let i = 0; i < 2; i++) {
      await db.$transaction((tx) => notifyCampaignMembers(tx, c, notice));
    }
    const rows = await notified(notice.dedupeKey);
    expect(rows).toHaveLength(B + 1);
    const hidden = rows.filter((r) => r.deletedAt !== null).map((r) => r.userId);
    expect(new Set(hidden)).toEqual(new Set([...quiet, ...silent]));
    const mails = await emailed(notice.dedupeKey);
    expect(mails).toHaveLength(B + 1 - noEmail.length - silent.length);
    for (const id of [...noEmail, ...silent]) expect(mails).not.toContain(id);
    for (const id of [...quiet, ...otherType]) expect(mails).toContain(id);
    // The same row and email payload notify() writes for one user.
    const one = await db.notification.findFirstOrThrow({
      where: { userId: active[4]!, dedupeKey: notice.dedupeKey },
    });
    expect(one).toMatchObject({
      type: 'campaign_ending',
      title: notice.title,
      body: notice.body,
      data: { campaignId: c.id, slug: c.slug },
      readAt: null,
      deletedAt: null,
    });
    const mail = await db.outboxEvent.findFirstOrThrow({
      where: { topic: 'email.notification', aggregateId: active[4]! },
    });
    expect(mail).toMatchObject({ aggregateType: 'user', status: 'pending', attempts: 0 });
    expect(mail.payload).toEqual({
      type: 'campaign_ending',
      title: notice.title,
      body: notice.body,
      dedupeKey: notice.dedupeKey,
    });
  }, 120_000);

  it('never delivers a gated type, and rolls back with the caller transaction', async () => {
    const { c } = await campaignWithMembers(3);
    const gated = {
      type: 'campaign_recommendation' as const,
      title: 'Try this',
      body: 'Recommended',
      dedupeKey: `rec:${c.id}`,
    };
    expect(await db.$transaction((tx) => notifyCampaignMembers(tx, c, gated))).toEqual({
      recipients: 0,
      notified: 0,
      emailed: 0,
    });
    expect(await notified(gated.dedupeKey)).toHaveLength(0);
    const notice = submissionsClosedNotice(c, 9);
    await expect(
      db.$transaction(async (tx) => {
        await notifyCampaignMembers(tx, c, notice);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await notified(notice.dedupeKey)).toHaveLength(0);
    expect(await emailed(notice.dedupeKey)).toHaveLength(0);
  });
});

// ───────────── F2: assigned invitations are notified when the campaign is joinable ─────────────

describe('notifyPendingCampaignInvitations (F2)', () => {
  let s = 0;
  let tok = 0;
  const DAY = 86_400_000;
  type Status = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'REVOKED' | 'EXPIRED';

  async function privateCampaign(status: 'ACTIVE' | 'SCHEDULED' | 'PAUSED' | 'DRAFT' = 'ACTIVE') {
    const tag = `f2-${++s}-${Date.now().toString(36)}`;
    const owner = await db.user.create({
      data: { email: `${tag}-owner@example.com`, displayName: 'Owner', passwordHash: 'x' },
    });
    const org = await db.organization.create({
      data: { type: 'brand', name: `Org ${tag}`, slug: `org-${tag}`, createdById: owner.id },
    });
    const c = await db.campaign.create({
      data: {
        organizationId: org.id,
        createdById: owner.id,
        title: `Private ${tag}`,
        slug: `private-${tag}`,
        visibility: 'PRIVATE',
        status,
      },
    });
    return { c, ownerId: owner.id };
  }

  const invite = async (
    c: { id: string },
    ownerId: string,
    o: { status?: Status; expiresAt?: Date; type?: 'ASSIGNED' | 'LINK' } = {},
  ) => {
    const type = o.type ?? 'ASSIGNED';
    const u = await user();
    const inv = await db.campaignInvitation.create({
      data: {
        campaignId: c.id,
        type,
        creatorId: type === 'ASSIGNED' ? u.id : null,
        tokenHash: `f2-${++tok}`.padEnd(64, 'e'),
        maxUses: type === 'ASSIGNED' ? 1 : null,
        expiresAt: o.expiresAt ?? new Date(Date.now() + 7 * DAY),
        status: o.status ?? 'PENDING',
        createdById: ownerId,
      },
    });
    return { inv, userId: u.id };
  };

  const invitationNotes = (userId: string) =>
    db.notification.findMany({ where: { userId, type: 'campaign_invitation' } });

  it('notifies PENDING, unexpired ASSIGNED invitations of an ACTIVE private campaign, once', async () => {
    const { c, ownerId } = await privateCampaign('ACTIVE');
    const a = await invite(c, ownerId);
    const b = await invite(c, ownerId);
    const lapsed = await invite(c, ownerId, { expiresAt: new Date(Date.now() - 1000) });
    const others = await Promise.all(
      (['ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED'] as const).map((status) =>
        invite(c, ownerId, { status }),
      ),
    );
    await invite(c, ownerId, { type: 'LINK' });
    const before = await db.notification.count();

    const first = await db.$transaction((tx) => notifyPendingCampaignInvitations(tx, c));
    expect(first).toEqual({ recipients: 2, notified: 2, emailed: 2 });
    // A pause/resume or a retried job runs the same call again: nothing more is written.
    const second = await db.$transaction((tx) => notifyPendingCampaignInvitations(tx, c));
    expect(second).toEqual({ recipients: 2, notified: 0, emailed: 0 });
    expect(await db.notification.count()).toBe(before + 2);

    const text = campaignInvitationNotice(c);
    expect(text).toEqual({
      type: 'campaign_invitation',
      title: 'You are invited to a private campaign',
      body: `You were invited to join "${c.title}".`,
    });
    for (const x of [a, b]) {
      const got = await invitationNotes(x.userId);
      expect(got).toHaveLength(1);
      expect(got[0]).toMatchObject({ ...text, deletedAt: null });
      expect(got[0]!.dedupeKey).toBe(`campaign_invitation:${x.inv.id}`);
      expect(got[0]!.data).toEqual({
        campaignId: c.id,
        campaignSlug: c.slug,
        invitationId: x.inv.id,
      });
      const mails = await emails(x.userId);
      expect(mails).toHaveLength(1);
      expect(mails[0]!.payload).toEqual({ ...text, dedupeKey: `campaign_invitation:${x.inv.id}` });
    }
    for (const x of [lapsed, ...others]) {
      expect(await invitationNotes(x.userId)).toHaveLength(0);
      expect(await emails(x.userId)).toHaveLength(0);
    }
  });

  it('notifies nobody while the campaign is not joinable, and only the named invitation when asked', async () => {
    for (const status of ['DRAFT', 'SCHEDULED', 'PAUSED'] as const) {
      const { c, ownerId } = await privateCampaign(status);
      const x = await invite(c, ownerId);
      expect(await db.$transaction((tx) => notifyPendingCampaignInvitations(tx, c))).toEqual({
        recipients: 0,
        notified: 0,
        emailed: 0,
      });
      expect(await invitationNotes(x.userId), status).toHaveLength(0);
    }
    const { c, ownerId } = await privateCampaign('ACTIVE');
    const first = await invite(c, ownerId);
    const second = await invite(c, ownerId);
    const r = await db.$transaction((tx) =>
      notifyPendingCampaignInvitations(tx, c, { invitationId: second.inv.id }),
    );
    expect(r).toEqual({ recipients: 1, notified: 1, emailed: 1 });
    expect(await invitationNotes(second.userId)).toHaveLength(1);
    expect(await invitationNotes(first.userId)).toHaveLength(0);
  });

  it('re-checks invitations under a row lock: one revoked by a concurrent transaction is not announced', async () => {
    const { c, ownerId } = await privateCampaign('ACTIVE');
    const kept = await invite(c, ownerId);
    const revoked = await invite(c, ownerId);
    let locked!: () => void;
    let release!: () => void;
    const isLocked = new Promise<void>((res) => (locked = res));
    const held = new Promise<void>((res) => (release = res));
    // A revocation that has changed the row but not committed yet.
    const revoking = db.$transaction(async (tx) => {
      await tx.campaignInvitation.update({
        where: { id: revoked.inv.id },
        data: { status: 'REVOKED' },
      });
      locked();
      await held;
    });
    await Promise.race([isLocked, revoking]);
    let finished = false;
    const announcing = db
      .$transaction((tx) => notifyPendingCampaignInvitations(tx, c))
      .finally(() => (finished = true));
    await new Promise((res) => setTimeout(res, 400));
    // It waits for the revocation instead of announcing the PENDING row it could still see.
    expect(finished).toBe(false);
    release();
    await revoking;
    expect(await announcing).toEqual({ recipients: 1, notified: 1, emailed: 1 });
    expect(await invitationNotes(kept.userId)).toHaveLength(1);
    expect(await invitationNotes(revoked.userId)).toHaveLength(0);
    expect(await emails(revoked.userId)).toHaveLength(0);
  });

  it('honours preferences and crosses the batch boundary (batch size + 1 invitations)', async () => {
    const { c, ownerId } = await privateCampaign('ACTIVE');
    const count = NOTIFY_BATCH_SIZE + 1;
    const tag = `f2-bulk-${Date.now().toString(36)}`;
    const users = await db.user.createManyAndReturn({
      data: Array.from({ length: count }, (_, i) => ({
        email: `${tag}-${i}@example.com`,
        displayName: `I${i}`,
        passwordHash: 'x',
      })),
      select: { id: true },
    });
    await db.campaignInvitation.createMany({
      data: users.map((u, i) => ({
        campaignId: c.id,
        type: 'ASSIGNED' as const,
        creatorId: u.id,
        tokenHash: `${tag}-${i}-`.padEnd(64, 'd'),
        maxUses: 1,
        expiresAt: new Date(Date.now() + DAY),
        createdById: ownerId,
      })),
    });
    const quiet = users[0]!.id;
    const noEmail = users[count - 1]!.id;
    await db.notificationPreference.createMany({
      data: [
        { userId: quiet, type: 'campaign_invitation', inApp: false, email: true },
        { userId: noEmail, type: 'campaign_invitation', inApp: true, email: false },
      ],
    });
    const r = await db.$transaction((tx) => notifyPendingCampaignInvitations(tx, c));
    expect(r).toEqual({ recipients: count, notified: count, emailed: count - 1 });
    const again = await db.$transaction((tx) => notifyPendingCampaignInvitations(tx, c));
    expect(again).toEqual({ recipients: count, notified: 0, emailed: 0 });
    const got = await db.notification.findMany({
      where: { type: 'campaign_invitation', userId: { in: users.map((u) => u.id) } },
      select: { userId: true, deletedAt: true },
    });
    expect(got).toHaveLength(count);
    expect(new Set(got.map((x) => x.userId)).size).toBe(count);
    expect(got.filter((x) => x.deletedAt !== null).map((x) => x.userId)).toEqual([quiet]);
    expect(await emails(quiet)).toHaveLength(1);
    expect(await emails(noEmail)).toHaveLength(0);
  }, 120_000);
});
