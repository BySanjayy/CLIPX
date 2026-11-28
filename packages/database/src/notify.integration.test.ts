/**
 * notify() core (shared by the API and the worker, R-8): preferences, gated types and
 * replay-safe dedupe across both channels, all inside the caller's transaction.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from './client';
import { notify, notifyCampaignMembers, submissionsClosedNotice } from './notify';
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
