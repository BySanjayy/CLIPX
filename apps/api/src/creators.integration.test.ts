import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Prisma } from '@clipx/database';
import { PASSWORD, setupApi, type ApiHarness, type TestClient } from './test-helpers';

/**
 * Creator workspace (MS §12, §13, §32, §44): profile, preferences, onboarding, dashboard,
 * recommendations and public profiles. Every value is read back from PostgreSQL.
 */
let h: ApiHarness;
const API = '/api/v1';

beforeAll(async () => {
  h = await setupApi();
}, 180_000);
afterAll(async () => h?.close());
// Fresh in-memory rate limits per test (many sign-ups from one test IP).
beforeEach(() => h.rebuild());

let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(++seq).toString(36)}`;

async function creator(prefix = 'cr') {
  const email = `${prefix}-${uniq()}@example.com`;
  const c = await h.registerVerifiedUser(email);
  return { c, email, id: await h.userId(email) };
}

async function brandOrg(name = 'Brand') {
  const email = `owner-${uniq()}@example.com`;
  const c = await h.registerVerifiedUser(email, { intent: 'brand', organizationName: name });
  const userId = await h.userId(email);
  const org = await h.db.organization.findFirstOrThrow({ where: { createdById: userId } });
  return { c, userId, orgId: org.id };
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

async function category(slug: string) {
  return h.db.campaignCategory.upsert({
    where: { slug },
    create: { slug, name: slug.toUpperCase() },
    update: {},
  });
}

async function file(ownerUserId: string, over: Partial<Prisma.FileUncheckedCreateInput> = {}) {
  return h.db.file.create({
    data: {
      ownerUserId,
      purpose: 'avatar',
      storageKey: `k-${uniq()}`,
      originalName: 'a.png',
      contentType: 'image/png',
      sizeBytes: 10,
      sha256: 'a'.repeat(64),
      scanStatus: 'clean',
      ...over,
    },
  });
}

async function login(email: string): Promise<TestClient> {
  const c = await h.client();
  await c.post(`${API}/auth/login`, { email, password: PASSWORD }).expect(200);
  return c;
}

describe('creator profile (GET/PATCH /creators/me)', () => {
  it('requires sign-in and the creator role', async () => {
    const guest = await h.client();
    expect((await guest.get(`${API}/creators/me`)).status).toBe(401);
    const brand = await brandOrg();
    const res = await brand.c.get(`${API}/creators/me`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PERMISSION_DENIED');
  });

  it('returns the creator profile with account data and private defaults', async () => {
    const { c, email, id } = await creator();
    const res = await c.get(`${API}/creators/me`).expect(200);
    expect(res.body.data).toMatchObject({
      userId: id,
      handle: null,
      profilePublic: false,
      leaderboardOptIn: false,
      onboardingStep: 1,
      onboardingCompletedAt: null,
      account: { email, countryCode: 'IN', phoneE164: null },
    });
  });

  it('normalises and validates the username format', async () => {
    const { c, id } = await creator();
    for (const handle of ['ab', 'bad-name', 'with space', 'x'.repeat(41), 'admin', 'émile']) {
      const r = await c.patch(`${API}/creators/me`, { handle });
      expect(r.status, handle).toBe(400);
      expect(r.body.error.details.fields.handle, handle).toBeTruthy();
    }
    const ok = await c.patch(`${API}/creators/me`, { handle: '  Priya_Clips ' }).expect(200);
    expect(ok.body.data.handle).toBe('priya_clips');
    expect((await h.db.creatorProfile.findUniqueOrThrow({ where: { userId: id } })).handle).toBe(
      'priya_clips',
    );
  });

  it('rejects unknown fields (mass assignment) and empty bodies', async () => {
    const { c } = await creator();
    for (const body of [
      { onboardingCompletedAt: new Date().toISOString() },
      { userId: '00000000-0000-4000-8000-000000000000' },
      {},
    ]) {
      expect((await c.patch(`${API}/creators/me`, body)).status).toBe(400);
    }
  });

  it('keeps usernames unique (409), also under concurrent claims', async () => {
    const a = await creator();
    const b = await creator();
    await a.c.patch(`${API}/creators/me`, { handle: 'taken_name' }).expect(200);
    const dup = await b.c.patch(`${API}/creators/me`, { handle: 'TAKEN_NAME' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('CONFLICT');
    // The owner can re-save their own handle.
    await a.c.patch(`${API}/creators/me`, { handle: 'taken_name', bio: 'Hi' }).expect(200);

    const x = await creator();
    const y = await creator();
    const results = await Promise.all([
      x.c.patch(`${API}/creators/me`, { handle: 'race_name' }),
      y.c.patch(`${API}/creators/me`, { handle: 'race_name' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await h.db.creatorProfile.count({ where: { handle: 'race_name' } })).toBe(1);
  });

  it('updates every profile field, persists it and audits only the changes', async () => {
    const { c, id } = await creator();
    const body = {
      displayName: 'Priya Clips',
      bio: 'Short-form food videos',
      niches: ['food', 'travel', 'food'],
      languages: ['hi', 'en'],
      experienceLevel: 'intermediate',
      profilePublic: true,
      leaderboardOptIn: true,
    };
    const res = await c.patch(`${API}/creators/me`, body).expect(200);
    expect(res.body.data).toMatchObject({ ...body, niches: ['food', 'travel'] });
    const row = await h.db.creatorProfile.findUniqueOrThrow({ where: { userId: id } });
    expect(row).toMatchObject({ ...body, niches: ['food', 'travel'] });
    const logs = await h.db.auditLog.findMany({
      where: { action: 'creator.profile_updated', entityId: id },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0]!.after).toMatchObject({ displayName: 'Priya Clips', profilePublic: true });
    // No-op save: no new audit row.
    await c.patch(`${API}/creators/me`, { bio: 'Short-form food videos' }).expect(200);
    expect(
      await h.db.auditLog.count({ where: { action: 'creator.profile_updated', entityId: id } }),
    ).toBe(1);
    expect((await c.patch(`${API}/creators/me`, { experienceLevel: 'guru' })).status).toBe(400);
  });

  it('accepts only the caller’s own clean avatar upload', async () => {
    const { c, id } = await creator();
    const other = await creator();
    const foreign = await file(other.id);
    const r1 = await c.patch(`${API}/creators/me`, { avatarFileId: foreign.id });
    expect(r1.status).toBe(400);
    expect(r1.body.error.details.fields.avatarFileId).toBeTruthy();
    const pending = await file(id, { scanStatus: 'pending' });
    const r2 = await c.patch(`${API}/creators/me`, { avatarFileId: pending.id });
    expect(r2.status).toBe(422);
    expect(r2.body.error.code).toBe('UPLOAD_REJECTED');
    const wrongPurpose = await file(id, { purpose: 'campaign_asset' });
    expect((await c.patch(`${API}/creators/me`, { avatarFileId: wrongPurpose.id })).status).toBe(
      400,
    );
    const clean = await file(id);
    const ok = await c.patch(`${API}/creators/me`, { avatarFileId: clean.id }).expect(200);
    expect(ok.body.data.avatarFileId).toBe(clean.id);
    await c.patch(`${API}/creators/me`, { avatarFileId: null }).expect(200);
    expect(
      (await h.db.creatorProfile.findUniqueOrThrow({ where: { userId: id } })).avatarFileId,
    ).toBe(null);
  });
});

describe('creator preferences (MS §12 step 4)', () => {
  it('starts empty, validates categories and platforms, and merges partial updates', async () => {
    await category('food');
    await category('tech');
    const { c, id } = await creator();
    const empty = await c.get(`${API}/creators/me/preferences`).expect(200);
    expect(empty.body.data).toEqual({
      contentTypes: [],
      platforms: [],
      categories: [],
      languages: [],
      updatedAt: null,
    });
    const unknown = await c.patch(`${API}/creators/me/preferences`, { categories: ['nope'] });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.details.fields.categories).toMatch(/nope/);
    // TikTok is disabled for the India launch (REQ-18.04).
    expect(
      (await c.patch(`${API}/creators/me/preferences`, { platforms: ['TIKTOK'] })).status,
    ).toBe(400);
    expect((await c.patch(`${API}/creators/me/preferences`, { colour: 'red' })).status).toBe(400);
    await c
      .patch(`${API}/creators/me/preferences`, {
        categories: ['food', 'tech'],
        platforms: ['YOUTUBE'],
        contentTypes: ['CLIPPING', 'UGC'],
      })
      .expect(200);
    const res = await c.patch(`${API}/creators/me/preferences`, { languages: ['hi'] }).expect(200);
    expect(res.body.data).toMatchObject({
      categories: ['food', 'tech'],
      platforms: ['YOUTUBE'],
      contentTypes: ['CLIPPING', 'UGC'],
      languages: ['hi'],
    });
    const row = await h.db.creatorPreference.findUniqueOrThrow({ where: { userId: id } });
    expect(row).toMatchObject({ categories: ['food', 'tech'], languages: ['hi'] });
    expect(
      await h.db.auditLog.count({ where: { action: 'creator.preferences_updated', entityId: id } }),
    ).toBe(2);
  });
});

describe('creator onboarding (MS §12)', () => {
  it('walks steps 1, 2, skips 3, then 4 and 5, and finishes', async () => {
    await category('food');
    const { c, id } = await creator();
    const start = await c.get(`${API}/creators/me/onboarding`).expect(200);
    expect(start.body.data).toMatchObject({ completed: false, currentStep: 1, canFinish: false });
    expect(start.body.data.steps.map((s: { key: string }) => s.key)).toEqual([
      'account',
      'profile',
      'social_accounts',
      'preferences',
      'recommendations',
    ]);
    expect(start.body.data.steps[2]).toMatchObject({
      skippable: true,
      required: false,
      completed: false,
      status: 'available_later',
    });
    // BR-113: no identity or banking information is asked to browse.
    expect(JSON.stringify(start.body.data)).not.toMatch(/kyc|bank|payout|pan|aadhaar/i);

    const step = (n: number, data: object) =>
      c.post(`${API}/creators/me/onboarding/complete-step`, { step: n, data });

    // Guided order: step 2 needs step 1.
    const early = await step(2, { handle: 'early_bird', displayName: 'E' });
    expect(early.status).toBe(409);
    expect(early.body.error.details.requiredStep).toBe(1);

    expect((await step(1, { countryCode: 'India' })).status).toBe(400);
    expect((await step(1, { countryCode: 'IN', phoneE164: '98123' })).status).toBe(400);
    expect((await step(1, { countryCode: 'IN', bankAccount: '123' })).status).toBe(400);
    const s1 = await step(1, { countryCode: 'in', phoneE164: '+919812345678', name: 'Priya' });
    expect(s1.status).toBe(200);
    expect(s1.body.data.steps[0]).toMatchObject({ completed: true, status: 'completed' });
    const up = await h.db.userProfile.findUniqueOrThrow({ where: { userId: id } });
    expect(up).toMatchObject({
      countryCode: 'IN',
      phoneE164: '+919812345678',
      phoneVerifiedAt: null,
    });
    expect((await h.db.user.findUniqueOrThrow({ where: { id } })).displayName).toBe('Priya');
    // The phone number itself never lands in the audit trail.
    const acct = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'creator.account_details_updated', entityId: id },
    });
    expect(JSON.stringify(acct)).not.toContain('9812345678');

    const missing = await step(2, { bio: 'no handle' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details.fields).toMatchObject({ handle: 'Required' });
    await step(2, { handle: 'priya_onboard', displayName: 'Priya', niches: ['food'] }).expect(200);

    const early5 = await c.post(`${API}/creators/me/onboarding/finish`);
    expect(early5.status).toBe(409);
    expect(early5.body.error.details.incompleteSteps).toEqual([4]);

    // Step 3: nothing can be connected before Phase 3; account data is rejected.
    expect((await step(3, { handle: '@priya' })).status).toBe(400);
    const s3 = await step(3, { skip: true }).expect(200);
    expect(s3.body.data.steps[2]).toMatchObject({ completed: false, status: 'available_later' });

    expect((await step(4, { categories: [] })).status).toBe(400);
    await step(4, { categories: ['food'], platforms: ['INSTAGRAM'] }).expect(200);
    const s5 = await step(5, {}).expect(200);
    expect(s5.body.data).toMatchObject({ canFinish: true, completed: false, currentStep: 5 });

    const fin = await c.post(`${API}/creators/me/onboarding/finish`).expect(200);
    expect(fin.body.data.completed).toBe(true);
    const row = await h.db.creatorProfile.findUniqueOrThrow({ where: { userId: id } });
    expect(row.onboardingCompletedAt).not.toBeNull();
    expect(row.onboardingStep).toBe(6);
    expect(fin.body.data.completedAt).toBe(row.onboardingCompletedAt!.toISOString());
    // Finishing again is idempotent.
    const again = await c.post(`${API}/creators/me/onboarding/finish`).expect(200);
    expect(again.body.data.completedAt).toBe(fin.body.data.completedAt);
    expect(
      await h.db.auditLog.count({ where: { action: 'creator.onboarding_finished', entityId: id } }),
    ).toBe(1);
  });

  it('lets step 3 be skipped without calling it, and reopens step 4 when preferences are cleared', async () => {
    await category('tech');
    const { c } = await creator();
    const step = (n: number, data: object) =>
      c.post(`${API}/creators/me/onboarding/complete-step`, { step: n, data });
    await step(1, { countryCode: 'IN' }).expect(200);
    await step(2, { handle: `skip_${uniq()}`, displayName: 'Skipper' }).expect(200);
    await step(4, { categories: ['tech'] }).expect(200);
    const state = (await c.get(`${API}/creators/me/onboarding`).expect(200)).body.data;
    expect(state.canFinish).toBe(true);
    expect(state.steps[2].status).toBe('available_later');

    await c.patch(`${API}/creators/me/preferences`, { categories: [] }).expect(200);
    const reopened = (await c.get(`${API}/creators/me/onboarding`).expect(200)).body.data;
    expect(reopened.steps[3]).toMatchObject({ completed: false, status: 'incomplete' });
    expect(reopened.canFinish).toBe(false);
    expect((await c.post(`${API}/creators/me/onboarding/finish`)).status).toBe(409);
  });

  it('reports step 3 as simulated only when the sandbox connection gate is on and a row exists', async () => {
    const { email, id } = await creator();
    await h.db.sandboxPlatformConnection.create({
      data: { creatorId: id, platform: 'YOUTUBE', appEnv: 'test' },
    });
    // Gate off (default): the row is ignored.
    let c = await login(email);
    let s = (await c.get(`${API}/creators/me/onboarding`).expect(200)).body.data;
    expect(s.steps[2].status).toBe('available_later');
    h.rebuild({ SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'true' });
    await h.setFlag('sandbox.platform_connections', true);
    try {
      c = await login(email);
      s = (await c.get(`${API}/creators/me/onboarding`).expect(200)).body.data;
      expect(s.steps[2]).toMatchObject({ status: 'simulated', completed: true });
      const dash = (await c.get(`${API}/creators/me/dashboard`).expect(200)).body.data;
      expect(dash.socialConnections).toEqual({ status: 'simulated' });
    } finally {
      await h.setFlag('sandbox.platform_connections', false);
      h.rebuild({ SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'false' });
    }
  });
});

describe('creator dashboard (MS §13, non-financial only)', () => {
  it('counts real memberships, applications, bookmarks and notifications; financial sections are null', async () => {
    const brand = await brandOrg('Dash Brand');
    const { c, id } = await creator();
    const a = await campaign(brand.orgId, brand.userId);
    const b = await campaign(brand.orgId, brand.userId);
    const d = await campaign(brand.orgId, brand.userId, { visibility: 'APPLICATION_ONLY' });
    const gone = await campaign(brand.orgId, brand.userId, {
      status: 'DRAFT',
      deletedAt: new Date(),
    });
    await h.db.campaignMember.createMany({
      data: [
        { campaignId: a.id, creatorId: id, joinedVia: 'OPEN_JOIN', status: 'ACTIVE' },
        { campaignId: b.id, creatorId: id, joinedVia: 'OPEN_JOIN', status: 'LEFT' },
      ],
    });
    await h.db.campaignApplication.createMany({
      data: [
        { campaignId: d.id, creatorId: id, message: 'Please', status: 'PENDING' },
        { campaignId: b.id, creatorId: id, message: 'Old', status: 'DECLINED' },
      ],
    });
    await h.db.campaignBookmark.createMany({
      data: [
        { creatorId: id, campaignId: d.id },
        { creatorId: id, campaignId: gone.id },
      ],
    });
    await h.db.notification.createMany({
      data: [
        { userId: id, type: 'welcome', title: 'Hi', body: 'Hi', dedupeKey: `w-${uniq()}` },
        {
          userId: id,
          type: 'welcome',
          title: 'Read',
          body: 'Read',
          dedupeKey: `r-${uniq()}`,
          readAt: new Date(),
        },
      ],
    });

    const res = await c.get(`${API}/creators/me/dashboard`).expect(200);
    const data = res.body.data;
    expect(data.activeCampaigns).toEqual({ count: 1 });
    expect(data.applications).toEqual({ pending: 1 });
    expect(data.bookmarks).toEqual({ count: 1 });
    // 1 unread seeded above + the real welcome notification created at email verification.
    expect(data.notifications).toEqual({ unread: 2 });
    expect(data.onboarding).toMatchObject({ completed: false, currentStep: 1 });
    expect(data.socialConnections).toEqual({ status: 'available_later' });
    expect(data.recommendedCampaigns).toEqual([]);
    expect(data.recommendationBasis).toBe('preferences_not_set');
    for (const key of [
      'financialOverview',
      'performanceOverview',
      'earningsGraph',
      'recentSubmissions',
      'recentTransactions',
      'upcomingSettlementDates',
    ]) {
      expect(data[key], key).toBeNull();
      expect(data.availability[key], key).toBe('available_with_tracking_phase_3');
    }
    // Never a single spendable balance or invented earnings figure (MS §13).
    expect(JSON.stringify(data)).not.toMatch(/balance|earned|Minor"/i);
  });

  it('returns zeros, not invented numbers, for a new creator', async () => {
    const { c } = await creator();
    const data = (await c.get(`${API}/creators/me/dashboard`).expect(200)).body.data;
    expect(data).toMatchObject({
      activeCampaigns: { count: 0 },
      applications: { pending: 0 },
      bookmarks: { count: 0 },
      notifications: { unread: 1 }, // the welcome notification (real, created at verification)
      financialOverview: null,
      performanceOverview: null,
    });
  });
});

describe('recommendations (MS §12 step 5)', () => {
  it('returns only ACTIVE public/application-only, open campaigns that match preferences', async () => {
    const tech = await category('tech');
    const food = await category('food');
    const brand = await brandOrg('Reco Brand');
    const { c, id } = await creator();
    await c
      .patch(`${API}/creators/me/preferences`, { categories: ['tech'], platforms: ['YOUTUBE'] })
      .expect(200);
    const mk = (over: Partial<Prisma.CampaignUncheckedCreateInput> = {}) =>
      campaign(brand.orgId, brand.userId, { categoryId: tech.id, ...over });

    const best = await mk({ platforms: { create: [{ platform: 'YOUTUBE' }] } });
    const appOnly = await mk({ visibility: 'APPLICATION_ONLY' });
    await mk({ visibility: 'PRIVATE' });
    await mk({ status: 'DRAFT' });
    await mk({ status: 'PAUSED' });
    await mk({ status: 'PENDING_REVIEW' });
    await mk({ categoryId: food.id }); // no matching dimension
    await mk({ endsAt: new Date(Date.now() - 86_400_000) }); // ended
    await mk({ submissionDeadlineAt: new Date(Date.now() - 3_600_000) }); // deadline passed
    await mk({ requirements: { create: { geoCountries: ['US'] } } }); // geography excludes IN
    const joined = await mk();
    await h.db.campaignMember.create({
      data: { campaignId: joined.id, creatorId: id, joinedVia: 'OPEN_JOIN' },
    });
    const full = await mk({ maxCreators: 1 });
    const other = await creator();
    await h.db.campaignMember.create({
      data: { campaignId: full.id, creatorId: other.id, joinedVia: 'OPEN_JOIN' },
    });
    const suspended = await brandOrg('Suspended Brand');
    await h.db.organization.update({
      where: { id: suspended.orgId },
      data: { status: 'suspended' },
    });
    await campaign(suspended.orgId, suspended.userId, { categoryId: tech.id });

    const res = await c.get(`${API}/creators/me/recommendations`).expect(200);
    expect(res.body.data.basis).toBe('preferences');
    const items = res.body.data.items as { id: string; matchedOn: string[] }[];
    expect(items.map((i) => i.id)).toEqual([best.id, appOnly.id]);
    expect(items[0]!.matchedOn).toEqual(['category', 'platform']);
    expect(items[1]!.matchedOn).toEqual(['category']);
    // No amounts: requested budgets are not confirmed funding.
    expect(JSON.stringify(res.body.data)).not.toMatch(/Minor|budget/i);

    expect(
      (await c.get(`${API}/creators/me/recommendations?limit=1`)).body.data.items,
    ).toHaveLength(1);
    expect((await c.get(`${API}/creators/me/recommendations?limit=0`)).status).toBe(400);
    expect((await c.get(`${API}/creators/me/recommendations?sort=x`)).status).toBe(400);

    const dash = (await c.get(`${API}/creators/me/dashboard`).expect(200)).body.data;
    expect(dash.recommendedCampaigns.map((i: { id: string }) => i.id)).toEqual([
      best.id,
      appOnly.id,
    ]);
  });
});

describe('Phase 3 creator endpoints', () => {
  it('return FEATURE_DISABLED until tracking and rewards exist', async () => {
    const { c } = await creator();
    for (const path of ['analytics', 'earnings', 'submissions']) {
      const r = await c.get(`${API}/creators/me/${path}`);
      expect(r.status, path).toBe(403);
      expect(r.body.error.code).toBe('FEATURE_DISABLED');
      expect(r.body.error.details.availability).toBe('available_with_tracking_phase_3');
    }
  });
});

describe('public creator profile (GET /creators/:id/public-profile)', () => {
  it('is 404 while private and never exposes private data when public', async () => {
    const { c, id } = await creator();
    await c
      .patch(`${API}/creators/me`, {
        handle: `pub_${uniq()}`,
        displayName: 'Public Priya',
        bio: 'Hello',
        niches: ['food'],
      })
      .expect(200);
    await c.post(`${API}/creators/me/onboarding/complete-step`, {
      step: 1,
      data: { countryCode: 'IN', phoneE164: '+919800000000' },
    });
    const guest = await h.client();
    expect((await guest.get(`${API}/creators/${id}/public-profile`)).status).toBe(404);

    await c.patch(`${API}/creators/me`, { profilePublic: true }).expect(200);
    const res = await guest.get(`${API}/creators/${id}/public-profile`).expect(200);
    expect(Object.keys(res.body.data).sort()).toEqual(
      [
        'avatarFileId',
        'bio',
        'displayName',
        'experienceLevel',
        'handle',
        'id',
        'languages',
        'memberSince',
        'niches',
      ].sort(),
    );
    expect(res.body.data).toMatchObject({ id, displayName: 'Public Priya', bio: 'Hello' });
    expect(JSON.stringify(res.body)).not.toMatch(/@example\.com|9800000000|countryCode|IN"/);

    // Suspended or unverified accounts are never shown.
    await h.db.user.update({ where: { id }, data: { status: 'suspended' } });
    expect((await guest.get(`${API}/creators/${id}/public-profile`)).status).toBe(404);
    await h.db.user.update({ where: { id }, data: { status: 'active', emailVerifiedAt: null } });
    expect((await guest.get(`${API}/creators/${id}/public-profile`)).status).toBe(404);

    expect((await guest.get(`${API}/creators/not-a-uuid/public-profile`)).status).toBe(400);
    expect(
      (await guest.get(`${API}/creators/00000000-0000-4000-8000-000000000000/public-profile`))
        .status,
    ).toBe(404);
  });

  it('is 404 for users who are not creators', async () => {
    const brand = await brandOrg();
    const guest = await h.client();
    expect((await guest.get(`${API}/creators/${brand.userId}/public-profile`)).status).toBe(404);
  });
});
