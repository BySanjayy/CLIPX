/**
 * D-035: the user's Phase 2 closing decisions, as regression tests on real PostgreSQL.
 *
 * 1. Brand moderators and members follow docs/PERMISSIONS_MATRIX.md §4.1: no campaign budget,
 *    analytics, activity or export, no organization dashboard or activity; budget figures are
 *    not leaked through the campaign detail, the organization campaign list or rule snapshots.
 * 2. A risk reviewer may suspend campaigns (§4.2), and nothing else of the review workflow.
 * 3. Every admin decision and admin state change needs a trimmed, non-empty reason (MS §38);
 *    refused attempts change nothing and leave no audit record.
 *
 * The full role x endpoint grid lives in role-matrix.integration.test.ts.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, setupApi, type ApiHarness, type TestClient } from './test-helpers';
import {
  brand,
  creator,
  makeCampaign,
  orgMember,
  type Actor,
  type BrandActor,
} from './modules/marketplace/testing';

const API = '/api/v1';
const CAMPAIGNS = `${API}/campaigns`;
const ADMIN = `${API}/admin/campaigns`;

let h: ApiHarness;
let owner: BrandActor;
let outsider: BrandActor;
let moderator: Actor;
let member: Actor;
let analyst: Actor;
let anon: TestClient;
let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(++seq).toString(36)}`;
const idem = () => ({ 'Idempotency-Key': `d035-${uniq()}` });

async function staff(role: string): Promise<Actor> {
  const email = `${role}-${uniq()}@example.com`;
  const client = await h.registerVerifiedUser(email);
  await h.grantPlatformRole(email, role);
  await client.post(`${API}/auth/reauthenticate`, { password: PASSWORD }).expect(200);
  return { client, userId: await h.userId(email), email };
}

const auditCount = (entityId: string, action?: string) =>
  h.db.auditLog.count({ where: { entityId, ...(action ? { action } : {}) } });

beforeAll(async () => {
  h = await setupApi({ ADMIN_APPROVALS_ENABLED: 'true' });
  owner = await brand(h, 'Decision Brand');
  outsider = await brand(h, 'Other Brand');
  moderator = await orgMember(h, owner.orgId, 'brand_moderator');
  member = await orgMember(h, owner.orgId, 'brand_member');
  analyst = await orgMember(h, owner.orgId, 'brand_analyst');
  anon = await h.client();
}, 180_000);
afterAll(async () => h?.close());

// ───────────── Decision 1: moderator / member reads (PERMISSIONS_MATRIX §4.1) ─────────────

describe('D-035 decision 1: budget, analytics, activity, export and dashboard reads', () => {
  it('refuses moderators and members on every restricted campaign endpoint, allows owner and analyst', async () => {
    const c = await makeCampaign(h, owner, { status: 'DRAFT', budget: 750_000n });
    const paths = ['budget', 'pricing-estimate', 'activity', 'export'];
    for (const p of paths) {
      for (const [who, actor] of [
        ['moderator', moderator],
        ['member', member],
      ] as const) {
        const res = await actor.client.get(`${CAMPAIGNS}/${c.id}/${p}`);
        expect(res.status, `${p} as ${who}`).toBe(403);
        expect(res.body.error.code, `${p} as ${who}`).toBe('PERMISSION_DENIED');
      }
      for (const actor of [owner, analyst]) {
        expect((await actor.client.get(`${CAMPAIGNS}/${c.id}/${p}`)).status, p).toBe(200);
      }
      // Another tenant learns nothing: 404, not 403.
      const other = await outsider.client.get(`${CAMPAIGNS}/${c.id}/${p}`);
      expect(other.status, `${p} as outsider`).toBe(404);
    }
    for (const p of ['budget-history', 'analytics']) {
      expect((await moderator.client.get(`${CAMPAIGNS}/${c.id}/${p}`)).status, p).toBe(403);
      const ok = await analyst.client.get(`${CAMPAIGNS}/${c.id}/${p}`);
      expect(ok.body.error.code, p).toBe('FEATURE_DISABLED');
    }
  });

  it('refuses the organization dashboard and activity feed to moderators and members', async () => {
    for (const p of ['dashboard', 'activity']) {
      for (const actor of [moderator, member]) {
        const res = await actor.client.get(`${API}/organizations/${owner.orgId}/${p}`);
        expect(res.status, p).toBe(403);
        expect(res.body.error.code, p).toBe('PERMISSION_DENIED');
      }
      for (const actor of [owner, analyst]) {
        expect((await actor.client.get(`${API}/organizations/${owner.orgId}/${p}`)).status).toBe(
          200,
        );
      }
      expect((await outsider.client.get(`${API}/organizations/${owner.orgId}/${p}`)).status).toBe(
        404,
      );
    }
  });

  it('writes no export audit record when the export is refused', async () => {
    const c = await makeCampaign(h, owner, { status: 'ACTIVE' });
    await moderator.client.get(`${CAMPAIGNS}/${c.id}/export`).expect(403);
    expect(await auditCount(c.id, 'campaign.creators_exported')).toBe(0);
    await owner.client.get(`${CAMPAIGNS}/${c.id}/export`).expect(200);
    expect(await auditCount(c.id, 'campaign.creators_exported')).toBe(1);
  });

  it('keeps campaign definition reads for moderators (campaign:read_private)', async () => {
    const c = await makeCampaign(h, owner, { status: 'DRAFT' });
    for (const p of ['', '/builder-status', '/rule-versions', '/creators', '/rules']) {
      expect((await moderator.client.get(`${CAMPAIGNS}/${c.id}${p}`)).status, p || '/').toBe(200);
    }
  });

  it('hides budget figures in the campaign detail of a non-public campaign', async () => {
    const d = await makeCampaign(h, owner, { status: 'DRAFT', budget: 750_000n });
    for (const actor of [moderator, member]) {
      const res = await actor.client.get(`${CAMPAIGNS}/${d.id}`).expect(200);
      expect(res.body.data.budget).toMatchObject({
        restricted: true,
        requestedRewardBudgetMinor: null,
        funding: null,
        currency: 'INR',
      });
      expect(JSON.stringify(res.body.data)).not.toContain('750000');
    }
    for (const actor of [owner, analyst]) {
      const res = await actor.client.get(`${CAMPAIGNS}/${d.id}`).expect(200);
      expect(res.body.data.budget).toMatchObject({
        restricted: false,
        requestedRewardBudgetMinor: '750000',
      });
      expect(res.body.data.budget.funding).toMatchObject({ status: 'not_funded' });
    }
    // The slug route returns the same redacted view.
    const bySlug = await moderator.client.get(`${CAMPAIGNS}/by-slug/${d.slug}`).expect(200);
    expect(bySlug.body.data.budget.restricted).toBe(true);
  });

  it('shows a public campaign budget to every viewer, as guests already see it', async () => {
    const live = await makeCampaign(h, owner, { status: 'ACTIVE', budget: 900_000n });
    const guest = await anon.get(`${CAMPAIGNS}/${live.id}`).expect(200);
    expect(guest.body.data.budget).toMatchObject({
      restricted: false,
      requestedRewardBudgetMinor: '900000',
    });
    const mod = await moderator.client.get(`${CAMPAIGNS}/${live.id}`).expect(200);
    expect(mod.body.data.budget).toMatchObject({
      restricted: false,
      requestedRewardBudgetMinor: '900000',
    });
    expect(mod.body.data.budget.funding).toEqual(guest.body.data.budget.funding);
  });

  it('redacts the organization campaign list per row', async () => {
    const d = await makeCampaign(h, owner, { status: 'DRAFT', budget: 610_000n });
    const live = await makeCampaign(h, owner, { status: 'ACTIVE', budget: 620_000n });
    const priv = await makeCampaign(h, owner, {
      status: 'ACTIVE',
      visibility: 'PRIVATE',
      budget: 630_000n,
    });
    const rows = async (c: TestClient) => {
      const res = await c
        .get(`${API}/organizations/${owner.orgId}/campaigns?limit=100`)
        .expect(200);
      const byId = new Map<
        string,
        { requestedRewardBudgetMinor: string | null; budgetRestricted: boolean }
      >(res.body.data.map((r: { id: string }) => [r.id, r]));
      return [d.id, live.id, priv.id].map((id) => byId.get(id)!);
    };
    const [mDraft, mLive, mPriv] = await rows(moderator.client);
    expect(mDraft).toMatchObject({ requestedRewardBudgetMinor: null, budgetRestricted: true });
    expect(mLive).toMatchObject({ requestedRewardBudgetMinor: '620000', budgetRestricted: false });
    expect(mPriv).toMatchObject({ requestedRewardBudgetMinor: null, budgetRestricted: true });
    const [aDraft, , aPriv] = await rows(analyst.client);
    expect(aDraft).toMatchObject({ requestedRewardBudgetMinor: '610000', budgetRestricted: false });
    expect(aPriv).toMatchObject({ requestedRewardBudgetMinor: '630000', budgetRestricted: false });
  });

  it('strips the budget from rule snapshots of a private campaign for moderators', async () => {
    const priv = await makeCampaign(h, owner, {
      status: 'ACTIVE',
      visibility: 'PRIVATE',
      budget: 640_000n,
      ruleVersion: false,
    });
    // Rule versions are append-only; insert one whose frozen snapshot carries the budget.
    const v = await h.db.campaignRuleVersion.create({
      data: {
        campaignId: priv.id,
        versionNumber: 1,
        rewardModel: 'CPM',
        contentType: 'CLIPPING',
        visibility: 'PRIVATE',
        snapshot: {
          rewardRules: { ratePerThousandViewsMinor: '10000' },
          platforms: ['YOUTUBE'],
          budget: { currency: 'INR', requestedRewardBudgetMinor: '640000' },
        },
        createdById: owner.userId,
      },
    });
    await h.db.campaign.update({ where: { id: priv.id }, data: { activeRuleVersionId: v.id } });
    for (const p of ['rule-versions', 'rules']) {
      const mod = await moderator.client.get(`${CAMPAIGNS}/${priv.id}/${p}`).expect(200);
      const snap = (Array.isArray(mod.body.data) ? mod.body.data[0] : mod.body.data).snapshot;
      expect(snap.budget, p).toEqual({
        currency: 'INR',
        requestedRewardBudgetMinor: null,
        restricted: true,
      });
      expect(snap.rewardRules, p).toEqual({ ratePerThousandViewsMinor: '10000' });
      const ana = await analyst.client.get(`${CAMPAIGNS}/${priv.id}/${p}`).expect(200);
      const full = (Array.isArray(ana.body.data) ? ana.body.data[0] : ana.body.data).snapshot;
      expect(full.budget, p).toEqual({ currency: 'INR', requestedRewardBudgetMinor: '640000' });
    }
  });
});

// ───────────── Decision 2: risk reviewer suspension (PERMISSIONS_MATRIX §4.2) ─────────────

describe('D-035 decision 2: risk reviewers suspend campaigns and nothing more', () => {
  let risk: Actor;
  beforeAll(async () => {
    risk = await staff('risk_reviewer');
  }, 60_000);

  it('suspends an ACTIVE campaign with a reason and records actor, target, reason and states', async () => {
    const c = await makeCampaign(h, owner, { status: 'ACTIVE' });
    const before = new Date();
    const res = await risk.client
      .post(`${ADMIN}/${c.id}/suspend`, { expectedVersion: c.version, reason: '  Reported scam  ' })
      .expect(200);
    expect(res.body.data).toMatchObject({ status: 'SUSPENDED', version: c.version + 1 });
    const row = await h.db.campaign.findUniqueOrThrow({ where: { id: c.id } });
    expect(row).toMatchObject({ status: 'SUSPENDED', statusBeforeSuspension: 'ACTIVE' });
    const logs = await h.db.auditLog.findMany({
      where: { entityId: c.id, action: 'campaign.suspended' },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      actorUserId: risk.userId,
      actorType: 'admin',
      entityType: 'campaign',
      organizationId: owner.orgId,
      before: { status: 'ACTIVE', version: c.version },
      after: { status: 'SUSPENDED', version: c.version + 1 },
      metadata: { from: 'ACTIVE', to: 'SUSPENDED', reason: 'Reported scam' },
    });
    expect(logs[0]!.requestId).toBe(res.headers['x-request-id']);
    expect(logs[0]!.createdAt.getTime()).toBeGreaterThanOrEqual(before.getTime() - 1000);
  });

  it('cannot approve, reject or reinstate', async () => {
    const p = await makeCampaign(h, owner, { status: 'PENDING_REVIEW', ruleVersion: false });
    for (const d of ['approve', 'reject']) {
      const res = await risk.client.post(`${ADMIN}/${p.id}/${d}`, {
        expectedVersion: p.version,
        reason: 'Checked',
      });
      expect(res.status, d).toBe(403);
      expect(res.body.error.code, d).toBe('PERMISSION_DENIED');
    }
    const s = await makeCampaign(h, owner, { status: 'SUSPENDED' });
    await h.db.campaign.update({ where: { id: s.id }, data: { statusBeforeSuspension: 'ACTIVE' } });
    await risk.client
      .post(`${ADMIN}/${s.id}/reinstate`, { expectedVersion: s.version, reason: 'Fine' })
      .expect(403);
    expect((await h.db.campaign.findUniqueOrThrow({ where: { id: p.id } })).status).toBe(
      'PENDING_REVIEW',
    );
    expect((await h.db.campaign.findUniqueOrThrow({ where: { id: s.id } })).status).toBe(
      'SUSPENDED',
    );
    expect(await auditCount(p.id)).toBe(0);
    expect(await auditCount(s.id)).toBe(0);
  });

  it('refuses invalid states and unknown or draft campaigns without an audit record', async () => {
    const done = await makeCampaign(h, owner, { status: 'COMPLETED' });
    const res = await risk.client.post(`${ADMIN}/${done.id}/suspend`, {
      expectedVersion: done.version,
      reason: 'Too late',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_CAMPAIGN_TRANSITION');
    expect(await auditCount(done.id)).toBe(0);
    const draft = await makeCampaign(h, owner, { status: 'DRAFT' });
    await risk.client
      .post(`${ADMIN}/${draft.id}/suspend`, { expectedVersion: 1, reason: 'x' })
      .expect(404);
    await risk.client
      .post(`${ADMIN}/${randomUUID()}/suspend`, { expectedVersion: 1, reason: 'x' })
      .expect(404);
  });

  it('is refused when tied to the campaign organization (conflict of interest)', async () => {
    const insider = await staff('risk_reviewer');
    const r = await h.db.role.findUniqueOrThrow({ where: { key: 'brand_member' } });
    await h.db.organizationMember.create({
      data: { organizationId: owner.orgId, userId: insider.userId, roleId: r.id },
    });
    const c = await makeCampaign(h, owner, { status: 'ACTIVE' });
    const res = await insider.client.post(`${ADMIN}/${c.id}/suspend`, {
      expectedVersion: c.version,
      reason: 'Reported',
    });
    expect(res.status).toBe(403);
    expect(res.body.error.details.reason).toBe('reviewer_is_org_member');
    expect(await auditCount(c.id)).toBe(0);
  });

  it('is not given to other platform roles', async () => {
    const c = await makeCampaign(h, owner, { status: 'ACTIVE' });
    const plain = await creator(h);
    for (const [role, a] of [
      ['support_agent', await staff('support_agent')],
      ['finance_admin', await staff('finance_admin')],
      ['creator', plain],
    ] as const) {
      const res = await a.client.post(`${ADMIN}/${c.id}/suspend`, {
        expectedVersion: c.version,
        reason: 'Reported',
      });
      expect(res.status, role).toBe(403);
      expect(res.body.error.code, role).toBe('PERMISSION_DENIED');
    }
    expect((await h.db.campaign.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('ACTIVE');
  });

  it('sees only suspendable or suspended campaigns in the list and the detail', async () => {
    const live = await makeCampaign(h, owner, { status: 'ACTIVE', visibility: 'PRIVATE' });
    const ended = await makeCampaign(h, owner, { status: 'COMPLETED', visibility: 'PRIVATE' });
    const list = await risk.client.get(`${ADMIN}?status=ACTIVE&limit=100`).expect(200);
    expect(list.body.data.map((x: { id: string }) => x.id)).toContain(live.id);
    await risk.client.get(`${ADMIN}?status=SUSPENDED`).expect(200);
    const refused = await risk.client.get(`${ADMIN}?status=COMPLETED`).expect(403);
    expect(refused.body.error.details.allowedStatuses).toContain('ACTIVE');
    expect(refused.body.error.details.allowedStatuses).not.toContain('COMPLETED');
    const detail = await risk.client.get(`${CAMPAIGNS}/${live.id}`).expect(200);
    expect(detail.body.data.viewer.access).toBe('reviewer');
    await risk.client.get(`${CAMPAIGNS}/${ended.id}`).expect(404);
  });

  it('needs a reason like every other admin decision', async () => {
    const c = await makeCampaign(h, owner, { status: 'ACTIVE' });
    const res = await risk.client
      .post(`${ADMIN}/${c.id}/suspend`, { expectedVersion: c.version })
      .expect(400);
    expect(res.body.error.details.fields.reason).toBeTruthy();
    expect(await auditCount(c.id)).toBe(0);
  });
});

// ───────────── Decision 3: reasons on admin actions (MS §38) ─────────────

describe('D-035 decision 3: every admin action requires a reason', () => {
  let reviewer: Actor;
  beforeAll(async () => {
    reviewer = await staff('platform_admin');
  }, 60_000);

  const setups = {
    approve: () => makeCampaign(h, owner, { status: 'PENDING_REVIEW', ruleVersion: false }),
    reject: () => makeCampaign(h, owner, { status: 'PENDING_REVIEW', ruleVersion: false }),
    suspend: () => makeCampaign(h, owner, { status: 'ACTIVE' }),
    reinstate: async () => {
      const s = await makeCampaign(h, owner, { status: 'SUSPENDED' });
      return h.db.campaign.update({
        where: { id: s.id },
        data: { statusBeforeSuspension: 'ACTIVE' },
      });
    },
  } as const;
  const actions = {
    approve: 'campaign.approved',
    reject: 'campaign.rejected',
    suspend: 'campaign.suspended',
    reinstate: 'campaign.reinstated',
  } as const;

  for (const decision of Object.keys(setups) as (keyof typeof setups)[]) {
    it(`${decision}: refuses a missing, empty, blank or oversized reason and changes nothing`, async () => {
      const c = await setups[decision]();
      const bodies: object[] = [
        { expectedVersion: c.version },
        { expectedVersion: c.version, reason: '' },
        { expectedVersion: c.version, reason: '   \n\t ' },
        { expectedVersion: c.version, reason: 'x'.repeat(1001) },
        { expectedVersion: c.version, reason: null },
      ];
      for (const body of bodies) {
        const res = await reviewer.client.post(`${ADMIN}/${c.id}/${decision}`, body);
        expect(res.status, JSON.stringify(body).slice(0, 60)).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_FAILED');
        expect(typeof res.body.error.details.fields.reason).toBe('string');
      }
      const row = await h.db.campaign.findUniqueOrThrow({ where: { id: c.id } });
      expect(row).toMatchObject({ status: c.status, version: c.version });
      expect(await auditCount(c.id)).toBe(0);
      expect(await h.db.outboxEvent.count({ where: { aggregateId: c.id } })).toBe(0);
    });

    it(`${decision}: records the trimmed reason with before and after state`, async () => {
      const c = await setups[decision]();
      const res = await reviewer.client.post(`${ADMIN}/${c.id}/${decision}`, {
        expectedVersion: c.version,
        reason: '  Checked against the policy  ',
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const logs = await h.db.auditLog.findMany({
        where: { entityId: c.id, action: actions[decision] },
      });
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        actorUserId: reviewer.userId,
        actorType: 'admin',
        before: { status: c.status, version: c.version },
        metadata: { reason: 'Checked against the policy' },
      });
      expect((logs[0]!.after as { status: string }).status).toBeTruthy();
      if (decision === 'approve' || decision === 'reject') {
        const row = await h.db.campaign.findUniqueOrThrow({ where: { id: c.id } });
        expect(row.reviewNote).toBe('Checked against the policy');
      }
    });
  }

  it('writes no success record for an invalid transition or a stale version', async () => {
    const live = await makeCampaign(h, owner, { status: 'ACTIVE' });
    const bad = await reviewer.client.post(`${ADMIN}/${live.id}/approve`, {
      expectedVersion: live.version,
      reason: 'Looks fine',
    });
    expect(bad.status).toBe(409);
    expect(bad.body.error.code).toBe('INVALID_CAMPAIGN_TRANSITION');
    const p = await makeCampaign(h, owner, { status: 'PENDING_REVIEW', ruleVersion: false });
    const stale = await reviewer.client.post(`${ADMIN}/${p.id}/approve`, {
      expectedVersion: p.version + 5,
      reason: 'Looks fine',
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('CAMPAIGN_VERSION_CONFLICT');
    expect(await auditCount(live.id)).toBe(0);
    expect(await auditCount(p.id)).toBe(0);
  });

  it('featured placements: create and remove need a reason; refused attempts change nothing', async () => {
    const live = await makeCampaign(h, owner, { status: 'ACTIVE' });
    const url = `${API}/admin/featured-placements`;
    for (const reason of [undefined, '', '   ']) {
      const res = await reviewer.client.post(url, {
        campaignId: live.id,
        ...(reason !== undefined ? { reason } : {}),
      });
      expect(res.status).toBe(400);
      expect(res.body.error.details.fields.reason).toBeTruthy();
    }
    expect(await h.db.featuredPlacement.count({ where: { campaignId: live.id } })).toBe(0);
    const created = await reviewer.client
      .post(url, { campaignId: live.id, reason: ' Editorial pick ' })
      .expect(201);
    const id = created.body.data.id as string;
    for (const body of [undefined, { reason: ' ' }]) {
      const res = await reviewer.client.del(`${url}/${id}`, body);
      expect(res.status).toBe(400);
      expect(res.body.error.details.fields.reason).toBeTruthy();
    }
    expect(
      (await h.db.featuredPlacement.findUniqueOrThrow({ where: { id } })).removedAt,
    ).toBeNull();
    await reviewer.client.del(`${url}/${id}`, { reason: 'Rotation ended' }).expect(200);
    const logs = await h.db.auditLog.findMany({
      where: { entityId: id },
      orderBy: { createdAt: 'asc' },
    });
    expect(logs.map((l) => [l.action, (l.metadata as { reason: string }).reason])).toEqual([
      ['featured_placement.created', 'Editorial pick'],
      ['featured_placement.removed', 'Rotation ended'],
    ]);
  });

  it('categories: create and update need a reason that is audited but never stored', async () => {
    const url = `${API}/admin/categories`;
    const slug = `d035-${uniq()}`;
    await reviewer.client.post(url, { slug, name: 'Decision Cat' }).expect(400);
    await reviewer.client.post(url, { slug, name: 'Decision Cat', reason: ' ' }).expect(400);
    expect(await h.db.campaignCategory.count({ where: { slug } })).toBe(0);
    const cat = await reviewer.client
      .post(url, { slug, name: 'Decision Cat', reason: 'Requested by brands' })
      .expect(201);
    expect(cat.body.data).not.toHaveProperty('reason');
    const id = cat.body.data.id as string;
    await reviewer.client.patch(`${url}/${id}`, { isActive: false }).expect(400);
    // A reason alone is not a change.
    await reviewer.client.patch(`${url}/${id}`, { reason: 'Nothing' }).expect(400);
    expect((await h.db.campaignCategory.findUniqueOrThrow({ where: { id } })).isActive).toBe(true);
    await reviewer.client.patch(`${url}/${id}`, { isActive: false, reason: 'Merged' }).expect(200);
    const logs = await h.db.auditLog.findMany({
      where: { entityId: id },
      orderBy: { createdAt: 'asc' },
    });
    expect(logs.map((l) => (l.metadata as { reason: string }).reason)).toEqual([
      'Requested by brands',
      'Merged',
    ]);
  });

  it('support tickets: staff status changes and assignment need a reason', async () => {
    // P-1 (D-037): ticket changes belong to support agents, not platform admins.
    const agent = await staff('support_agent');
    const fan = await creator(h);
    const t = await fan.client
      .post(
        `${API}/support/tickets`,
        { category: 'ACCOUNT', subject: 'Reason check', body: 'Please help with my account.' },
        idem(),
      )
      .expect(201);
    const id = t.body.data.id as string;
    const status = `${API}/admin/support/tickets/${id}/status`;
    const assign = `${API}/admin/support/tickets/${id}/assign`;
    await agent.client.post(status, { status: 'PENDING_USER', expectedVersion: 1 }).expect(400);
    await agent.client
      .post(status, { status: 'PENDING_USER', expectedVersion: 1, reason: '  ' })
      .expect(400);
    await agent.client.post(assign, { assigneeUserId: agent.userId }).expect(400);
    const row = await h.db.supportTicket.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'OPEN', version: 1, assigneeId: null });
    expect(await auditCount(id, 'support_ticket.status_changed')).toBe(0);
    expect(await auditCount(id, 'support_ticket.assigned')).toBe(0);
    await agent.client
      .post(status, { status: 'PENDING_USER', expectedVersion: 1, reason: 'Asked for proof' })
      .expect(200);
    await agent.client
      .post(assign, { assigneeUserId: agent.userId, reason: 'Taking this one' })
      .expect(200);
    const logs = await h.db.auditLog.findMany({
      where: {
        entityId: id,
        action: { in: ['support_ticket.status_changed', 'support_ticket.assigned'] },
      },
      orderBy: { createdAt: 'asc' },
    });
    expect(logs.map((l) => (l.metadata as { reason: string }).reason)).toEqual([
      'Asked for proof',
      'Taking this one',
    ]);
  });
});
