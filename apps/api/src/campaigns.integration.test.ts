/**
 * Campaign builder, lifecycle, admin review and simulated funding (MS §15, §16, §35, §38;
 * STATE_MACHINES §1; D-022, D-026, D-027). Real PostgreSQL via the shared harness.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { pino } from 'pino';
import { loadServerEnv } from '@clipx/config';
import { CAMPAIGN_STATUSES, SIMULATED_FUNDING_LABEL, type CampaignStatus } from '@clipx/contracts';
import { createApp } from './app';
import { MIN_BUDGET_SETTING } from './modules/campaigns/builder';
import { connect } from './modules/marketplace/testing';
import { PASSWORD, setupApi, type ApiHarness, type TestClient } from './test-helpers';

const BASE = '/api/v1/campaigns';
const ADMIN = '/api/v1/admin/campaigns';

let h: ApiHarness;
let orgA: string;
let orgB: string;
let owner: TestClient;
let brandAdmin: TestClient;
let analyst: TestClient;
let moderator: TestClient;
let creator: TestClient;
let ownerB: TestClient;
let reviewer: TestClient;
let anon: TestClient;

let keyN = 0;
const key = () => `campaign-test-key-${++keyN}`;
const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

interface Detail {
  id: string;
  slug: string;
  version: number;
  status: CampaignStatus;
  [k: string]: unknown;
}

async function addMember(orgId: string, email: string, role: string) {
  const r = await h.db.role.findUniqueOrThrow({ where: { key: role } });
  await h.db.organizationMember.create({
    data: { organizationId: orgId, userId: await h.userId(email), roleId: r.id },
  });
}

/** Log in on another app instance (e.g. with an env gate switched off). */
async function loginOn(app: ReturnType<typeof createApp>, email: string) {
  const agent = request.agent(app);
  const csrf = (await agent.get('/api/v1/auth/csrf').expect(200)).body.data.csrfToken as string;
  await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrf)
    .send({ email, password: PASSWORD })
    .expect(200);
  return {
    post: (url: string, body: object = {}, extra: Record<string, string> = {}) =>
      agent
        .post(url)
        .set({ 'X-CSRF-Token': csrf, ...extra })
        .send(body),
  };
}

const appWith = (env: Record<string, string>) =>
  createApp({
    env: loadServerEnv({ ...h.envSource, ...env }),
    db: h.db,
    logger: pino({ level: 'silent' }),
  });

const completePatch = () => ({
  shortDescription: 'Clip the best moments of our weekly podcast',
  description: 'Create short vertical clips from the episodes linked in the source material.',
  contentType: 'CLIPPING',
  rewardModel: 'CPM',
  rewardRules: { ratePerThousandViewsMinor: '10000', maximumPerSubmissionMinor: '100000' },
  platforms: ['YOUTUBE', 'INSTAGRAM'],
  requirements: { requiredHashtags: ['#ad'], minDurationSeconds: 15, maxDurationSeconds: 90 },
  requestedRewardBudgetMinor: '500000',
  endsAt: days(30),
  visibility: 'PUBLIC',
});

async function create(c: TestClient, title = 'Podcast Highlight Challenge', org = orgA) {
  const res = await c.post(BASE, { organizationId: org, title }, { 'Idempotency-Key': key() });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as Detail;
}

const patch = (c: TestClient, id: string, version: number, body: object) =>
  c.patch(`${BASE}/${id}`, body, { 'If-Match': String(version) });

async function ready(extra: object = {}, title?: string): Promise<Detail> {
  const d = await create(owner, title);
  const res = await patch(owner, d.id, d.version, { ...completePatch(), ...extra });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data;
}

const acceptances = {
  acceptContentRights: true,
  acceptCampaignPolicy: true,
  acceptCommercialTerms: true,
};
const submit = (c: TestClient, id: string, version: number) =>
  c.post(`${BASE}/${id}/submit-for-review`, { expectedVersion: version, ...acceptances });

async function pendingReview(extra: object = {}): Promise<Detail> {
  const d = await ready(extra);
  const s = await submit(owner, d.id, d.version);
  expect(s.status, JSON.stringify(s.body)).toBe(200);
  return s.body.data;
}

async function approved(extra: object = {}): Promise<Detail> {
  const p = await pendingReview(extra);
  const a = await reviewer.post(`${ADMIN}/${p.id}/approve`, {
    expectedVersion: p.version,
    reason: 'Meets the campaign policy',
  });
  expect(a.status, JSON.stringify(a.body)).toBe(200);
  return a.body.data;
}

async function funded(extra: object = {}): Promise<Detail> {
  const a = await approved(extra);
  const f = await owner.post(`${BASE}/${a.id}/sandbox-funding`, {}, { 'Idempotency-Key': key() });
  expect(f.status, JSON.stringify(f.body)).toBe(201);
  return a;
}

async function published(extra: object = {}): Promise<Detail> {
  const f = await funded(extra);
  const p = await owner.post(`${BASE}/${f.id}/publish`, { expectedVersion: f.version });
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  return p.body.data;
}

/** Stands in for the campaign-scheduling job (C7), which is tested in apps/worker. */
async function activate(id: string): Promise<number> {
  const c = await h.db.campaign.update({
    where: { id },
    data: { status: 'ACTIVE', version: { increment: 1 } },
  });
  return c.version;
}

beforeAll(async () => {
  h = await setupApi({ SANDBOX_FUNDING_ENABLED: 'true', ADMIN_APPROVALS_ENABLED: 'true' });
  await h.setFlag('sandbox.funding', true);
  owner = await h.registerVerifiedUser('owner@example.com', {
    intent: 'brand',
    organizationName: 'Masala Box',
  });
  ownerB = await h.registerVerifiedUser('owner-b@example.com', {
    intent: 'brand',
    organizationName: 'Other Brand',
  });
  orgA = (await owner.get('/api/v1/organizations').expect(200)).body.data[0].id;
  orgB = (await ownerB.get('/api/v1/organizations').expect(200)).body.data[0].id;
  brandAdmin = await h.registerVerifiedUser('brand-admin@example.com');
  analyst = await h.registerVerifiedUser('analyst@example.com');
  moderator = await h.registerVerifiedUser('moderator@example.com');
  creator = await h.registerVerifiedUser('creator@example.com');
  await addMember(orgA, 'brand-admin@example.com', 'brand_admin');
  await addMember(orgA, 'analyst@example.com', 'brand_analyst');
  await addMember(orgA, 'moderator@example.com', 'brand_moderator');
  reviewer = await h.registerVerifiedUser('reviewer@example.com');
  await h.grantPlatformRole('reviewer@example.com', 'platform_admin');
  await reviewer.post('/api/v1/auth/reauthenticate', { password: PASSWORD }).expect(200);
  anon = await h.client();
}, 240_000);

afterAll(async () => h?.close());

describe('create (POST /campaigns)', () => {
  it('requires an Idempotency-Key, replays safely and rejects a changed payload', async () => {
    const body = { organizationId: orgA, title: 'Replay Campaign' };
    await owner.post(BASE, body).expect(400);
    const first = await owner
      .post(BASE, body, { 'Idempotency-Key': 'create-replay-1' })
      .expect(201);
    expect(first.body.data).toMatchObject({ status: 'DRAFT', version: 1 });
    // F12: always `<base>-<8 random chars>`, whether or not the base is taken.
    expect(first.body.data.slug).toMatch(/^replay-campaign-[a-z2-9]{8}$/);
    const replay = await owner
      .post(BASE, body, { 'Idempotency-Key': 'create-replay-1' })
      .expect(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body.data.id).toBe(first.body.data.id);
    expect(await h.db.campaign.count({ where: { title: 'Replay Campaign' } })).toBe(1);
    const conflict = await owner
      .post(BASE, { ...body, title: 'Different' }, { 'Idempotency-Key': 'create-replay-1' })
      .expect(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    // Same title again: a different, still unique slug.
    const again = await create(owner, 'Replay Campaign');
    expect(again.slug).not.toBe(first.body.data.slug);
    expect(again.slug).toMatch(/^replay-campaign-[a-z2-9]{8}$/);
  });

  it('needs campaign:create in the organization (404 outside, 403 inside without it)', async () => {
    const body = { organizationId: orgA, title: 'Not allowed' };
    expect((await ownerB.post(BASE, body, { 'Idempotency-Key': key() })).status).toBe(404);
    expect((await creator.post(BASE, body, { 'Idempotency-Key': key() })).status).toBe(404);
    expect((await analyst.post(BASE, body, { 'Idempotency-Key': key() })).status).toBe(403);
    expect((await moderator.post(BASE, body, { 'Idempotency-Key': key() })).status).toBe(403);
    expect((await anon.post(BASE, body, { 'Idempotency-Key': key() })).status).toBe(401);
  });

  it('lets a delegated agency create in the client organization, but not fund it', async () => {
    const agency = await h.registerVerifiedUser('agency@example.com', {
      intent: 'agency',
      organizationName: 'Reel Agency',
    });
    const agencyOrg = (await agency.get('/api/v1/organizations').expect(200)).body.data[0].id;
    // An agency organization does not own campaigns itself.
    const own = await agency.post(
      BASE,
      { organizationId: agencyOrg, title: 'Agency owned' },
      { 'Idempotency-Key': key() },
    );
    expect(own.status).toBe(400);
    await h.db.agencyClient.create({
      data: { agencyOrgId: agencyOrg, clientOrgId: orgA, status: 'active' },
    });
    const c = await create(agency, 'Agency Managed Campaign');
    const res = await patch(agency, c.id, c.version, { requestedRewardBudgetMinor: '700000' });
    expect(res.status).toBe(200);
    expect(res.body.data.viewer.access).toBe('organization');
  });
});

describe('builder autosave and status (MS §15, D-027)', () => {
  it('reports the eight steps, saves with If-Match and persists every field', async () => {
    const d = await create(owner, 'Builder Campaign');
    const st = await owner.get(`${BASE}/${d.id}/builder-status`).expect(200);
    expect(st.body.data.steps.map((s: { step: string }) => s.step)).toEqual([
      'basics',
      'content_type',
      'reward_model',
      'requirements',
      'budget',
      'schedule',
      'visibility',
      'review',
    ]);
    expect(st.body.data.complete).toBe(false);
    const basics = st.body.data.steps[0];
    expect(basics.complete).toBe(false);
    expect(basics.errors.map((e: { field: string }) => e.field)).toEqual([
      'shortDescription',
      'description',
    ]);
    expect(st.body.data.steps[6]).toEqual({ step: 'visibility', complete: true, errors: [] });

    await owner.patch(`${BASE}/${d.id}`, { title: 'No version' }).expect(400);
    const stale = await patch(owner, d.id, d.version + 5, { title: 'Stale' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('CAMPAIGN_VERSION_CONFLICT');

    const saved = await patch(owner, d.id, d.version, completePatch());
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.headers.etag).toBe('"2"');
    expect(saved.body.data.version).toBe(2);
    expect(saved.body.data.builder.every((s: { complete: boolean }) => s.complete)).toBe(true);
    expect(saved.body.data.budget.requestedRewardBudgetMinor).toBe('500000');

    // Read back from PostgreSQL (acceptance criterion 4).
    const row = await h.db.campaign.findUniqueOrThrow({
      where: { id: d.id },
      include: { requirements: true, platforms: true },
    });
    expect(row.requestedRewardBudgetMinor).toBe(500000n);
    expect(row.rewardModel).toBe('CPM');
    expect(row.rewardRules).toEqual({
      ratePerThousandViewsMinor: '10000',
      maximumPerSubmissionMinor: '100000',
    });
    expect(row.platforms.map((p) => p.platform).sort()).toEqual(['INSTAGRAM', 'YOUTUBE']);
    expect(row.requirements).toMatchObject({
      requiredHashtags: ['#ad'],
      minDurationSeconds: 15,
      maxDurationSeconds: 90,
    });
    const resumed = await owner.get(`${BASE}/${d.id}`).expect(200);
    expect(resumed.body.data.requirements.requiredHashtags).toEqual(['#ad']);
    expect(resumed.body.data.platforms).toEqual(['INSTAGRAM', 'YOUTUBE']);
    const audits = await h.db.auditLog.count({
      where: { entityId: d.id, action: 'campaign.draft_saved' },
    });
    expect(audits).toBe(1);

    // Platforms are replaced, requirements are merged.
    const v3 = await patch(owner, d.id, 2, {
      platforms: ['YOUTUBE'],
      requirements: { requiredMentions: ['@masalabox'] },
    }).expect(200);
    expect(v3.body.data.platforms).toEqual(['YOUTUBE']);
    expect(v3.body.data.requirements).toMatchObject({
      requiredHashtags: ['#ad'],
      requiredMentions: ['@masalabox'],
    });
  });

  it('rejects mixed reward models and unsupported platforms, persisting nothing (BR-202)', async () => {
    const d = await ready();
    const before = await h.db.campaign.findUniqueOrThrow({ where: { id: d.id } });
    const mixed = await patch(owner, d.id, d.version, {
      title: 'Should not be saved',
      rewardRules: { ratePerThousandViewsMinor: '10000', amountPerPostMinor: '5000' },
    });
    expect(mixed.status).toBe(422);
    expect(mixed.body.error.code).toBe('INCOMPATIBLE_REWARD_SETTINGS');
    expect(mixed.body.error.details.unknownFields).toEqual(['amountPerPostMinor']);
    const otherModel = await patch(owner, d.id, d.version, {
      rewardModel: 'FIXED_PER_POST',
      rewardRules: { ratePerThousandViewsMinor: '10000' },
    });
    expect(otherModel.status).toBe(422);
    expect(otherModel.body.error.code).toBe('INCOMPATIBLE_REWARD_SETTINGS');
    const tiktok = await patch(owner, d.id, d.version, { platforms: ['YOUTUBE', 'TIKTOK'] });
    expect(tiktok.status).toBe(422);
    expect(tiktok.body.error.code).toBe('UNSUPPORTED_PLATFORM');
    const badDates = await patch(owner, d.id, d.version, { startsAt: days(40), endsAt: days(35) });
    expect(badDates.status).toBe(400);
    const after = await h.db.campaign.findUniqueOrThrow({
      where: { id: d.id },
      include: { platforms: true },
    });
    expect(after.version).toBe(before.version);
    expect(after.title).toBe(before.title);
    expect(after.rewardModel).toBe('CPM');
    expect(after.rewardRules).toEqual(before.rewardRules);
    expect(after.platforms).toHaveLength(2);

    // Changing the model clears the previous model's settings; rules need a model.
    const switched = await patch(owner, d.id, d.version, { rewardModel: 'FIXED_PER_POST' });
    expect(switched.status).toBe(200);
    expect(switched.body.data.rewardRules).toEqual({});
    expect(switched.body.data.builder[2].complete).toBe(false);
    const fresh = await create(owner, 'No model yet');
    const noModel = await patch(owner, fresh.id, fresh.version, {
      rewardRules: { amountPerPostMinor: '100' },
    });
    expect(noModel.status).toBe(422);
    expect(noModel.body.error.code).toBe('INCOMPATIBLE_REWARD_SETTINGS');
    // Status never changes through the generic PATCH.
    expect((await patch(owner, fresh.id, fresh.version, { status: 'ACTIVE' })).status).toBe(400);
  });

  it('enforces budget permission separately: analyst and moderator cannot edit', async () => {
    const d = await create(owner, 'Permission Campaign');
    const a1 = await patch(analyst, d.id, d.version, { requestedRewardBudgetMinor: '900000' });
    expect(a1.status).toBe(403);
    expect((await patch(analyst, d.id, d.version, { title: 'Analyst edit' })).status).toBe(403);
    expect((await patch(moderator, d.id, d.version, { title: 'Moderator edit' })).status).toBe(403);
    const read = await analyst.get(`${BASE}/${d.id}`).expect(200);
    expect(read.body.data.viewer.access).toBe('organization');
    expect(read.body.data.viewer.permissions).not.toContain('campaign:budget:update');
    await analyst.get(`${BASE}/${d.id}/builder-status`).expect(200);
    await analyst.get(`${BASE}/${d.id}/budget`).expect(200);
    const ok = await patch(brandAdmin, d.id, d.version, { requestedRewardBudgetMinor: '900000' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.budget.requestedRewardBudgetMinor).toBe('900000');
    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { entityId: d.id, action: 'campaign.draft_saved' },
    });
    expect(audit.before).toMatchObject({ requestedRewardBudgetMinor: null });
    expect(audit.after).toMatchObject({ requestedRewardBudgetMinor: '900000' });
  });

  it('soft-deletes drafts only', async () => {
    const d = await create(owner, 'Delete Me');
    await analyst.del(`${BASE}/${d.id}`).expect(403);
    await owner.del(`${BASE}/${d.id}`).expect(204);
    await owner.get(`${BASE}/${d.id}`).expect(404);
    expect(
      (await h.db.campaign.findUniqueOrThrow({ where: { id: d.id } })).deletedAt,
    ).not.toBeNull();
    const p = await pendingReview();
    const res = await owner.del(`${BASE}/${p.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_CAMPAIGN_TRANSITION');
  });
});

describe('visibility and tenant isolation', () => {
  it('hides drafts from creators, outsiders and guests (404, never 403)', async () => {
    const d = await create(owner, 'Isolated Draft');
    const urls = [
      `${BASE}/${d.id}`,
      `${BASE}/by-slug/${d.slug}`,
      `${BASE}/${d.id}/builder-status`,
      `${BASE}/${d.id}/rules`,
      `${BASE}/${d.id}/rule-versions`,
      `${BASE}/${d.id}/assets`,
      `${BASE}/${d.id}/budget`,
      `${BASE}/${d.id}/budget-history`,
      `${BASE}/${d.id}/analytics`,
      `${BASE}/${d.id}/pricing-estimate`,
      `${BASE}/${d.id}/creators`,
      `${BASE}/${d.id}/activity`,
      `${BASE}/${d.id}/export`,
    ];
    for (const c of [ownerB, creator]) {
      for (const url of urls) expect((await c.get(url)).status, url).toBe(404);
      expect((await patch(c, d.id, d.version, { title: 'Hijack' })).status).toBe(404);
      expect((await c.del(`${BASE}/${d.id}`)).status).toBe(404);
      for (const action of [
        'submit-for-review',
        'publish',
        'pause',
        'cancel',
        'end',
        'duplicate',
      ]) {
        const res = await c.post(
          `${BASE}/${d.id}/${action}`,
          { expectedVersion: d.version, ...(action === 'submit-for-review' ? acceptances : {}) },
          { 'Idempotency-Key': key() },
        );
        expect(res.status, action).toBe(404);
      }
      expect(
        (await c.post(`${BASE}/${d.id}/sandbox-funding`, {}, { 'Idempotency-Key': key() })).status,
      ).toBe(404);
    }
    expect((await anon.get(`${BASE}/${d.id}`)).status).toBe(404);
    expect((await anon.get(`${BASE}/by-slug/${d.slug}`)).status).toBe(404);
    expect((await anon.get(`${BASE}/${d.id}/assets`)).status).toBe(404);
    // Org B's own drafts are equally invisible to org A.
    const b = await create(ownerB, 'Org B Draft', orgB);
    expect((await owner.get(`${BASE}/${b.id}`)).status).toBe(404);
    expect((await owner.get(`${BASE}/${b.id}/export`)).status).toBe(404);
  });

  it('gives guests the public subset of an active campaign, money as strings, no invented numbers', async () => {
    const p = await published();
    await activate(p.id);
    const res = await anon.get(`${BASE}/by-slug/${p.slug}`).expect(200);
    const d = res.body.data;
    expect(d.viewer).toEqual({ access: 'public', isCreatorMember: false });
    for (const k of ['builder', 'reviewNote', 'organizationId', 'version', 'createdById']) {
      expect(d).not.toHaveProperty(k);
    }
    expect(d.budget).toEqual({
      currency: 'INR',
      requestedRewardBudgetMinor: '500000',
      funding: {
        status: 'simulated_funded',
        simulated: true,
        simulatedAmountMinor: '500000',
        currency: 'INR',
        recordedAt: expect.any(String),
        label: SIMULATED_FUNDING_LABEL,
      },
      committedMinor: null,
      rewardedMinor: null,
      remainingMinor: null,
      availability: 'available_with_tracking_phase_3',
      // D-035: guests always see the public budget; only organization roles can be restricted.
      restricted: false,
    });
    expect(d.stats).toEqual({
      activeCreators: 0,
      views: null,
      rewardedMinor: null,
      availability: 'available_with_tracking_phase_3',
    });
    expect(d.activeRuleVersion.versionNumber).toBe(1);
    const own = await owner.get(`${BASE}/${p.id}`).expect(200);
    expect(own.body.data.builder).toHaveLength(8);
    // Without the funding flag the gate is unfunded and nothing simulated is shown.
    await h.setFlag('sandbox.funding', false);
    const off = await anon.get(`${BASE}/${p.id}`).expect(200);
    expect(off.body.data.budget.funding).toEqual({ status: 'not_funded', simulated: false });
    await h.setFlag('sandbox.funding', true);
  });
});

describe('submit for review (C1, BR-207)', () => {
  it('requires all steps and the three acceptances, and records them', async () => {
    const incomplete = await create(owner, 'Incomplete Campaign');
    const r1 = await submit(owner, incomplete.id, incomplete.version);
    expect(r1.status).toBe(422);
    expect(r1.body.error.code).toBe('CAMPAIGN_INCOMPLETE');
    expect(r1.body.error.details.incompleteSteps).toContain('budget');
    expect(r1.body.error.details.steps).toHaveLength(8);

    const d = await ready();
    const missing = await owner.post(`${BASE}/${d.id}/submit-for-review`, {
      expectedVersion: d.version,
      acceptContentRights: true,
      acceptCampaignPolicy: true,
    });
    expect(missing.status).toBe(400);
    expect(await h.db.legalAcceptance.count({ where: { campaignId: d.id } })).toBe(0);
    await moderator
      .post(`${BASE}/${d.id}/submit-for-review`, { expectedVersion: d.version, ...acceptances })
      .expect(403);
    const ok = await submit(owner, d.id, d.version);
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ status: 'PENDING_REVIEW', version: d.version + 1 });
    const rows = await h.db.legalAcceptance.findMany({ where: { campaignId: d.id } });
    expect(rows.map((r) => r.documentKey).sort()).toEqual([
      'campaign_policy',
      'commercial_terms',
      'content_rights',
    ]);
    expect(rows.every((r) => r.context === 'campaign_submit' && r.organizationId === orgA)).toBe(
      true,
    );
    expect(rows[0]!.userId).toBe(await h.userId('owner@example.com'));
    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { entityId: d.id, action: 'campaign.submitted_for_review' },
    });
    expect(audit.metadata).toMatchObject({ from: 'DRAFT', to: 'PENDING_REVIEW' });
    expect(
      await h.db.outboxEvent.count({
        where: { aggregateId: d.id, topic: 'campaign.pending_review' },
      }),
    ).toBe(1);
  });

  it('enforces the minimum reward budget from platform_settings when configured (BR-205, criterion 16)', async () => {
    const budgetStep = async (id: string) =>
      (await owner.get(`${BASE}/${id}/builder-status`).expect(200)).body.data.steps.find(
        (s: { step: string }) => s.step === 'budget',
      );
    const d = await ready(); // requested budget 500000 paise
    expect((await budgetStep(d.id)).complete).toBe(true);
    const last = await h.db.platformSetting.aggregate({
      where: { key: MIN_BUDGET_SETTING },
      _max: { version: true },
    });
    const version = (last._max.version ?? 0) + 1;
    await h.db.platformSetting.create({
      data: {
        key: MIN_BUDGET_SETTING,
        version,
        value: { amountMinor: '600000' },
        isTestOnly: true,
        effectiveFrom: new Date(Date.now() - 1000),
        note: 'integration test minimum',
      },
    });
    try {
      const below = await budgetStep(d.id);
      expect(below.complete).toBe(false);
      expect(below.errors).toEqual([
        {
          field: 'requestedRewardBudgetMinor',
          message: expect.stringContaining('test-only minimum'),
        },
      ]);
      const refused = await submit(owner, d.id, d.version);
      expect(refused.status).toBe(422);
      expect(refused.body.error.code).toBe('CAMPAIGN_INCOMPLETE');
      // The review step stays incomplete while any other step is (builder step 8).
      expect(refused.body.error.details.incompleteSteps).toEqual(['budget', 'review']);
      expect((await h.db.campaign.findUniqueOrThrow({ where: { id: d.id } })).status).toBe('DRAFT');
      // Exactly the minimum passes.
      const raised = await patch(owner, d.id, d.version, { requestedRewardBudgetMinor: '600000' });
      expect(raised.status, JSON.stringify(raised.body)).toBe(200);
      expect((await budgetStep(d.id)).complete).toBe(true);
      await submit(owner, d.id, raised.body.data.version).expect(200);
    } finally {
      // platform_settings is append-only (a trigger blocks DELETE), so the test row cannot be
      // removed; a newer version without an amount means "not configured" again.
      await h.db.platformSetting.create({
        data: {
          key: MIN_BUDGET_SETTING,
          version: version + 1,
          value: { amountMinor: null },
          effectiveFrom: new Date(Date.now() - 1000),
          note: 'integration test: minimum removed',
        },
      });
    }
    const after = await ready();
    expect((await budgetStep(after.id)).complete).toBe(true);
  });
});

describe('admin review (C2-C4, C17, C18; D-026)', () => {
  it('lists the review queue for reviewers only', async () => {
    const p = await pendingReview();
    const q = await reviewer.get(`${ADMIN}?status=PENDING_REVIEW&limit=100`).expect(200);
    expect(q.body.data.map((c: { id: string }) => c.id)).toContain(p.id);
    await owner.get(ADMIN).expect(403);
    await reviewer.get(`${ADMIN}?status=DRAFT`).expect(400);
    // Reviewers see the full record, but never drafts.
    const full = await reviewer.get(`${BASE}/${p.id}`).expect(200);
    expect(full.body.data.viewer.access).toBe('reviewer');
    const draft = await create(owner, 'Reviewer cannot see');
    await reviewer.get(`${BASE}/${draft.id}`).expect(404);
    await reviewer
      .post(`${ADMIN}/${draft.id}/approve`, { expectedVersion: 1, reason: 'Checked' })
      .expect(404);
  });

  it('approves into FUNDING_REQUIRED when not funded, with audit, outbox and a notification', async () => {
    const p = await pendingReview();
    const a = await reviewer.post(`${ADMIN}/${p.id}/approve`, {
      expectedVersion: p.version,
      reason: 'Looks good',
    });
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    expect(a.body.data).toMatchObject({ status: 'FUNDING_REQUIRED', version: p.version + 2 });
    const audits = await h.db.auditLog.findMany({
      where: { entityId: p.id, action: { in: ['campaign.approved', 'campaign.funding_required'] } },
    });
    expect(audits.map((x) => x.action).sort()).toEqual([
      'campaign.approved',
      'campaign.funding_required',
    ]);
    const approval = audits.find((x) => x.action === 'campaign.approved')!;
    expect(approval.metadata).toMatchObject({
      from: 'PENDING_REVIEW',
      to: 'APPROVED',
      reason: 'Looks good',
    });
    expect(approval.actorType).toBe('admin');
    expect(audits.find((x) => x.action === 'campaign.funding_required')!.metadata).toMatchObject({
      from: 'APPROVED',
      to: 'FUNDING_REQUIRED',
    });
    const topics = (
      await h.db.outboxEvent.findMany({ where: { aggregateId: p.id }, select: { topic: true } })
    ).map((e) => e.topic);
    expect(topics).toEqual(
      expect.arrayContaining(['campaign.approved', 'campaign.funding_required']),
    );
    const n = await h.db.notification.findMany({
      where: { userId: await h.userId('owner@example.com'), type: 'campaign_review_decision' },
    });
    expect(n.some((x) => (x.data as { campaignId?: string }).campaignId === p.id)).toBe(true);
  });

  it('rejects with a required reason; editing a rejected campaign returns it to DRAFT (C20)', async () => {
    const p = await pendingReview();
    await reviewer.post(`${ADMIN}/${p.id}/reject`, { expectedVersion: p.version }).expect(400);
    const r = await reviewer
      .post(`${ADMIN}/${p.id}/reject`, { expectedVersion: p.version, reason: 'Missing disclosure' })
      .expect(200);
    expect(r.body.data).toMatchObject({ status: 'REJECTED', reviewNote: 'Missing disclosure' });
    const own = await owner.get(`${BASE}/${p.id}`).expect(200);
    expect(own.body.data.reviewNote).toBe('Missing disclosure');
    const edited = await patch(owner, p.id, r.body.data.version, {
      requirements: { disclosureRequirements: 'Use #ad in the caption' },
    });
    expect(edited.status).toBe(200);
    expect(edited.body.data.status).toBe('DRAFT');
    expect(
      await h.db.auditLog.count({
        where: { entityId: p.id, action: 'campaign.returned_to_draft' },
      }),
    ).toBe(1);
    const again = await submit(owner, p.id, edited.body.data.version);
    expect(again.status).toBe(200);
  });

  it('suspends with the previous state stored and reinstates to it', async () => {
    const p = await published();
    const v = await activate(p.id);
    await reviewer.post(`${ADMIN}/${p.id}/suspend`, { expectedVersion: v }).expect(400);
    const s = await reviewer
      .post(`${ADMIN}/${p.id}/suspend`, { expectedVersion: v, reason: 'Investigating reports' })
      .expect(200);
    expect(s.body.data).toMatchObject({ status: 'SUSPENDED', statusBeforeSuspension: 'ACTIVE' });
    await owner
      .post(`${BASE}/${p.id}/resume`, { expectedVersion: s.body.data.version })
      .expect(409);
    const back = await reviewer
      .post(`${ADMIN}/${p.id}/reinstate`, {
        expectedVersion: s.body.data.version,
        reason: 'Resolved',
      })
      .expect(200);
    expect(back.body.data).toMatchObject({ status: 'ACTIVE', statusBeforeSuspension: null });
    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { entityId: p.id, action: 'campaign.reinstated' },
    });
    expect(audit.metadata).toMatchObject({ from: 'SUSPENDED', to: 'ACTIVE', reason: 'Resolved' });
  });

  it('requires recent re-authentication and refuses reviewers from the campaign organization', async () => {
    const p = await pendingReview();
    const stale = await h.registerVerifiedUser('reviewer-stale@example.com');
    await h.grantPlatformRole('reviewer-stale@example.com', 'platform_admin');
    const r1 = await stale.post(`${ADMIN}/${p.id}/approve`, {
      expectedVersion: p.version,
      reason: 'Checked',
    });
    expect(r1.status).toBe(403);
    expect(r1.body.error.code).toBe('REAUTHENTICATION_REQUIRED');

    const insider = await h.registerVerifiedUser('reviewer-insider@example.com');
    await h.grantPlatformRole('reviewer-insider@example.com', 'platform_admin');
    await addMember(orgA, 'reviewer-insider@example.com', 'brand_member');
    await insider.post('/api/v1/auth/reauthenticate', { password: PASSWORD }).expect(200);
    const r2 = await insider.post(`${ADMIN}/${p.id}/approve`, {
      expectedVersion: p.version,
      reason: 'Checked',
    });
    expect(r2.status).toBe(403);
    expect(r2.body.error.code).toBe('PERMISSION_DENIED');
    expect(r2.body.error.details.reason).toBe('reviewer_is_org_member');

    await owner
      .post(`${ADMIN}/${p.id}/approve`, { expectedVersion: p.version, reason: 'Checked' })
      .expect(403);
    expect((await h.db.campaign.findUniqueOrThrow({ where: { id: p.id } })).status).toBe(
      'PENDING_REVIEW',
    );
  });

  it('answers FEATURE_DISABLED for every admin mutation when ADMIN_APPROVALS_ENABLED is off', async () => {
    const p = await pendingReview();
    const off = await loginOn(
      appWith({ ADMIN_APPROVALS_ENABLED: 'false' }),
      'reviewer@example.com',
    );
    for (const d of ['approve', 'reject', 'suspend', 'reinstate']) {
      const res = await off.post(`${ADMIN}/${p.id}/${d}`, {
        expectedVersion: p.version,
        reason: 'x',
      });
      expect(res.status, d).toBe(403);
      expect(res.body.error.code).toBe('FEATURE_DISABLED');
    }
    expect((await h.db.campaign.findUniqueOrThrow({ where: { id: p.id } })).status).toBe(
      'PENDING_REVIEW',
    );
  });
});

describe('simulated funding (D-022) and publish (C5/C6, BR-208)', () => {
  it('refuses to publish without funding', async () => {
    const a = await approved();
    const res = await owner.post(`${BASE}/${a.id}/publish`, { expectedVersion: a.version });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CAMPAIGN_NOT_FUNDED');
    expect(await h.db.campaignRuleVersion.count({ where: { campaignId: a.id } })).toBe(0);
  });

  it('records labelled simulated funding with an Idempotency-Key, owner/admin only', async () => {
    const a = await approved();
    const url = `${BASE}/${a.id}/sandbox-funding`;
    await owner.post(url, {}).expect(400);
    expect((await analyst.post(url, {}, { 'Idempotency-Key': key() })).status).toBe(403);
    expect((await moderator.post(url, {}, { 'Idempotency-Key': key() })).status).toBe(403);
    const first = await owner.post(url, {}, { 'Idempotency-Key': 'sandbox-fund-1' }).expect(201);
    expect(first.body.data).toMatchObject({
      campaignId: a.id,
      simulatedRewardBudgetMinor: '500000',
      currency: 'INR',
      simulated: true,
      appEnv: 'test',
      label: SIMULATED_FUNDING_LABEL,
    });
    const replay = await owner.post(url, {}, { 'Idempotency-Key': 'sandbox-fund-1' }).expect(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body.data.id).toBe(first.body.data.id);
    expect(await h.db.sandboxFundingRecord.count({ where: { campaignId: a.id } })).toBe(1);
    const other = await approved();
    const conflict = await owner.post(
      `${BASE}/${other.id}/sandbox-funding`,
      {},
      { 'Idempotency-Key': 'sandbox-fund-1' },
    );
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { entityId: a.id, action: 'campaign.sandbox_funding_recorded' },
    });
    expect(audit.metadata).toMatchObject({ simulated: true, simulatedRewardBudgetMinor: '500000' });
    // Only before publishing.
    const draft = await create(owner, 'Unapproved');
    const early = await owner.post(
      `${BASE}/${draft.id}/sandbox-funding`,
      {},
      { 'Idempotency-Key': key() },
    );
    expect(early.status).toBe(409);
    const budget = await owner.get(`${BASE}/${a.id}/budget`).expect(200);
    expect(budget.body.data.funding).toMatchObject({
      status: 'simulated_funded',
      simulated: true,
      label: SIMULATED_FUNDING_LABEL,
    });
  });

  it('does not exist (404) when the env gate or the flag is off', async () => {
    const a = await approved();
    const url = `${BASE}/${a.id}/sandbox-funding`;
    await h.setFlag('sandbox.funding', false);
    expect((await owner.post(url, {}, { 'Idempotency-Key': key() })).status).toBe(404);
    await h.setFlag('sandbox.funding', true);
    const off = await loginOn(appWith({ SANDBOX_FUNDING_ENABLED: 'false' }), 'owner@example.com');
    expect((await off.post(url, {}, { 'Idempotency-Key': key() })).status).toBe(404);
    // And with the gate off, publish sees no funding.
    await owner.post(url, {}, { 'Idempotency-Key': key() }).expect(201);
    const pub = await off.post(`${BASE}/${a.id}/publish`, { expectedVersion: a.version });
    expect(pub.status).toBe(422);
    expect(pub.body.error.code).toBe('CAMPAIGN_NOT_FUNDED');
    expect(await h.db.sandboxFundingRecord.count({ where: { campaignId: a.id } })).toBe(1);
  });

  it('publishes into SCHEDULED with an immutable rule version; schedule needs a future start', async () => {
    const f = await funded();
    const sched = await owner.post(`${BASE}/${f.id}/schedule`, { expectedVersion: f.version });
    expect(sched.status).toBe(400);
    const p = await owner
      .post(`${BASE}/${f.id}/publish`, { expectedVersion: f.version })
      .expect(200);
    expect(p.body.data.status).toBe('SCHEDULED');
    expect(new Date(p.body.data.schedule.startsAt).getTime()).toBeLessThanOrEqual(Date.now());
    const row = await h.db.campaign.findUniqueOrThrow({ where: { id: f.id } });
    const versions = await h.db.campaignRuleVersion.findMany({ where: { campaignId: f.id } });
    expect(versions).toHaveLength(1);
    expect(row.activeRuleVersionId).toBe(versions[0]!.id);
    expect(versions[0]!.versionNumber).toBe(1);
    expect(versions[0]!.snapshot).toMatchObject({
      rewardModel: 'CPM',
      rewardRules: { ratePerThousandViewsMinor: '10000' },
      platforms: ['INSTAGRAM', 'YOUTUBE'],
      budget: { requestedRewardBudgetMinor: '500000', currency: 'INR' },
      requirements: { requiredHashtags: ['#ad'] },
    });
    await expect(
      h.db.campaignRuleVersion.update({ where: { id: versions[0]!.id }, data: { snapshot: {} } }),
    ).rejects.toThrow(/append-only/);
    const rules = await owner.get(`${BASE}/${f.id}/rules`).expect(200);
    expect(rules.body.data).toMatchObject({ versionNumber: 1, rewardModel: 'CPM' });
    const history = await owner.get(`${BASE}/${f.id}/rule-versions`).expect(200);
    expect(history.body.data).toHaveLength(1);
    // Not public before activation; public (without author) after.
    await anon.get(`${BASE}/${f.id}/rules`).expect(404);
    await activate(f.id);
    const pub = await anon.get(`${BASE}/${f.id}/rules`).expect(200);
    expect(pub.body.data).not.toHaveProperty('createdById');
    await anon.get(`${BASE}/${f.id}/rule-versions`).expect(401);

    const later = await funded({ startsAt: days(2) });
    const s2 = await owner
      .post(`${BASE}/${later.id}/schedule`, { expectedVersion: later.version })
      .expect(200);
    expect(s2.body.data).toMatchObject({ status: 'SCHEDULED' });
    expect(s2.body.data.schedule.startsAt).toBe(
      (await h.db.campaign.findUniqueOrThrow({ where: { id: later.id } })).startsAt!.toISOString(),
    );
  });
});

describe('lifecycle actions', () => {
  it('pause, resume, close, end (gated), cancel and archive with notifications and versions', async () => {
    const p = await published();
    let v = await activate(p.id);
    const member = await h.userId('creator@example.com');
    await h.db.campaignMember.create({
      data: { campaignId: p.id, creatorId: member, joinedVia: 'OPEN_JOIN' },
    });
    await moderator.post(`${BASE}/${p.id}/pause`, { expectedVersion: v }).expect(403);
    const stale = await owner.post(`${BASE}/${p.id}/pause`, { expectedVersion: v - 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('CAMPAIGN_VERSION_CONFLICT');
    const paused = await owner
      .post(
        `${BASE}/${p.id}/pause`,
        { expectedVersion: v },
        { 'Idempotency-Key': 'pause-key-0001' },
      )
      .expect(200);
    expect(paused.body.data.status).toBe('PAUSED');
    const replay = await owner
      .post(
        `${BASE}/${p.id}/pause`,
        { expectedVersion: v },
        { 'Idempotency-Key': 'pause-key-0001' },
      )
      .expect(200);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(
      await h.db.auditLog.count({ where: { entityId: p.id, action: 'campaign.paused' } }),
    ).toBe(1);
    const n1 = await h.db.notification.findMany({
      where: { userId: member, type: 'campaign_paused' },
    });
    expect(n1).toHaveLength(1);
    v = paused.body.data.version;
    const resumed = await brandAdmin
      .post(`${BASE}/${p.id}/resume`, { expectedVersion: v })
      .expect(200);
    expect(resumed.body.data.status).toBe('ACTIVE');
    v = resumed.body.data.version;
    const closed = await owner
      .post(`${BASE}/${p.id}/close-submissions`, { expectedVersion: v, reason: 'Enough clips' })
      .expect(200);
    expect(closed.body.data.status).toBe('SUBMISSIONS_CLOSED');
    expect(
      await h.db.notification.count({ where: { userId: member, type: 'campaign_ending' } }),
    ).toBe(1);
    const end = await owner.post(`${BASE}/${p.id}/end`, {
      expectedVersion: closed.body.data.version,
    });
    expect(end.status).toBe(403);
    expect(end.body.error.code).toBe('FEATURE_DISABLED');
    const cancelled = await owner
      .post(`${BASE}/${p.id}/cancel`, { expectedVersion: closed.body.data.version })
      .expect(200);
    expect(cancelled.body.data.status).toBe('CANCELLED');
    const archived = await owner
      .post(`${BASE}/${p.id}/archive`, { expectedVersion: cancelled.body.data.version })
      .expect(200);
    expect(archived.body.data.status).toBe('ARCHIVED');
    const topics = (
      await h.db.outboxEvent.findMany({
        where: { aggregateId: p.id, topic: { startsWith: 'campaign.' } },
        orderBy: { createdAt: 'asc' },
        select: { topic: true },
      })
    ).map((e) => e.topic);
    expect(topics.slice(-5)).toEqual([
      'campaign.paused',
      'campaign.active',
      'campaign.submissions_closed',
      'campaign.cancelled',
      'campaign.archived',
    ]);
    const activity = await owner.get(`${BASE}/${p.id}/activity?limit=100`).expect(200);
    expect(activity.body.data[0].action).toBe('campaign.archived');
    for (const a of activity.body.data) {
      expect(a).not.toHaveProperty('ipAddress');
      expect(a).not.toHaveProperty('userAgent');
    }
  });

  it('lets exactly one of two concurrent transitions with the same version win', async () => {
    const p = await published();
    const v = await activate(p.id);
    const [a, b] = await Promise.all([
      owner.post(`${BASE}/${p.id}/pause`, { expectedVersion: v }),
      brandAdmin.post(`${BASE}/${p.id}/close-submissions`, { expectedVersion: v }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const loser = a.status === 409 ? a : b;
    expect(loser.body.error.code).toBe('CAMPAIGN_VERSION_CONFLICT');
    const row = await h.db.campaign.findUniqueOrThrow({ where: { id: p.id } });
    expect(row.version).toBe(v + 1);
    expect(
      await h.db.auditLog.count({
        where: {
          entityId: p.id,
          action: { in: ['campaign.paused', 'campaign.submissions_closed'] },
        },
      }),
    ).toBe(1);
  });

  it('duplicates into a new draft with an Idempotency-Key', async () => {
    const p = await published();
    const url = `${BASE}/${p.id}/duplicate`;
    await owner.post(url, {}).expect(400);
    const copy = await owner.post(url, {}, { 'Idempotency-Key': 'duplicate-key-0001' }).expect(201);
    expect(copy.body.data).toMatchObject({
      status: 'DRAFT',
      version: 1,
      title: 'Copy of Podcast Highlight Challenge',
      rewardModel: 'CPM',
      platforms: ['INSTAGRAM', 'YOUTUBE'],
      activeRuleVersion: null,
    });
    expect(copy.body.data.id).not.toBe(p.id);
    expect(copy.body.data.budget.requestedRewardBudgetMinor).toBe('500000');
    expect(copy.body.data.schedule.endsAt).toBeNull();
    expect(copy.body.data.requirements.requiredHashtags).toEqual(['#ad']);
    const replay = await owner
      .post(url, {}, { 'Idempotency-Key': 'duplicate-key-0001' })
      .expect(201);
    expect(replay.body.data.id).toBe(copy.body.data.id);
    const other = await create(owner, 'Another');
    const conflict = await owner.post(
      `${BASE}/${other.id}/duplicate`,
      {},
      { 'Idempotency-Key': 'duplicate-key-0001' },
    );
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    await analyst.post(url, {}, { 'Idempotency-Key': key() }).expect(403);
  });
});

describe('rule versions (criterion 14)', () => {
  it('a member keeps the rule version they joined under after a later publish creates v2', async () => {
    const p = await published();
    const v1 = (await h.db.campaign.findUniqueOrThrow({ where: { id: p.id } }))
      .activeRuleVersionId!;
    expect(v1).toBeTruthy();
    // Joining needs ACTIVE, and no transition leads from ACTIVE back to a publishable state
    // (STATE_MACHINES §1; the status trigger refuses the old reset), so the member who joined
    // under v1 is inserted while the campaign is SCHEDULED.
    const email = 'rule-member@example.com';
    await h.registerVerifiedUser(email);
    const memberId = await h.userId(email);
    await h.db.campaignMember.create({
      data: {
        campaignId: p.id,
        creatorId: memberId,
        joinedVia: 'OPEN_JOIN',
        acceptedRuleVersionId: v1,
      },
    });

    // C22 stand-in (an asset change after approval; uploads are off in this file), then the
    // API re-approval and publish, which creates version 2.
    const back = await h.db.campaign.update({
      where: { id: p.id },
      data: { status: 'PENDING_REVIEW', version: { increment: 1 } },
    });
    const reapproved = await reviewer.post(`${ADMIN}/${p.id}/approve`, {
      expectedVersion: back.version,
      reason: 'Still meets the campaign policy',
    });
    expect(reapproved.status, JSON.stringify(reapproved.body)).toBe(200);
    expect(reapproved.body.data.status).toBe('APPROVED');
    const again = await owner.post(`${BASE}/${p.id}/publish`, {
      expectedVersion: reapproved.body.data.version,
    });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.data.activeRuleVersion.versionNumber).toBe(2);

    const versions = await h.db.campaignRuleVersion.findMany({
      where: { campaignId: p.id },
      orderBy: { versionNumber: 'asc' },
    });
    expect(versions.map((v) => v.versionNumber)).toEqual([1, 2]);
    expect(versions[0]!.id).toBe(v1);
    const row = await h.db.campaign.findUniqueOrThrow({ where: { id: p.id } });
    expect(row.activeRuleVersionId).toBe(versions[1]!.id);

    // Join through the API on an instance with the simulated connection gate on (D-023): a
    // creator joining now accepts the active version, v2.
    await activate(p.id);
    const joinerEmail = 'rule-joiner@example.com';
    await h.registerVerifiedUser(joinerEmail);
    const joinerId = await h.userId(joinerEmail);
    await connect(h, joinerId, 'YOUTUBE');
    await h.setFlag('sandbox.platform_connections', true);
    try {
      const joiner = await loginOn(
        appWith({ SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'true' }),
        joinerEmail,
      );
      const joined = await joiner.post(`${BASE}/${p.id}/join`, {});
      expect(joined.status, JSON.stringify(joined.body)).toBe(201);
      expect(joined.body.data.acceptedRuleVersionId).toBe(versions[1]!.id);
    } finally {
      await h.setFlag('sandbox.platform_connections', false);
    }

    const m = await h.db.campaignMember.findUniqueOrThrow({
      where: { campaignId_creatorId: { campaignId: p.id, creatorId: memberId } },
    });
    expect(m.acceptedRuleVersionId).toBe(v1);
    const creators = await owner.get(`${BASE}/${p.id}/creators`).expect(200);
    expect(creators.body.data).toHaveLength(2);
    expect(creators.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ creatorId: memberId, acceptedRuleVersionNumber: 1 }),
        expect.objectContaining({ creatorId: joinerId, acceptedRuleVersionNumber: 2 }),
      ]),
    );
    const rules = await owner.get(`${BASE}/${p.id}/rules`).expect(200);
    expect(rules.body.data.versionNumber).toBe(2);
  });
});

describe('idempotent cancel (criterion 19)', () => {
  it('replays the stored result for the same key + payload; a different payload is 409', async () => {
    const d = await create(owner, 'Cancel Replay');
    const url = `${BASE}/${d.id}/cancel`;
    const body = { expectedVersion: d.version, reason: 'Plans changed' };
    const k = { 'Idempotency-Key': 'cancel-replay-0001' };
    const first = await owner.post(url, body, k).expect(200);
    expect(first.body.data).toMatchObject({ status: 'CANCELLED', version: d.version + 1 });
    const replay = await owner.post(url, body, k).expect(200);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body.data).toEqual(first.body.data);
    const changed = await owner.post(url, { ...body, reason: 'Another reason' }, k).expect(409);
    expect(changed.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    // The same key on another campaign's cancel is a different payload as well.
    const other = await create(owner, 'Cancel Replay Other');
    const cross = await owner
      .post(`${BASE}/${other.id}/cancel`, { expectedVersion: other.version, reason: 'x' }, k)
      .expect(409);
    expect(cross.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect((await h.db.campaign.findUniqueOrThrow({ where: { id: other.id } })).status).toBe(
      'DRAFT',
    );
    expect(
      await h.db.auditLog.count({ where: { entityId: d.id, action: 'campaign.cancelled' } }),
    ).toBe(1);
    expect(
      await h.db.outboxEvent.count({ where: { aggregateId: d.id, topic: 'campaign.cancelled' } }),
    ).toBe(1);
  });
});

describe('audit trail (criterion 20)', () => {
  async function expectAudit(
    entityId: string,
    action: string,
    res: { headers: Record<string, string> },
    expected: object,
  ) {
    const rows = await h.db.auditLog.findMany({ where: { entityId, action } });
    expect(rows, action).toHaveLength(1);
    expect(rows[0], action).toMatchObject(expected);
    expect(rows[0]!.requestId, action).toBeTruthy();
    expect(rows[0]!.requestId, action).toBe(res.headers['x-request-id']);
  }

  it('records actor, from/to, reason and the request id for create, resume, suspend and cancel', async () => {
    const ownerId = await h.userId('owner@example.com');
    const reviewerId = await h.userId('reviewer@example.com');
    const created = await owner
      .post(BASE, { organizationId: orgA, title: 'Audited Draft' }, { 'Idempotency-Key': key() })
      .expect(201);
    await expectAudit(created.body.data.id, 'campaign.created', created, {
      actorUserId: ownerId,
      actorType: 'user',
      organizationId: orgA,
    });

    const p = await published();
    const v = await activate(p.id);
    const paused = await owner.post(`${BASE}/${p.id}/pause`, { expectedVersion: v }).expect(200);
    await expectAudit(p.id, 'campaign.paused', paused, {
      metadata: { from: 'ACTIVE', to: 'PAUSED' },
    });
    const resumed = await owner
      .post(`${BASE}/${p.id}/resume`, {
        expectedVersion: paused.body.data.version,
        reason: 'Back on',
      })
      .expect(200);
    await expectAudit(p.id, 'campaign.resumed', resumed, {
      actorUserId: ownerId,
      actorType: 'user',
      organizationId: orgA,
      before: { status: 'PAUSED', version: paused.body.data.version },
      after: { status: 'ACTIVE', version: resumed.body.data.version },
      metadata: { from: 'PAUSED', to: 'ACTIVE', reason: 'Back on' },
    });

    const suspended = await reviewer
      .post(`${ADMIN}/${p.id}/suspend`, {
        expectedVersion: resumed.body.data.version,
        reason: 'Spot check',
      })
      .expect(200);
    await expectAudit(p.id, 'campaign.suspended', suspended, {
      actorUserId: reviewerId,
      actorType: 'admin',
      organizationId: orgA,
      before: { status: 'ACTIVE' },
      after: { status: 'SUSPENDED' },
      metadata: { from: 'ACTIVE', to: 'SUSPENDED', reason: 'Spot check' },
    });
    const reinstated = await reviewer
      .post(`${ADMIN}/${p.id}/reinstate`, {
        expectedVersion: suspended.body.data.version,
        reason: 'Fine',
      })
      .expect(200);
    await expectAudit(p.id, 'campaign.reinstated', reinstated, { actorUserId: reviewerId });

    const cancelled = await owner
      .post(`${BASE}/${p.id}/cancel`, {
        expectedVersion: reinstated.body.data.version,
        reason: 'Budget moved',
      })
      .expect(200);
    await expectAudit(p.id, 'campaign.cancelled', cancelled, {
      actorUserId: ownerId,
      actorType: 'user',
      before: { status: 'ACTIVE' },
      after: { status: 'CANCELLED' },
      metadata: { from: 'ACTIVE', to: 'CANCELLED', reason: 'Budget moved' },
    });
  });
});

describe('transition table (acceptance criterion 10)', () => {
  const ALL = CAMPAIGN_STATUSES as readonly CampaignStatus[];
  const BRAND: { path: string; from: CampaignStatus[]; to: CampaignStatus }[] = [
    { path: 'pause', from: ['ACTIVE'], to: 'PAUSED' },
    { path: 'resume', from: ['PAUSED'], to: 'ACTIVE' },
    { path: 'close-submissions', from: ['ACTIVE', 'PAUSED'], to: 'SUBMISSIONS_CLOSED' },
    {
      path: 'cancel',
      from: [
        'DRAFT',
        'PENDING_REVIEW',
        'APPROVED',
        'FUNDING_REQUIRED',
        'SCHEDULED',
        'ACTIVE',
        'PAUSED',
        'SUBMISSIONS_CLOSED',
      ],
      to: 'CANCELLED',
    },
    { path: 'archive', from: ['COMPLETED', 'CANCELLED', 'REJECTED'], to: 'ARCHIVED' },
    { path: 'publish', from: ['APPROVED', 'FUNDING_REQUIRED'], to: 'SCHEDULED' },
    { path: 'schedule', from: ['APPROVED', 'FUNDING_REQUIRED'], to: 'SCHEDULED' },
    { path: 'submit-for-review', from: ['DRAFT'], to: 'PENDING_REVIEW' },
  ];
  const ADMIN_ACTIONS: { path: string; from: CampaignStatus[]; to: CampaignStatus }[] = [
    // Funded campaign: approval stays APPROVED (no C4).
    { path: 'approve', from: ['PENDING_REVIEW'], to: 'APPROVED' },
    { path: 'reject', from: ['PENDING_REVIEW'], to: 'REJECTED' },
    {
      path: 'suspend',
      from: [
        'PENDING_REVIEW',
        'APPROVED',
        'FUNDING_REQUIRED',
        'SCHEDULED',
        'ACTIVE',
        'PAUSED',
        'SUBMISSIONS_CLOSED',
        'SETTLING',
      ],
      to: 'SUSPENDED',
    },
    { path: 'reinstate', from: ['SUSPENDED'], to: 'PAUSED' },
  ];

  let templateId: string;
  let copies = 0;
  beforeAll(async () => {
    templateId = (await published()).id;
  });

  /**
   * A copy of the complete, funded, published template campaign, created directly in `status`
   * (the status trigger refuses resetting one row through arbitrary states), with its own
   * frozen rule version 1 and simulated funding record, as the template has.
   */
  async function inState(status: CampaignStatus, startsAt: Date | null) {
    const t = await h.db.campaign.findUniqueOrThrow({
      where: { id: templateId },
      omit: { id: true, slug: true, activeRuleVersionId: true, createdAt: true, updatedAt: true },
      include: {
        platforms: { select: { platform: true } },
        requirements: { omit: { campaignId: true, updatedAt: true } },
        activeRuleVersion: true,
        sandboxFunding: true,
      },
    });
    const { platforms, requirements, activeRuleVersion, sandboxFunding, rewardRules, ...fields } =
      t;
    const c = await h.db.campaign.create({
      data: {
        ...fields,
        rewardRules: rewardRules as object,
        slug: `transition-table-${++copies}`,
        status,
        startsAt,
        statusBeforeSuspension: status === 'SUSPENDED' ? 'PAUSED' : null,
        version: 1,
        platforms: { create: platforms },
        ...(requirements ? { requirements: { create: requirements } } : {}),
      },
    });
    const rv = activeRuleVersion!;
    const v1 = await h.db.campaignRuleVersion.create({
      data: {
        campaignId: c.id,
        versionNumber: 1,
        rewardModel: rv.rewardModel,
        contentType: rv.contentType,
        visibility: rv.visibility,
        snapshot: rv.snapshot as object,
        createdById: rv.createdById,
      },
    });
    await h.db.campaign.update({ where: { id: c.id }, data: { activeRuleVersionId: v1.id } });
    const [funding] = sandboxFunding;
    await h.db.sandboxFundingRecord.create({
      data: {
        campaignId: c.id,
        simulatedRewardBudgetMinor: funding!.simulatedRewardBudgetMinor,
        appEnv: funding!.appEnv,
        createdById: funding!.createdById,
      },
    });
    return { id: c.id, version: c.version };
  }

  it('allows exactly the listed brand transitions; everything else is 409', async () => {
    const froze: string[] = [];
    for (const t of BRAND) {
      for (const s of ALL) {
        const startsAt = t.path === 'schedule' ? new Date(Date.now() + 86_400_000) : null;
        const { id, version: v } = await inState(s, startsAt);
        const res = await owner.post(`${BASE}/${id}/${t.path}`, {
          expectedVersion: v,
          ...(t.path === 'submit-for-review' ? acceptances : {}),
        });
        if (t.from.includes(s)) {
          expect(res.status, `${t.path} from ${s}: ${JSON.stringify(res.body)}`).toBe(200);
          expect(res.body.data.status).toBe(t.to);
          expect(res.body.data.version).toBe(v + 1);
          if (t.path === 'publish' || t.path === 'schedule') froze.push(id);
        } else {
          expect(res.status, `${t.path} from ${s}`).toBe(409);
          expect(res.body.error.code).toBe('INVALID_CAMPAIGN_TRANSITION');
        }
      }
    }
    // Every successful publish/schedule froze a new rule version n+1 (each copy has v1).
    expect(froze).toHaveLength(4);
    for (const id of froze) {
      const versions = await h.db.campaignRuleVersion.findMany({
        where: { campaignId: id },
        orderBy: { versionNumber: 'asc' },
      });
      expect(versions.map((x) => x.versionNumber)).toEqual([1, 2]);
      const row = await h.db.campaign.findUniqueOrThrow({ where: { id } });
      expect(row.activeRuleVersionId).toBe(versions[1]!.id);
    }
  });

  it('allows exactly the listed admin transitions (drafts are invisible: 404)', async () => {
    for (const t of ADMIN_ACTIONS) {
      for (const s of ALL) {
        const { id, version: v } = await inState(s, null);
        const res = await reviewer.post(`${ADMIN}/${id}/${t.path}`, {
          expectedVersion: v,
          reason: 'Transition table test',
        });
        if (s === 'DRAFT') {
          expect(res.status, `${t.path} from DRAFT`).toBe(404);
        } else if (t.from.includes(s)) {
          expect(res.status, `${t.path} from ${s}: ${JSON.stringify(res.body)}`).toBe(200);
          expect(res.body.data.status).toBe(t.to);
        } else {
          expect(res.status, `${t.path} from ${s}`).toBe(409);
          expect(res.body.error.code).toBe('INVALID_CAMPAIGN_TRANSITION');
        }
      }
    }
  });
});
