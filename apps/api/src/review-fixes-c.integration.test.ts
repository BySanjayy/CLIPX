/**
 * Review batch C, finding F1: brand-facing activity feeds never expose a platform staff
 * member's user id through audit snapshots (D-032 "platform staff appear ... with no id").
 *
 * D-037 P-6 records the person behind an automatic step in `metadata.initiatedByUserId`; the
 * feeds returned that metadata verbatim, so the C4 row after an admin approval carried the
 * reviewer's id. The raw audit row is unchanged (restricted audit trail); the two feeds
 * (GET /campaigns/:id/activity, GET /organizations/:id/activity) return `metadata.initiatedBy`
 * resolved like a feed actor instead, and no snapshot value names non-member platform staff.
 *
 * Every audit row here is written by the real API path (or the real dev seed), never inserted
 * by hand. Real PostgreSQL via the shared harness.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadServerEnv } from '@clipx/config';
import { runDevSeed } from './modules/campaigns/dev-seed';
import { PASSWORD, setupApi, type ApiHarness, type TestClient } from './test-helpers';
import {
  brand,
  connect,
  creator,
  makeCampaign,
  orgMember,
  type Actor,
  type BrandActor,
} from './modules/marketplace/testing';

const API = '/api/v1';
const CAMPAIGNS = `${API}/campaigns`;
const PLATFORM_TEAM = { userId: null, displayName: 'Platform team' };

type Res = Awaited<ReturnType<TestClient['get']>>;
type Snapshot = Record<string, unknown> | null;
interface FeedRow {
  id: string;
  action: string;
  actor: { userId: string | null; displayName: string | null; type?: string } | null;
  before?: Snapshot;
  after?: Snapshot;
  metadata?: Snapshot;
}

let h: ApiHarness;
let owner: BrandActor;
let reviewer: Actor;
let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(++seq).toString(36)}`;
const idem = () => ({ 'Idempotency-Key': `fixes-c-${uniq()}` });
const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const ACCEPT = {
  acceptContentRights: true,
  acceptCampaignPolicy: true,
  acceptCommercialTerms: true,
};

const ok = async (p: PromiseLike<Res>, status = 200) => {
  const res = await p;
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return res;
};

/** A verified, re-authenticated user holding one platform role. */
async function staff(role: string): Promise<Actor> {
  const email = `fixes-c-${role.replace('_', '-')}-${uniq()}@example.com`;
  const client = await h.registerVerifiedUser(email);
  await h.grantPlatformRole(email, role);
  await client.post(`${API}/auth/reauthenticate`, { password: PASSWORD }).expect(200);
  return { client, userId: await h.userId(email), email };
}

/** A campaign built and submitted for review through the API by `who` (default: the owner). */
async function pendingViaApi(title: string, who: BrandActor = owner) {
  const created = await ok(
    who.client.post(CAMPAIGNS, { organizationId: who.orgId, title }, idem()),
    201,
  );
  const id = created.body.data.id as string;
  const saved = await ok(
    who.client.patch(
      `${CAMPAIGNS}/${id}`,
      {
        shortDescription: 'Clip the best moments of our weekly podcast',
        description: 'Short vertical clips from the episodes linked in the brief.',
        contentType: 'CLIPPING',
        rewardModel: 'CPM',
        rewardRules: { ratePerThousandViewsMinor: '10000' },
        platforms: ['YOUTUBE'],
        requestedRewardBudgetMinor: '500000',
        endsAt: days(30),
        visibility: 'PUBLIC',
      },
      { 'If-Match': '1' },
    ),
  );
  const submitted = await ok(
    who.client.post(`${CAMPAIGNS}/${id}/submit-for-review`, {
      expectedVersion: saved.body.data.version,
      ...ACCEPT,
    }),
  );
  return { id, version: submitted.body.data.version as number };
}

/** Admin approval through the API; the campaign is not funded, so C4 follows automatically. */
async function approveUnfunded(by: Actor, c: { id: string; version: number }) {
  const res = await ok(
    by.client.post(`${API}/admin/campaigns/${c.id}/approve`, {
      expectedVersion: c.version,
      reason: 'Meets the campaign policy',
    }),
  );
  expect(res.body.data.status).toBe('FUNDING_REQUIRED');
  return res;
}

const campaignFeed = (viewer: TestClient, campaignId: string) =>
  ok(viewer.get(`${CAMPAIGNS}/${campaignId}/activity?limit=100`));
const orgFeed = (viewer: TestClient, orgId: string) =>
  ok(viewer.get(`${API}/organizations/${orgId}/activity?limit=100`));
const rowsOf = (res: Res) => res.body.data as FeedRow[];
const row = (res: Res, action: string) => {
  const found = rowsOf(res).filter((r) => r.action === action);
  expect(found, `${action} rows in the feed`).toHaveLength(1);
  return found[0]!;
};

async function cleanFile(of: { userId: string; orgId?: string }) {
  const f = await h.db.file.create({
    data: {
      ownerUserId: of.userId,
      organizationId: of.orgId ?? null,
      purpose: 'campaign_asset',
      storageKey: `campaign_asset/fixes-c-${uniq()}`,
      originalName: 'brief.png',
      contentType: 'image/png',
      sizeBytes: 12,
      sha256: 'c'.repeat(64),
      scanStatus: 'clean',
    },
  });
  return f.id;
}

const addAsset = (by: TestClient, campaignId: string, fileId: string) =>
  by.post(`${CAMPAIGNS}/${campaignId}/assets`, {
    fileId,
    kind: 'SOURCE_MATERIAL',
    access: 'PUBLIC',
  });

const accountName = async (userId: string) =>
  (await h.db.user.findUniqueOrThrow({ where: { id: userId } })).displayName;

beforeAll(async () => {
  h = await setupApi({
    ADMIN_APPROVALS_ENABLED: 'true',
    SANDBOX_FUNDING_ENABLED: 'true',
    SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'true',
  });
  await h.setFlag('sandbox.platform_connections', true);
  reviewer = await staff('platform_admin');
}, 240_000);
afterAll(async () => h?.close());
beforeEach(async () => {
  h.rebuild();
  owner = await brand(h, 'Fixes C Brand');
});

describe('F1: staff user ids never reach brand-facing feed metadata', () => {
  it('C4 after an admin approval: "Platform team" initiator, reviewer id nowhere, raw audit row unchanged', async () => {
    const c = await pendingViaApi('F1 Unfunded Approval');
    await approveUnfunded(reviewer, c);

    // The restricted audit trail keeps the reviewer (D-037 P-6).
    const raw = await h.db.auditLog.findFirstOrThrow({
      where: { entityId: c.id, action: 'campaign.funding_required' },
    });
    expect(raw).toMatchObject({
      actorType: 'system',
      actorUserId: null,
      metadata: { initiatedByUserId: reviewer.userId, causedByAction: 'campaign.approved' },
    });

    const expectedMetadata = {
      from: 'APPROVED',
      to: 'FUNDING_REQUIRED',
      reason: 'funding not confirmed',
      causedByAction: 'campaign.approved',
      initiatedBy: PLATFORM_TEAM,
    };

    const cf = await campaignFeed(owner.client, c.id);
    expect(JSON.stringify(cf.body)).not.toContain(reviewer.userId);
    expect(JSON.stringify(cf.body)).not.toContain('initiatedByUserId');
    const c4 = row(cf, 'campaign.funding_required');
    expect(c4.actor).toEqual({ userId: null, displayName: null, type: 'system' });
    expect(c4.metadata).toEqual(expectedMetadata);
    expect(c4.before).toMatchObject({ status: 'APPROVED' });
    expect(c4.after).toMatchObject({ status: 'FUNDING_REQUIRED' });
    expect(row(cf, 'campaign.approved').actor).toEqual({ ...PLATFORM_TEAM, type: 'staff' });
    // The owner's own rows and their snapshots are untouched.
    expect(row(cf, 'campaign.draft_saved')).toMatchObject({
      actor: { userId: owner.userId, type: 'user' },
      after: { requestedRewardBudgetMinor: '500000' },
      metadata: { changedFields: expect.arrayContaining(['visibility']) },
    });

    const of = await orgFeed(owner.client, owner.orgId);
    expect(JSON.stringify(of.body)).not.toContain(reviewer.userId);
    expect(JSON.stringify(of.body)).not.toContain('initiatedByUserId');
    const orgC4 = row(of, 'campaign.funding_required');
    expect(orgC4.actor).toBeNull();
    expect(orgC4.metadata).toEqual(expectedMetadata);
    expect(row(of, 'campaign.approved').actor).toEqual(PLATFORM_TEAM);

    // Reading the feeds changed nothing in the audit trail.
    expect(
      (await h.db.auditLog.findUniqueOrThrow({ where: { id: raw.id } })).metadata,
    ).toMatchObject({ initiatedByUserId: reviewer.userId });
  });

  it('C22 after an asset change on an approved campaign names the brand member who caused it', async () => {
    const c = await pendingViaApi('F1 Brand Initiated');
    await approveUnfunded(reviewer, c);
    await ok(
      addAsset(owner.client, c.id, await cleanFile({ userId: owner.userId, orgId: owner.orgId })),
      201,
    );
    const raw = await h.db.auditLog.findFirstOrThrow({
      where: { entityId: c.id, action: 'campaign.approval_invalidated' },
    });
    expect(raw.metadata).toMatchObject({
      initiatedByUserId: owner.userId,
      causedByAction: 'campaign.asset_added',
    });

    const initiator = { userId: owner.userId, displayName: await accountName(owner.userId) };
    for (const feed of [
      await campaignFeed(owner.client, c.id),
      await orgFeed(owner.client, owner.orgId),
    ]) {
      expect(JSON.stringify(feed.body)).not.toContain(reviewer.userId);
      expect(JSON.stringify(feed.body)).not.toContain('initiatedByUserId');
      const c22 = row(feed, 'campaign.approval_invalidated');
      expect(c22.metadata).toMatchObject({
        from: 'FUNDING_REQUIRED',
        to: 'PENDING_REVIEW',
        change: 'asset_added',
        causedByAction: 'campaign.asset_added',
        initiatedBy: initiator,
      });
      // The automatic step itself still names no actor.
      expect(c22.actor?.userId ?? null).toBeNull();
      // The earlier C4 row keeps its masked initiator.
      expect(row(feed, 'campaign.funding_required').metadata).toMatchObject({
        initiatedBy: PLATFORM_TEAM,
      });
    }
  });

  it('C22 caused by a delegated agency member names that member (agency-linked identity)', async () => {
    const email = `fixes-c-agency-${uniq()}@example.com`;
    const client = await h.registerVerifiedUser(email, {
      intent: 'agency',
      organizationName: `Fixes C Agency ${uniq()}`,
    });
    const agencyUserId = await h.userId(email);
    const m = await h.db.organizationMember.findFirstOrThrow({ where: { userId: agencyUserId } });
    await h.db.agencyClient.create({
      data: {
        agencyOrgId: m.organizationId,
        clientOrgId: owner.orgId,
        status: 'active',
        acceptedAt: new Date(),
      },
    });
    const c = await makeCampaign(h, owner, { status: 'APPROVED' });
    // The agency member's own personal file (D-032 F4).
    await ok(addAsset(client, c.id, await cleanFile({ userId: agencyUserId })), 201);

    const initiator = { userId: agencyUserId, displayName: await accountName(agencyUserId) };
    for (const feed of [
      await campaignFeed(owner.client, c.id),
      await orgFeed(owner.client, owner.orgId),
    ]) {
      expect(JSON.stringify(feed.body)).not.toContain('initiatedByUserId');
      expect(row(feed, 'campaign.approval_invalidated').metadata).toMatchObject({
        causedByAction: 'campaign.asset_added',
        initiatedBy: initiator,
      });
    }
  });

  it('invitations revoked by a member edit name that member in the organization feed', async () => {
    const draft = await makeCampaign(h, owner, { status: 'DRAFT', visibility: 'PRIVATE' });
    await ok(owner.client.post(`${CAMPAIGNS}/${draft.id}/invitations`, { type: 'LINK' }), 201);
    await ok(
      owner.client.patch(
        `${CAMPAIGNS}/${draft.id}`,
        { visibility: 'PUBLIC' },
        { 'If-Match': String(draft.version) },
      ),
    );
    const of = await orgFeed(owner.client, owner.orgId);
    expect(JSON.stringify(of.body)).not.toContain('initiatedByUserId');
    const revoked = row(of, 'campaign.invitation_revoked');
    expect(revoked.actor).toBeNull();
    expect(revoked.metadata).toMatchObject({
      from: 'PENDING',
      to: 'REVOKED',
      causedByAction: 'campaign.draft_saved',
      initiatedBy: { userId: owner.userId, displayName: await accountName(owner.userId) },
    });
  });

  it('an analyst still gets no snapshots and an outsider still gets 404', async () => {
    const c = await pendingViaApi('F1 Analyst And Outsider');
    await approveUnfunded(reviewer, c);
    const analyst = await orgMember(h, owner.orgId, 'brand_analyst');

    const cf = await campaignFeed(analyst.client, c.id);
    expect(rowsOf(cf).map((r) => r.action)).toContain('campaign.funding_required');
    for (const r of rowsOf(cf)) {
      expect(r, r.action).toMatchObject({ before: null, after: null, metadata: null });
    }
    const of = await orgFeed(analyst.client, owner.orgId);
    expect(rowsOf(of).map((r) => r.action)).toContain('campaign.funding_required');
    for (const r of rowsOf(of)) {
      expect(Object.keys(r).sort(), r.action).toEqual(
        ['action', 'actor', 'actorType', 'createdAt', 'entityId', 'entityType', 'id'].sort(),
      );
    }
    for (const feed of [cf, of]) {
      expect(JSON.stringify(feed.body)).not.toContain(reviewer.userId);
      expect(JSON.stringify(feed.body)).not.toContain('initiatedBy');
    }

    const rival = await brand(h, 'Fixes C Rival');
    const plain = await creator(h);
    for (const viewer of [rival.client, plain.client]) {
      await viewer.get(`${CAMPAIGNS}/${c.id}/activity`).expect(404);
      await viewer.get(`${API}/organizations/${owner.orgId}/activity`).expect(404);
    }
  });

  it('a reviewer who later joins the organization, or loses the staff role, is still not identifiable from the C4 row', async () => {
    const joins = await staff('platform_admin');
    const leaves = await staff('platform_admin');
    const a = await pendingViaApi('F1 Reviewer Joins Later');
    const b = await pendingViaApi('F1 Reviewer Leaves Staff');
    await approveUnfunded(joins, a);
    await approveUnfunded(leaves, b);

    // Later: one reviewer becomes a member of this brand (still staff); the other loses the
    // staff role. Neither is "current staff who is not a member" any more.
    const role = await h.db.role.findUniqueOrThrow({ where: { key: 'brand_member' } });
    await h.db.organizationMember.create({
      data: { organizationId: owner.orgId, userId: joins.userId, roleId: role.id },
    });
    await h.db.userRole.updateMany({
      where: { userId: leaves.userId },
      data: { revokedAt: new Date() },
    });

    const feeds = [
      await campaignFeed(owner.client, a.id),
      await campaignFeed(owner.client, b.id),
      await orgFeed(owner.client, owner.orgId),
    ];
    for (const feed of feeds) {
      expect(JSON.stringify(feed.body)).not.toContain(joins.userId);
      expect(JSON.stringify(feed.body)).not.toContain(leaves.userId);
      for (const r of rowsOf(feed).filter((x) => x.action === 'campaign.funding_required')) {
        expect(r.metadata).toMatchObject({
          causedByAction: 'campaign.approved',
          initiatedBy: PLATFORM_TEAM,
        });
      }
    }
    expect(rowsOf(feeds[2]!).filter((x) => x.action === 'campaign.funding_required')).toHaveLength(
      2,
    );
    // Both reviewers remain in the restricted audit trail.
    expect(
      await h.db.auditLog.count({
        where: {
          action: 'campaign.funding_required',
          OR: [
            { metadata: { path: ['initiatedByUserId'], equals: joins.userId } },
            { metadata: { path: ['initiatedByUserId'], equals: leaves.userId } },
          ],
        },
      }),
    ).toBe(2);
  });

  it('a staff member acting as a creator is not identified by snapshot ids (creatorId)', async () => {
    const c = await makeCampaign(h, owner, {});
    const email = `fixes-c-staff-creator-${uniq()}@example.com`;
    const client = await h.registerVerifiedUser(email);
    const staffCreatorId = await h.userId(email);
    await connect(h, staffCreatorId, 'YOUTUBE');
    const ordinary = await creator(h, { handle: `fc_${uniq()}` });
    await connect(h, ordinary.userId, 'YOUTUBE');
    await ok(ordinary.client.post(`${CAMPAIGNS}/${c.id}/join`, {}), 201);
    await ok(client.post(`${CAMPAIGNS}/${c.id}/join`, {}), 201);
    await h.grantPlatformRole(email, 'support_agent');

    const of = await orgFeed(owner.client, owner.orgId);
    const joined = rowsOf(of).filter((r) => r.action === 'campaign.member_joined');
    expect(joined).toHaveLength(2);
    expect(JSON.stringify(of.body)).not.toContain(staffCreatorId);
    // An ordinary creator's row is unchanged: actor and snapshot keep the creator id.
    expect(joined.find((r) => r.actor?.userId === ordinary.userId)?.after).toMatchObject({
      status: 'ACTIVE',
      creatorId: ordinary.userId,
    });
    expect(joined.find((r) => r.actor?.userId === null)).toMatchObject({
      actor: PLATFORM_TEAM,
      after: { status: 'ACTIVE', creatorId: null },
    });
    // The raw row keeps the id.
    expect(
      await h.db.auditLog.count({
        where: {
          action: 'campaign.member_joined',
          after: { path: ['creatorId'], equals: staffCreatorId },
        },
      }),
    ).toBe(1);
  });

  it('the dev seed organization feed does not list the seeded platform admin id', async () => {
    const seed = await runDevSeed(loadServerEnv(h.envSource), h.db);
    expect(seed).not.toBeNull();
    const account = (role: string) => seed!.accounts.find((x) => x.role === role)!;
    const adminId = await h.userId(account('platform_admin').email);
    const ownerId = await h.userId(account('brand_owner').email);
    const seedOwner = await h.client();
    await seedOwner
      .post(`${API}/auth/login`, {
        email: account('brand_owner').email,
        password: account('brand_owner').password,
      })
      .expect(200);

    const raw = await h.db.auditLog.findFirstOrThrow({ where: { action: 'dev_seed.applied' } });
    expect((raw.metadata as { users: string[] }).users).toContain(adminId);

    const of = await orgFeed(seedOwner, seed!.organizationId);
    expect(JSON.stringify(of.body)).not.toContain(adminId);
    const applied = row(of, 'dev_seed.applied');
    const users = (applied.metadata as { users: (string | null)[] }).users;
    expect(users).toContain(ownerId);
    expect(users).toContain(null);
    for (const c of seed!.campaigns) {
      expect(JSON.stringify((await campaignFeed(seedOwner, c.id)).body)).not.toContain(adminId);
    }
  });
});
