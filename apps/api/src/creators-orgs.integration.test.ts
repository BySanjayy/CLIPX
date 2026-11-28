import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Prisma } from '@clipx/database';
import { setupApi, type ApiHarness, type TestClient } from './test-helpers';

/**
 * Organization extras (MS §14, §34, §44): brands, dashboard, analytics, activity feed and
 * saved creator lists. Role matrix and tenant isolation (outsiders get 404).
 */
let h: ApiHarness;
const API = '/api/v1';

let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(++seq).toString(36)}`;

interface Org {
  c: TestClient;
  userId: string;
  orgId: string;
  slug: string;
}

async function brandOrg(name: string): Promise<Org> {
  const email = `owner-${uniq()}@example.com`;
  const c = await h.registerVerifiedUser(email, { intent: 'brand', organizationName: name });
  const userId = await h.userId(email);
  const org = await h.db.organization.findFirstOrThrow({ where: { createdById: userId } });
  return { c, userId, orgId: org.id, slug: org.slug };
}

async function member(orgId: string, roleKey: string) {
  const email = `${roleKey}-${uniq()}@example.com`;
  const c = await h.registerVerifiedUser(email);
  const userId = await h.userId(email);
  const role = await h.db.role.findUniqueOrThrow({ where: { key: roleKey } });
  await h.db.organizationMember.create({
    data: { organizationId: orgId, userId, roleId: role.id },
  });
  return { c, userId };
}

async function creator() {
  const email = `cr-${uniq()}@example.com`;
  const c = await h.registerVerifiedUser(email);
  return { c, id: await h.userId(email) };
}

async function campaign(
  orgId: string,
  createdById: string,
  over: Partial<Prisma.CampaignUncheckedCreateInput> = {},
) {
  return h.db.campaign.create({
    data: {
      organizationId: orgId,
      createdById,
      title: `Campaign ${uniq()}`,
      slug: `campaign-${uniq()}`,
      status: 'ACTIVE',
      visibility: 'PUBLIC',
      ...over,
    },
  });
}

const key = () => ({ 'Idempotency-Key': `key-${uniq()}-abcdef` });
const days = (n: number) => new Date(Date.now() + n * 86_400_000);

let A: Org;
let B: Org;
let analyst: { c: TestClient; userId: string };
let plainMember: { c: TestClient; userId: string };

beforeAll(async () => {
  h = await setupApi();
  A = await brandOrg('Masala Box');
  B = await brandOrg('Other Brand');
  analyst = await member(A.orgId, 'brand_analyst');
  plainMember = await member(A.orgId, 'brand_member');
}, 180_000);
afterAll(async () => h?.close());
beforeEach(() => h.rebuild());

describe('organization brands (MS §34, REQ-34.03)', () => {
  it('creates a brand with Idempotency-Key, replays it, and enforces unique slugs', async () => {
    const body = { name: 'Masala Box Snacks', websiteUrl: 'https://masala.example' };
    expect((await A.c.post(`${API}/organizations/${A.orgId}/brands`, body)).status).toBe(400);
    const k = key();
    const res = await A.c.post(`${API}/organizations/${A.orgId}/brands`, body, k).expect(201);
    expect(res.body.data).toMatchObject({
      organizationId: A.orgId,
      name: 'Masala Box Snacks',
      slug: 'masala-box-snacks',
      websiteUrl: 'https://masala.example',
      archived: false,
      verified: false,
      version: 1,
    });
    const replay = await A.c.post(`${API}/organizations/${A.orgId}/brands`, body, k).expect(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body.data.id).toBe(res.body.data.id);
    const conflict = await A.c.post(
      `${API}/organizations/${A.orgId}/brands`,
      { ...body, name: 'Different' },
      k,
    );
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(
      await h.db.organizationBrand.count({
        where: { organizationId: A.orgId, slug: 'masala-box-snacks' },
      }),
    ).toBe(1);

    const dup = await A.c.post(`${API}/organizations/${A.orgId}/brands`, body, key());
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('CONFLICT');
    // The same slug in another organization is fine (unique within the org only).
    await B.c.post(`${API}/organizations/${B.orgId}/brands`, body, key()).expect(201);
    // Explicit slug and validation.
    await A.c
      .post(`${API}/organizations/${A.orgId}/brands`, { name: 'Chai', slug: 'chai-time' }, key())
      .expect(201);
    for (const bad of [
      { name: 'X' },
      { name: 'Evil', websiteUrl: 'javascript:alert(1)' },
      { name: 'Bad slug', slug: 'Bad Slug!' },
      { name: 'Extra', organizationId: B.orgId },
    ]) {
      expect((await A.c.post(`${API}/organizations/${A.orgId}/brands`, bad, key())).status).toBe(
        400,
      );
    }
    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'organization.brand_created', entityId: res.body.data.id },
    });
    expect(audit.organizationId).toBe(A.orgId);
  });

  it('applies the role matrix: analysts read, cannot manage; outsiders get 404', async () => {
    const brand = await h.db.organizationBrand.create({
      data: { organizationId: A.orgId, name: 'Matrix', slug: `matrix-${uniq()}` },
    });
    const list = await analyst.c.get(`${API}/organizations/${A.orgId}/brands`).expect(200);
    expect(list.body.data.map((b: { id: string }) => b.id)).toContain(brand.id);
    const create = await analyst.c.post(
      `${API}/organizations/${A.orgId}/brands`,
      { name: 'Nope' },
      key(),
    );
    expect(create.status).toBe(403);
    expect(create.body.error.code).toBe('PERMISSION_DENIED');
    expect(
      (
        await analyst.c.patch(`${API}/organizations/${A.orgId}/brands/${brand.id}`, {
          name: 'Nope',
        })
      ).status,
    ).toBe(403);
    await plainMember.c.get(`${API}/organizations/${A.orgId}/brands`).expect(200);
    expect(
      (await plainMember.c.post(`${API}/organizations/${A.orgId}/brands`, { name: 'No' }, key()))
        .status,
    ).toBe(403);
    expect((await B.c.get(`${API}/organizations/${A.orgId}/brands`)).status).toBe(404);
    expect(
      (await B.c.post(`${API}/organizations/${A.orgId}/brands`, { name: 'Nope' }, key())).status,
    ).toBe(404);
    expect(
      (await B.c.patch(`${API}/organizations/${A.orgId}/brands/${brand.id}`, { name: 'Nope' }))
        .status,
    ).toBe(404);
    // IDOR: B's owner cannot reach A's brand through B's own organization id.
    expect(
      (
        await B.c.patch(
          `${API}/organizations/${B.orgId}/brands/${brand.id}`,
          { name: 'Nope' },
          { 'If-Match': '1' },
        )
      ).status,
    ).toBe(404);
    expect((await h.db.organizationBrand.findUniqueOrThrow({ where: { id: brand.id } })).name).toBe(
      'Matrix',
    );
  });

  it('F13: refuses stale and unversioned brand edits; concurrent saves never overwrite silently', async () => {
    const brand = await h.db.organizationBrand.create({
      data: { organizationId: A.orgId, name: 'Shared', slug: `shared-${uniq()}` },
    });
    const url = `${API}/organizations/${A.orgId}/brands/${brand.id}`;
    const admin = await member(A.orgId, 'brand_admin');
    // Both editors read version 1.
    await A.c.patch(url, { name: 'Owner edit' }, { 'If-Match': '1' }).expect(200);
    const stale = await admin.c.patch(url, { name: 'Admin edit' }, { 'If-Match': '1' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    expect(stale.body.error.details).toEqual({ currentVersion: 2 });
    const missing = await admin.c.patch(url, { name: 'Admin edit' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details.fields).toEqual({ 'If-Match': 'Required' });
    let row = await h.db.organizationBrand.findUniqueOrThrow({ where: { id: brand.id } });
    expect(row).toMatchObject({ name: 'Owner edit', version: 2 });
    // Truly simultaneous saves from the same version: exactly one wins, the other gets 409.
    const results = await Promise.all([
      A.c.patch(url, { description: 'First' }, { 'If-Match': '2' }),
      admin.c.patch(url, { description: 'Second' }, { 'If-Match': '2' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    row = await h.db.organizationBrand.findUniqueOrThrow({ where: { id: brand.id } });
    expect(row.version).toBe(3);
    const winner = results.find((r) => r.status === 200)!.body.data.description;
    expect(row.description).toBe(winner);
    expect(
      await h.db.auditLog.count({
        where: { action: 'organization.brand_updated', entityId: brand.id },
      }),
    ).toBe(2);
    // Re-reading and saving with the current version succeeds.
    await admin.c.patch(url, { name: 'Admin edit' }, { 'If-Match': '3' }).expect(200);
  });

  it('updates fields, validates the logo file, archives and restores (audited)', async () => {
    const brand = await h.db.organizationBrand.create({
      data: { organizationId: A.orgId, name: 'Editable', slug: `edit-${uniq()}` },
    });
    const url = `${API}/organizations/${A.orgId}/brands/${brand.id}`;
    // F13: every edit sends the version it read.
    const v = async () => ({
      'If-Match': String(
        (await h.db.organizationBrand.findUniqueOrThrow({ where: { id: brand.id } })).version,
      ),
    });
    const res = await A.c
      .patch(
        url,
        { name: 'Edited', description: 'Tasty', websiteUrl: 'https://e.example' },
        await v(),
      )
      .expect(200);
    expect(res.body.data).toMatchObject({ name: 'Edited', description: 'Tasty', version: 2 });
    const upd = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'organization.brand_updated', entityId: brand.id },
    });
    expect(upd.before).toMatchObject({ name: 'Editable' });
    expect(upd.after).toMatchObject({ name: 'Edited' });
    expect((await A.c.patch(url, { websiteUrl: 'ftp://e.example' }, await v())).status).toBe(400);
    expect((await A.c.patch(url, { slug: 'renamed' }, await v())).status).toBe(400);

    const mkFile = (over: Partial<Prisma.FileUncheckedCreateInput>) =>
      h.db.file.create({
        data: {
          ownerUserId: A.userId,
          organizationId: A.orgId,
          purpose: 'brand_logo',
          storageKey: `k-${uniq()}`,
          originalName: 'logo.png',
          contentType: 'image/png',
          sizeBytes: 10,
          sha256: 'b'.repeat(64),
          scanStatus: 'clean',
          ...over,
        },
      });
    const otherOrgFile = await mkFile({ ownerUserId: B.userId, organizationId: B.orgId });
    expect((await A.c.patch(url, { logoFileId: otherOrgFile.id }, await v())).status).toBe(400);
    const pending = await mkFile({ scanStatus: 'pending' });
    expect((await A.c.patch(url, { logoFileId: pending.id }, await v())).status).toBe(422);
    const clean = await mkFile({});
    expect(
      (await A.c.patch(url, { logoFileId: clean.id }, await v()).expect(200)).body.data.logoFileId,
    ).toBe(clean.id);

    const archived = await A.c.patch(url, { archived: true }, await v()).expect(200);
    expect(archived.body.data).toMatchObject({ archived: true });
    expect(archived.body.data.archivedAt).toBeTruthy();
    const visible = await A.c.get(`${API}/organizations/${A.orgId}/brands`).expect(200);
    expect(visible.body.data.map((b: { id: string }) => b.id)).not.toContain(brand.id);
    const all = await A.c
      .get(`${API}/organizations/${A.orgId}/brands?includeArchived=true`)
      .expect(200);
    expect(all.body.data.map((b: { id: string }) => b.id)).toContain(brand.id);
    expect(
      await h.db.auditLog.count({
        where: { action: 'organization.brand_archived', entityId: brand.id },
      }),
    ).toBe(1);
    await A.c.patch(url, { archived: false }, await v()).expect(200);
    expect(
      (await h.db.organizationBrand.findUniqueOrThrow({ where: { id: brand.id } })).archivedAt,
    ).toBeNull();
    expect((await A.c.get(`${API}/organizations/${A.orgId}/brands?foo=1`)).status).toBe(400);
  });
});

describe('organization dashboard and analytics (MS §14, non-financial)', () => {
  let org: Org;
  let brandId: string;

  beforeAll(async () => {
    h.rebuild();
    org = await brandOrg('Counting Co');
    const brand = await h.db.organizationBrand.create({
      data: { organizationId: org.orgId, name: 'Line One', slug: 'line-one' },
    });
    brandId = brand.id;
    const by = org.userId;
    const a1 = await campaign(org.orgId, by, {
      brandId,
      submissionDeadlineAt: days(2),
      endsAt: days(10),
      contentType: 'CLIPPING',
      rewardModel: 'CPM',
    });
    const a2 = await campaign(org.orgId, by, { endsAt: days(5), contentType: 'UGC' });
    await campaign(org.orgId, by, { status: 'DRAFT', endsAt: days(1) });
    await campaign(org.orgId, by, { status: 'PAUSED', visibility: 'APPLICATION_ONLY' });
    await campaign(org.orgId, by, { status: 'COMPLETED' });
    await campaign(org.orgId, by, { status: 'DRAFT', deletedAt: new Date() });
    const other = await campaign(B.orgId, B.userId);

    const c1 = await creator();
    const c2 = await creator();
    const c3 = await creator();
    const c4 = await creator();
    await h.db.campaignMember.createMany({
      data: [
        { campaignId: a1.id, creatorId: c1.id, joinedVia: 'OPEN_JOIN' },
        { campaignId: a2.id, creatorId: c1.id, joinedVia: 'OPEN_JOIN' },
        { campaignId: a1.id, creatorId: c2.id, joinedVia: 'OPEN_JOIN' },
        { campaignId: a1.id, creatorId: c3.id, joinedVia: 'OPEN_JOIN', status: 'LEFT' },
        { campaignId: other.id, creatorId: c4.id, joinedVia: 'OPEN_JOIN' },
      ],
    });
    await h.db.campaignApplication.createMany({
      data: [
        { campaignId: a1.id, creatorId: c3.id, message: 'm' },
        { campaignId: a2.id, creatorId: c4.id, message: 'm' },
        { campaignId: a2.id, creatorId: c2.id, message: 'm', status: 'DECLINED' },
        { campaignId: other.id, creatorId: c1.id, message: 'm' },
      ],
    });
    await h.db.campaignBookmark.create({ data: { creatorId: c4.id, campaignId: a1.id } });
  });

  it('returns real counts, upcoming deadlines and null financial widgets', async () => {
    const res = await org.c.get(`${API}/organizations/${org.orgId}/dashboard`).expect(200);
    const d = res.body.data;
    expect(d.metrics).toMatchObject({
      totalCampaigns: 5,
      activeCampaigns: 2,
      completedCampaigns: 1,
      pendingApplications: 2,
      activeCreators: 2,
    });
    expect(d.campaignsByStatus).toMatchObject({ ACTIVE: 2, DRAFT: 1, PAUSED: 1, COMPLETED: 1 });
    expect(d.upcomingDeadlines.map((e: { kind: string }) => e.kind)).toEqual([
      'submission_deadline',
      'ends',
      'ends',
    ]);
    for (const k of [
      'totalFundedRewardBudget',
      'committedRewards',
      'settledRewards',
      'platformFees',
      'totalTrackedViews',
      'eligibleVerifiedViews',
      'effectiveCpm',
      'fraudAlerts',
      'pendingSubmissions',
    ]) {
      expect(d.metrics[k], k).toBeNull();
      expect(d.availability[k], k).toMatch(/^available_with_(tracking_phase_3|payments_phase_4)$/);
    }
    expect(d.availability.effectiveCpm).toBe('available_with_tracking_phase_3');
    expect(d.availability.totalFundedRewardBudget).toBe('available_with_payments_phase_4');
    expect(d.recentPaymentActivity).toBeNull();
    expect(d.campaignPerformance).toBeNull();
  });

  it('filters by brand and rejects brands of other organizations', async () => {
    const res = await org.c
      .get(`${API}/organizations/${org.orgId}/dashboard?brandId=${brandId}`)
      .expect(200);
    expect(res.body.data.metrics).toMatchObject({ totalCampaigns: 1, activeCreators: 2 });
    const foreign = await h.db.organizationBrand.create({
      data: { organizationId: B.orgId, name: 'Foreign', slug: `foreign-${uniq()}` },
    });
    expect(
      (await org.c.get(`${API}/organizations/${org.orgId}/dashboard?brandId=${foreign.id}`)).status,
    ).toBe(404);
  });

  // D-035 (PERMISSIONS_MATRIX §4.1 organization_analytics:read): analysts and above only.
  it('serves the dashboard to analysts, refuses members and moderators; outsiders get 404', async () => {
    const an = await member(org.orgId, 'brand_analyst');
    await an.c.get(`${API}/organizations/${org.orgId}/dashboard`).expect(200);
    for (const role of ['brand_member', 'brand_moderator']) {
      const m = await member(org.orgId, role);
      const res = await m.c.get(`${API}/organizations/${org.orgId}/dashboard`);
      expect(res.status, role).toBe(403);
      expect(res.body.error.code, role).toBe('PERMISSION_DENIED');
    }
    expect((await B.c.get(`${API}/organizations/${org.orgId}/dashboard`)).status).toBe(404);
  });

  it('serves analytics to analysts (not plain members) with real counts only', async () => {
    const an = await member(org.orgId, 'brand_analyst');
    const res = await an.c.get(`${API}/organizations/${org.orgId}/analytics`).expect(200);
    const a = res.body.data;
    expect(a.campaigns.total).toBe(5);
    expect(a.campaigns.byContentType).toMatchObject({ CLIPPING: 1, UGC: 1, NOT_SET: 3 });
    expect(a.campaigns.byRewardModel).toMatchObject({ CPM: 1, NOT_SET: 4 });
    expect(a.campaigns.byVisibility).toMatchObject({ PUBLIC: 4, APPLICATION_ONLY: 1 });
    expect(a.memberships).toEqual({ ACTIVE: 3, LEFT: 1, REMOVED: 0 });
    expect(a.creators).toEqual({ active: 2, everJoined: 3 });
    expect(a.applications.byStatus).toMatchObject({ PENDING: 2, DECLINED: 1 });
    expect(a.bookmarks.total).toBe(1);
    for (const v of Object.values(a.metrics)) expect(v).toBeNull();
    expect(a.availability.totalTrackedViews).toBe('available_with_tracking_phase_3');
    const m = await member(org.orgId, 'brand_member');
    expect((await m.c.get(`${API}/organizations/${org.orgId}/analytics`)).status).toBe(403);
    expect((await B.c.get(`${API}/organizations/${org.orgId}/analytics`)).status).toBe(404);
  });
});

describe('organization activity feed (GET /organizations/:id/activity)', () => {
  it('pages through this organization’s audit rows only, with snapshots for admins only', async () => {
    h.rebuild();
    const org = await brandOrg('Activity Co');
    const an = await member(org.orgId, 'brand_analyst');
    for (let i = 0; i < 23; i++) {
      await h.db.auditLog.create({
        data: {
          action: 'test.event',
          entityType: 'campaign',
          entityId: `e${i}`,
          organizationId: org.orgId,
          actorUserId: org.userId,
          actorType: 'user',
          ipAddress: '203.0.113.9',
          userAgent: 'secret-agent',
          before: { n: i },
          after: { n: i + 1 },
        },
      });
    }
    const foreign = await h.db.auditLog.create({
      data: {
        action: 'test.event',
        entityType: 'campaign',
        organizationId: B.orgId,
        actorType: 'system',
      },
    });
    const total = await h.db.auditLog.count({ where: { organizationId: org.orgId } });
    expect(total).toBeGreaterThanOrEqual(24); // 23 + organization.created

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const url: string = `${API}/organizations/${org.orgId}/activity?limit=10${cursor ? `&cursor=${cursor}` : ''}`;
      const res = await org.c.get(url).expect(200);
      seen.push(...res.body.data.map((r: { id: string }) => r.id));
      cursor = res.body.meta.pagination.nextCursor;
      pages++;
      if (pages === 1) {
        const first = res.body.data[0];
        expect(first.before).toBeDefined();
        expect(first.actor).toMatchObject({ userId: org.userId });
        expect(JSON.stringify(res.body)).not.toMatch(/203\.0\.113\.9|secret-agent/);
      }
    } while (cursor && pages < 10);
    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
    expect(seen).not.toContain(foreign.id);
    const dbOrder = await h.db.auditLog.findMany({
      where: { organizationId: org.orgId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    expect(seen).toEqual(dbOrder.map((r) => r.id));

    const nonAdmin = await an.c
      .get(`${API}/organizations/${org.orgId}/activity?limit=5`)
      .expect(200);
    for (const row of nonAdmin.body.data) {
      expect(row).not.toHaveProperty('before');
      expect(row).not.toHaveProperty('after');
      expect(row).not.toHaveProperty('metadata');
    }
    expect(
      (await org.c.get(`${API}/organizations/${org.orgId}/activity?cursor=${foreign.id}`)).status,
    ).toBe(400);
    expect((await org.c.get(`${API}/organizations/${org.orgId}/activity?cursor=abc`)).status).toBe(
      400,
    );
    expect((await B.c.get(`${API}/organizations/${org.orgId}/activity`)).status).toBe(404);
  });
});

describe('saved creator lists (MS §44)', () => {
  it('enforces who can be saved, list permissions and tenant isolation', async () => {
    h.rebuild();
    const org = await brandOrg('Lists Co');
    const an = await member(org.orgId, 'brand_analyst');
    const camp = await campaign(org.orgId, org.userId);
    const otherCamp = await campaign(B.orgId, B.userId);

    const pub = await creator();
    await pub.c.patch(`${API}/creators/me`, { handle: `pub_${uniq()}`, profilePublic: true });
    const worked = await creator(); // private, left one of this org's campaigns
    await worked.c.patch(`${API}/creators/me`, { handle: `w_${uniq()}`, displayName: 'Worked' });
    await h.db.campaignMember.create({
      data: { campaignId: camp.id, creatorId: worked.id, joinedVia: 'OPEN_JOIN', status: 'LEFT' },
    });
    const stranger = await creator(); // private, no relation
    const elsewhere = await creator(); // private, member of another org's campaign only
    await h.db.campaignMember.create({
      data: { campaignId: otherCamp.id, creatorId: elsewhere.id, joinedVia: 'OPEN_JOIN' },
    });

    const base = `${API}/organizations/${org.orgId}/creator-lists`;
    expect((await an.c.post(base, { name: 'Analyst list' })).status).toBe(403);
    const created = await org.c.post(base, { name: 'Shortlist' }).expect(201);
    const listId = created.body.data.id as string;
    expect(created.body.data).toMatchObject({ name: 'Shortlist', itemCount: 0, items: [] });
    expect((await org.c.post(base, { name: 'SHORTLIST' })).status).toBe(409);
    expect((await org.c.post(base, { name: '' })).status).toBe(400);

    const items = `${base}/${listId}/items`;
    const add1 = await org.c.post(items, { creatorId: pub.id }).expect(201);
    expect(add1.body.data.itemCount).toBe(1);
    await org.c.post(items, { creatorId: pub.id }).expect(200); // already saved
    await org.c.post(items, { creatorId: worked.id }).expect(201);
    for (const id of [stranger.id, elsewhere.id, '00000000-0000-4000-8000-000000000000']) {
      const r = await org.c.post(items, { creatorId: id });
      expect(r.status).toBe(404);
    }
    expect((await an.c.post(items, { creatorId: pub.id })).status).toBe(403);

    const read = await an.c.get(`${base}/${listId}`).expect(200);
    expect(read.body.data.itemCount).toBe(2);
    const byId = Object.fromEntries(
      read.body.data.items.map((i: { creatorId: string }) => [i.creatorId, i]),
    );
    expect(byId[worked.id]).toMatchObject({ visible: true, displayName: 'Worked' });
    expect(JSON.stringify(read.body)).not.toMatch(/@example\.com/);

    // A saved creator who goes private and never worked with the org is hidden, not leaked.
    await pub.c.patch(`${API}/creators/me`, { profilePublic: false }).expect(200);
    const hidden = (await org.c.get(`${base}/${listId}`).expect(200)).body.data.items.find(
      (i: { creatorId: string }) => i.creatorId === pub.id,
    );
    expect(hidden).toMatchObject({ visible: false, handle: null, displayName: null });
    const index = await an.c.get(base).expect(200);
    expect(index.body.data).toEqual([
      expect.objectContaining({ id: listId, name: 'Shortlist', itemCount: 2 }),
    ]);
    expect(index.body.data[0]).not.toHaveProperty('items');

    // Tenant isolation.
    expect((await B.c.get(base)).status).toBe(404);
    expect((await B.c.get(`${base}/${listId}`)).status).toBe(404);
    expect((await B.c.post(items, { creatorId: worked.id })).status).toBe(404);
    expect((await B.c.get(`${API}/organizations/${B.orgId}/creator-lists/${listId}`)).status).toBe(
      404,
    );
    expect((await B.c.del(`${API}/organizations/${B.orgId}/creator-lists/${listId}`)).status).toBe(
      404,
    );

    await org.c.del(`${items}/${worked.id}`).expect(204);
    expect((await org.c.del(`${items}/${worked.id}`)).status).toBe(404);
    expect((await an.c.del(`${base}/${listId}`)).status).toBe(403);
    await org.c.del(`${base}/${listId}`).expect(204);
    expect(await h.db.savedCreatorList.count({ where: { id: listId } })).toBe(0);
    expect(await h.db.savedCreatorListItem.count({ where: { listId } })).toBe(0);
    const actions = (
      await h.db.auditLog.findMany({
        where: { organizationId: org.orgId, entityType: 'saved_creator_list' },
        select: { action: true },
      })
    ).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'organization.creator_list_created',
        'organization.creator_list_item_added',
        'organization.creator_list_item_removed',
        'organization.creator_list_deleted',
      ]),
    );
  });
});

describe('organization campaign list (GET /organizations/:id/campaigns)', () => {
  it('lists the org campaigns incl. drafts for members, filters by status, 404 for outsiders', async () => {
    const o = await brandOrg('Listing Org');
    await campaign(o.orgId, o.userId, { status: 'DRAFT', title: 'Draft one' });
    await campaign(o.orgId, o.userId, { status: 'ACTIVE', title: 'Live one' });
    const all = await o.c.get(`/api/v1/organizations/${o.orgId}/campaigns`).expect(200);
    expect(all.body.data.map((c: { title: string }) => c.title).sort()).toEqual([
      'Draft one',
      'Live one',
    ]);
    const drafts = await o.c
      .get(`/api/v1/organizations/${o.orgId}/campaigns?status=DRAFT`)
      .expect(200);
    expect(drafts.body.data).toHaveLength(1);
    const analyst = await member(o.orgId, 'brand_analyst');
    await analyst.c.get(`/api/v1/organizations/${o.orgId}/campaigns`).expect(200);
    const outsider = await creator();
    await outsider.c.get(`/api/v1/organizations/${o.orgId}/campaigns`).expect(404);
    await o.c.get(`/api/v1/organizations/${o.orgId}/campaigns?status=NOPE`).expect(400);
  });
});
