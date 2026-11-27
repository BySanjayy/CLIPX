import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from './client';
import { syncRbacCatalog } from './rbac-seed';
import { startTestDatabase, type TestDatabase } from './testing';

let tdb: TestDatabase;
let db: PrismaClient;
let userId: string;
let orgId: string;

beforeAll(async () => {
  tdb = await startTestDatabase();
  db = createPrismaClient(tdb.url);
  await syncRbacCatalog(db);
  const u = await db.user.create({
    data: { email: 'p2@example.com', displayName: 'P2', passwordHash: 'x' },
  });
  userId = u.id;
  orgId = (
    await db.organization.create({
      data: { type: 'brand', name: 'P2 Org', slug: 'p2-org', createdById: userId },
    })
  ).id;
}, 120_000);

afterAll(async () => {
  await db?.$disconnect();
  await tdb?.stop();
});

let n = 0;
const campaign = (data: Record<string, unknown> = {}) =>
  db.campaign.create({
    data: {
      organizationId: orgId,
      createdById: userId,
      title: 'Test campaign',
      slug: `test-campaign-${++n}`,
      ...data,
    },
  });

describe('Phase 2 schema guards (real PostgreSQL)', () => {
  it('rule versions are immutable (acceptance criterion 14)', async () => {
    const c = await campaign();
    const v = await db.campaignRuleVersion.create({
      data: {
        campaignId: c.id,
        versionNumber: 1,
        rewardModel: 'CPM',
        contentType: 'CLIPPING',
        visibility: 'PUBLIC',
        snapshot: { rewardRules: {} },
        createdById: userId,
      },
    });
    await expect(
      db.campaignRuleVersion.update({ where: { id: v.id }, data: { snapshot: {} } }),
    ).rejects.toThrow(/append-only/);
    await expect(db.campaignRuleVersion.delete({ where: { id: v.id } })).rejects.toThrow(
      /append-only/,
    );
  });

  it('only drafts can be soft-deleted (MS §35)', async () => {
    const c = await campaign({ status: 'ACTIVE' });
    await expect(
      db.campaign.update({ where: { id: c.id }, data: { deletedAt: new Date() } }),
    ).rejects.toThrow();
    const d = await campaign();
    await expect(
      db.campaign.update({ where: { id: d.id }, data: { deletedAt: new Date() } }),
    ).resolves.toBeTruthy();
  });

  it('sandbox funding is always simulated, never production, never edited (D-022)', async () => {
    const c = await campaign();
    const base = {
      campaignId: c.id,
      simulatedRewardBudgetMinor: 500000n,
      createdById: userId,
      appEnv: 'test',
    };
    const r = await db.sandboxFundingRecord.create({ data: base });
    expect(r.isSimulated).toBe(true);
    await expect(
      db.sandboxFundingRecord.create({ data: { ...base, isSimulated: false } }),
    ).rejects.toThrow();
    await expect(
      db.sandboxFundingRecord.create({ data: { ...base, appEnv: 'production' } }),
    ).rejects.toThrow();
    await expect(
      db.sandboxFundingRecord.update({ where: { id: r.id }, data: { appEnv: 'dev' } }),
    ).rejects.toThrow(/append-only/);
  });

  it('simulated platform connections cannot exist in production (D-023)', async () => {
    await expect(
      db.sandboxPlatformConnection.create({
        data: { creatorId: userId, platform: 'YOUTUBE', appEnv: 'production' },
      }),
    ).rejects.toThrow();
    await expect(
      db.sandboxPlatformConnection.create({
        data: { creatorId: userId, platform: 'YOUTUBE', appEnv: 'test', status: 'connected' },
      }),
    ).rejects.toThrow();
  });

  it('one pending application per creator per campaign (BR-304); one membership (BR-302)', async () => {
    const c = await campaign({ visibility: 'APPLICATION_ONLY' });
    const app = { campaignId: c.id, creatorId: userId, message: 'Hi' };
    const first = await db.campaignApplication.create({ data: app });
    await expect(db.campaignApplication.create({ data: app })).rejects.toThrow();
    await db.campaignApplication.update({ where: { id: first.id }, data: { status: 'WITHDRAWN' } });
    await expect(db.campaignApplication.create({ data: app })).resolves.toBeTruthy();
    const m = { campaignId: c.id, creatorId: userId, joinedVia: 'OPEN_JOIN' as const };
    await db.campaignMember.create({ data: m });
    await expect(db.campaignMember.create({ data: m })).rejects.toThrow();
  });

  it('featured placements are unpaid in Phase 2 (placements.paid gated)', async () => {
    const c = await campaign();
    await expect(
      db.featuredPlacement.create({
        data: { campaignId: c.id, createdById: userId, isPaid: true },
      }),
    ).rejects.toThrow();
  });

  it('has no ledger, payment, quote or order tables in Phase 2 (acceptance criterion 24)', async () => {
    const rows = await db.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`;
    const names = rows.map((r) => r.table_name);
    for (const banned of [
      'ledger_accounts',
      'ledger_transactions',
      'ledger_entries',
      'payment_orders',
      'payment_quotes',
      'payment_transactions',
      'campaign_budget_events',
    ])
      expect(names).not.toContain(banned);
    const cols = await db.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns WHERE table_name = 'campaigns'`;
    expect(cols.map((c) => c.column_name)).not.toContain('confirmed_funding_minor');
  });
});
