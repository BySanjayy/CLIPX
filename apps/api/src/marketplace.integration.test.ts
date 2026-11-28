import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PASSWORD, setupApi, type ApiHarness, type TestClient } from './test-helpers';
import {
  brand,
  category,
  creator,
  makeCampaign,
  type BrandActor,
} from './modules/marketplace/testing';
import { SIMULATED_FUNDING_LABEL } from '@clipx/contracts';

let h: ApiHarness;
let owner: BrandActor;
let anon: TestClient;

beforeAll(async () => {
  // Funding env gate on; the `sandbox.funding` flag decides per test (D-022).
  h = await setupApi({ SANDBOX_FUNDING_ENABLED: 'true' });
  owner = await brand(h, 'Discover Brand');
  anon = await h.client();
}, 180_000);
afterAll(async () => h?.close());
// Fresh in-memory rate limits per test (many registrations in this file).
beforeEach(() => h.rebuild());

let tokenSeq = 0;
const tok = () => `zq${Date.now().toString(36)}${++tokenSeq}`;
const ids = (res: { body: { data: { items: { id: string }[] } } }) =>
  res.body.data.items.map((c) => c.id);
const discover = (c: TestClient, query: string) => c.get(`/api/v1/campaigns?${query}`);

describe('discovery visibility (MS §16, §17, D-031)', () => {
  it('lists only ACTIVE public and application-only campaigns, never private or unpublished', async () => {
    const t = tok();
    const pub = await makeCampaign(h, owner, { title: `${t} public` });
    const app = await makeCampaign(h, owner, {
      title: `${t} apply`,
      visibility: 'APPLICATION_ONLY',
    });
    for (const status of [
      'DRAFT',
      'PENDING_REVIEW',
      'APPROVED',
      'FUNDING_REQUIRED',
      'SCHEDULED',
      'PAUSED',
      'REJECTED',
      'CANCELLED',
      'SUSPENDED',
    ] as const) {
      await makeCampaign(h, owner, { title: `${t} ${status}`, status });
    }
    await makeCampaign(h, owner, { title: `${t} private`, visibility: 'PRIVATE' });
    const res = await discover(anon, `search=${t}`).expect(200);
    expect(new Set(ids(res))).toEqual(new Set([pub.id, app.id]));
    expect(res.body.data.total).toBe(2);
    // The owning organization does not see its private campaign in public discovery either.
    const own = await discover(owner.client, `search=${t}`).expect(200);
    expect(own.body.data.total).toBe(2);
  });

  it('rejects unknown, repeated or out-of-range query parameters with 400', async () => {
    for (const q of [
      'foo=bar',
      'status=DRAFT',
      'visibility=PRIVATE',
      'limit=49',
      'limit=0',
      'sort=random',
      'platform=MYSPACE',
      'minBudgetMinor=1.5',
      'search=a&search=b',
      'cursor=not-a-cursor',
    ]) {
      const res = await discover(anon, q);
      expect(res.status, q).toBe(400);
      expect(res.body.error.code, q).toBe('VALIDATION_FAILED');
    }
    const r = await discover(anon, 'minBudgetMinor=900&maxBudgetMinor=100').expect(400);
    expect(r.body.error.details.fields.minBudgetMinor).toBeDefined();
  });

  it('refuses "most rewarded" until Phase 3 tracking data exists', async () => {
    const res = await discover(anon, 'sort=most_rewarded').expect(422);
    expect(res.body.error.code).toBe('FEATURE_DISABLED');
    expect(res.body.error.details.availability).toBe('available_with_tracking_phase_3');
  });

  it('requires sign-in for saved campaigns', async () => {
    const res = await discover(anon, 'saved=true').expect(401);
    expect(res.body.error.code).toBe('AUTH_REQUIRED');
  });

  it('never resolves pre-activation or rejected campaigns by id, slug, rules or assets (criterion 9)', async () => {
    const c = await makeCampaign(h, owner);
    const stranger = await creator(h);
    const rival = await brand(h, 'Rival Brand');
    const urlsOf = (x: { id: string; slug: string }) => [
      `/api/v1/campaigns/${x.id}`,
      `/api/v1/campaigns/by-slug/${x.slug}`,
      `/api/v1/campaigns/${x.id}/rules`,
      `/api/v1/campaigns/${x.id}/assets`,
    ];
    const viewers: [string, TestClient][] = [
      ['anonymous', anon],
      ['unrelated creator', stranger.client],
      ['other organization', rival.client],
    ];
    // Control: while ACTIVE and PUBLIC, every viewer resolves every URL.
    for (const [who, v] of viewers) {
      for (const url of urlsOf(c)) {
        expect((await v.get(url)).status, `${who} ACTIVE ${url}`).toBe(200);
      }
    }
    // An ACTIVE campaign cannot move back to these states (STATE_MACHINES §1, enforced by the
    // status trigger), so each is an otherwise identical campaign created in that state.
    for (const status of ['PENDING_REVIEW', 'APPROVED', 'FUNDING_REQUIRED', 'REJECTED'] as const) {
      const s = await makeCampaign(h, owner, { status });
      for (const [who, v] of viewers) {
        for (const url of urlsOf(s)) {
          const res = await v.get(url);
          expect(res.status, `${who} ${status} ${url}`).toBe(404);
          expect(res.body.error.code).toBe('NOT_FOUND');
        }
      }
      // The owning organization still sees it (any state).
      await owner.client.get(`/api/v1/campaigns/${s.id}`).expect(200);
    }
  });

  it('404s a PRIVATE campaign by slug, id and assets for a creator without an invitation (criterion 8)', async () => {
    const priv = await makeCampaign(h, owner, { visibility: 'PRIVATE' });
    const outsider = await creator(h);
    const handle = `pinv_${Date.now().toString(36)}`;
    const invited = await creator(h, { handle });
    await owner.client
      .post(`/api/v1/campaigns/${priv.id}/invitations`, { type: 'ASSIGNED', creatorHandle: handle })
      .expect(201);
    for (const url of [
      `/api/v1/campaigns/by-slug/${priv.slug}`,
      `/api/v1/campaigns/${priv.id}`,
      `/api/v1/campaigns/${priv.id}/assets`,
    ]) {
      const res = await outsider.client.get(url);
      expect(res.status, url).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
      expect((await anon.get(url)).status, url).toBe(404);
    }
    // Control: the creator with a pending assigned invitation resolves the same slug.
    const seen = await invited.client.get(`/api/v1/campaigns/by-slug/${priv.slug}`).expect(200);
    expect(seen.body.data.id).toBe(priv.id);
  });
});

describe('discovery filters', () => {
  it('filters by search, category, platform, reward model, content type and budget', async () => {
    const t = tok();
    const gaming = await category(h, `gaming-${t}`);
    const music = await category(h, `music-${t}`);
    const a = await makeCampaign(h, owner, {
      title: `${t} alpha`,
      categoryId: gaming.id,
      platforms: ['YOUTUBE'],
      rewardModel: 'CPM',
      contentType: 'CLIPPING',
      budget: 100_000n,
    });
    const b = await makeCampaign(h, owner, {
      title: `${t} beta`,
      categoryId: music.id,
      platforms: ['INSTAGRAM'],
      rewardModel: 'FIXED_PER_POST',
      rewardRules: { amountPerPostMinor: '50000' },
      contentType: 'UGC',
      budget: 900_000n,
    });
    const c = await makeCampaign(h, owner, {
      title: 'Unrelated title',
      shortDescription: `Find me by ${t} in the description`,
      categoryId: gaming.id,
      platforms: ['YOUTUBE', 'INSTAGRAM'],
      budget: 500_000n,
    });
    const q = (extra: string) => discover(anon, `search=${t}&${extra}`).expect(200);
    expect(new Set(ids(await q('')))).toEqual(new Set([a.id, b.id, c.id]));
    expect(new Set(ids(await q(`category=gaming-${t}`)))).toEqual(new Set([a.id, c.id]));
    expect(new Set(ids(await q('platform=INSTAGRAM')))).toEqual(new Set([b.id, c.id]));
    expect(ids(await q('rewardModel=FIXED_PER_POST'))).toEqual([b.id]);
    expect(ids(await q('contentType=UGC'))).toEqual([b.id]);
    expect(new Set(ids(await q('minBudgetMinor=500000')))).toEqual(new Set([b.id, c.id]));
    expect(ids(await q('maxBudgetMinor=499999'))).toEqual([a.id]);
    expect(ids(await q('minBudgetMinor=400000&maxBudgetMinor=600000'))).toEqual([c.id]);
    const none = await q('platform=TIKTOK');
    expect(none.body.data).toEqual({ items: [], total: 0 });
  });

  it('treats LIKE wildcards in the search text literally', async () => {
    const t = tok();
    const pct = await makeCampaign(h, owner, { title: `${t} 100% fun` });
    await makeCampaign(h, owner, { title: `${t} 1000 fun` });
    const res = await discover(anon, `search=${encodeURIComponent(`${t} 100%`)}`).expect(200);
    expect(ids(res)).toEqual([pct.id]);
    const under = await discover(anon, `search=${encodeURIComponent(`${t}_`)}`).expect(200);
    expect(under.body.data.total).toBe(0);
  });

  it('filters featured campaigns by live, unpaid placements only', async () => {
    const t = tok();
    const live = await makeCampaign(h, owner, { title: `${t} live` });
    const ended = await makeCampaign(h, owner, { title: `${t} ended` });
    const removed = await makeCampaign(h, owner, { title: `${t} removed` });
    const future = await makeCampaign(h, owner, { title: `${t} future` });
    await makeCampaign(h, owner, { title: `${t} plain` });
    const day = 86_400_000;
    await h.db.featuredPlacement.createMany({
      data: [
        { campaignId: live.id, createdById: owner.userId },
        {
          campaignId: ended.id,
          createdById: owner.userId,
          startsAt: new Date(Date.now() - 3 * day),
          endsAt: new Date(Date.now() - day),
        },
        { campaignId: removed.id, createdById: owner.userId, removedAt: new Date() },
        { campaignId: future.id, createdById: owner.userId, startsAt: new Date(Date.now() + day) },
      ],
    });
    const res = await discover(anon, `search=${t}&featured=true`).expect(200);
    expect(ids(res)).toEqual([live.id]);
    const all = await discover(anon, `search=${t}`).expect(200);
    const cards = new Map(
      all.body.data.items.map((c: { id: string; featured: boolean }) => [c.id, c.featured]),
    );
    expect(cards.get(live.id)).toBe(true);
    expect(cards.get(ended.id)).toBe(false);
    expect(cards.get(removed.id)).toBe(false);
  });
});

describe('discovery sorting and cursor pagination', () => {
  const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000);

  it('sorts newest, ending soon (nulls last), highest budget and highest rate', async () => {
    const t = tok();
    const day = 86_400_000;
    const old = await makeCampaign(h, owner, {
      title: `${t} old`,
      createdAt: at(30),
      endsAt: new Date(Date.now() + 9 * day),
      budget: 300_000n,
      rewardRules: { ratePerThousandViewsMinor: '5000' },
    });
    const mid = await makeCampaign(h, owner, {
      title: `${t} mid`,
      createdAt: at(20),
      endsAt: null,
      budget: 900_000n,
      rewardModel: 'FIXED_PER_POST',
      rewardRules: { amountPerPostMinor: '20000' },
    });
    const fresh = await makeCampaign(h, owner, {
      title: `${t} fresh`,
      createdAt: at(10),
      endsAt: new Date(Date.now() + 2 * day),
      budget: 600_000n,
      rewardModel: 'RETAINER',
      rewardRules: { cycleAmountMinor: '100000', deliverablesPerCycle: 2, cycleLengthDays: 30 },
    });
    const q = (sort: string) => discover(anon, `search=${t}&sort=${sort}`).expect(200);
    expect(ids(await q('newest'))).toEqual([fresh.id, mid.id, old.id]);
    expect(ids(await q('ending_soon'))).toEqual([fresh.id, old.id, mid.id]);
    expect(ids(await q('highest_budget'))).toEqual([mid.id, fresh.id, old.id]);
    // CPM rate vs fixed amount per post; RETAINER has no comparable rate and sorts last.
    expect(ids(await q('highest_rate'))).toEqual([mid.id, old.id, fresh.id]);
  });

  it('sorts by real active member counts and by featured placement', async () => {
    const t = tok();
    const one = await makeCampaign(h, owner, { title: `${t} one`, createdAt: at(3) });
    const two = await makeCampaign(h, owner, { title: `${t} two`, createdAt: at(2) });
    const zero = await makeCampaign(h, owner, { title: `${t} zero`, createdAt: at(1) });
    const c1 = await creator(h);
    const c2 = await creator(h);
    const c3 = await creator(h);
    const member = (campaignId: string, creatorId: string, status: 'ACTIVE' | 'LEFT') =>
      h.db.campaignMember.create({
        data: { campaignId, creatorId, joinedVia: 'OPEN_JOIN', status },
      });
    await member(two.id, c1.userId, 'ACTIVE');
    await member(two.id, c2.userId, 'ACTIVE');
    await member(one.id, c1.userId, 'ACTIVE');
    // LEFT members are not counted.
    await member(one.id, c2.userId, 'LEFT');
    await member(zero.id, c3.userId, 'LEFT');
    const res = await discover(anon, `search=${t}&sort=most_creators`).expect(200);
    expect(ids(res)).toEqual([two.id, one.id, zero.id]);
    expect(res.body.data.items.map((c: { memberCount: number }) => c.memberCount)).toEqual([
      2, 1, 0,
    ]);

    await h.db.featuredPlacement.createMany({
      data: [
        { campaignId: zero.id, createdById: owner.userId, sortOrder: 5 },
        { campaignId: one.id, createdById: owner.userId, sortOrder: 1 },
      ],
    });
    const f = await discover(anon, `search=${t}&sort=featured`).expect(200);
    expect(ids(f)).toEqual([one.id, zero.id, two.id]);
  });

  it('recommends by the creator preferences and falls back to newest', async () => {
    const t = tok();
    const cat = await category(h, `fitness-${t}`);
    const match = await makeCampaign(h, owner, {
      title: `${t} match`,
      createdAt: at(50),
      contentType: 'UGC',
      categoryId: cat.id,
      platforms: ['INSTAGRAM'],
    });
    const partial = await makeCampaign(h, owner, {
      title: `${t} partial`,
      createdAt: at(40),
      contentType: 'UGC',
    });
    const newest = await makeCampaign(h, owner, { title: `${t} newest`, createdAt: at(1) });
    const fan = await creator(h);
    expect(ids(await discover(fan.client, `search=${t}&sort=recommended`).expect(200))).toEqual([
      newest.id,
      partial.id,
      match.id,
    ]);
    await h.db.creatorPreference.create({
      data: {
        userId: fan.userId,
        contentTypes: ['UGC'],
        platforms: ['INSTAGRAM'],
        categories: [`fitness-${t}`],
        languages: [],
      },
    });
    expect(ids(await discover(fan.client, `search=${t}&sort=recommended`).expect(200))).toEqual([
      match.id,
      partial.id,
      newest.id,
    ]);
    // Anonymous visitors get newest order.
    expect(ids(await discover(anon, `search=${t}&sort=recommended`).expect(200))).toEqual([
      newest.id,
      partial.id,
      match.id,
    ]);
  });

  it('pages stably through tied sort keys with a unique tie-breaker', async () => {
    const t = tok();
    const sameTime = at(5);
    const created = [];
    for (let i = 0; i < 7; i++) {
      created.push(
        await makeCampaign(h, owner, {
          title: `${t} tie ${i}`,
          createdAt: sameTime,
          budget: 700_000n,
        }),
      );
    }
    for (const sort of ['newest', 'highest_budget', 'most_creators', 'ending_soon']) {
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const res: {
          body: {
            data: { items: { id: string }[]; total: number };
            meta: { pagination: { nextCursor: string | null; limit: number } };
          };
        } = await discover(
          anon,
          `search=${t}&sort=${sort}&limit=3${cursor ? `&cursor=${cursor}` : ''}`,
        ).expect(200);
        expect(res.body.data.total).toBe(7);
        expect(res.body.meta.pagination.limit).toBe(3);
        seen.push(...ids(res));
        cursor = res.body.meta.pagination.nextCursor;
        pages++;
      } while (cursor && pages < 10);
      expect(pages, sort).toBe(3);
      expect(new Set(seen).size, sort).toBe(7);
      expect(seen, sort).toEqual(created.map((c) => c.id).sort());
    }
    // A cursor is bound to its sort order.
    const first = await discover(anon, `search=${t}&sort=newest&limit=3`).expect(200);
    const mismatch = await discover(
      anon,
      `search=${t}&sort=highest_budget&cursor=${first.body.meta.pagination.nextCursor}`,
    ).expect(400);
    expect(mismatch.body.error.details.fields.cursor).toBeDefined();
  });
});

describe('campaign cards (MS §10.3: never fabricated)', () => {
  it('returns backend facts, null Phase 3 stats and labelled simulated funding', async () => {
    const t = tok();
    const cat = await category(h, `podcasts-${t}`);
    const c = await makeCampaign(h, owner, {
      title: `${t} card`,
      shortDescription: 'Short',
      categoryId: cat.id,
      platforms: ['YOUTUBE', 'INSTAGRAM'],
      budget: 5_000_000n,
      rewardRules: {
        ratePerThousandViewsMinor: '10000',
        maximumPerSubmissionMinor: '1000000',
        minimumEligibleViews: 1000,
      },
      maxCreators: 50,
    });
    const res = await discover(anon, `search=${t}`).expect(200);
    const card = res.body.data.items[0];
    expect(card).toMatchObject({
      id: c.id,
      slug: c.slug,
      title: `${t} card`,
      shortDescription: 'Short',
      category: { slug: `podcasts-${t}`, name: expect.any(String) },
      contentType: 'CLIPPING',
      rewardModel: 'CPM',
      rewardRate: {
        ratePerThousandViewsMinor: '10000',
        amountPerPostMinor: null,
        maximumPerSubmissionMinor: '1000000',
        minimumEligibleViews: 1000,
      },
      platforms: expect.arrayContaining(['YOUTUBE', 'INSTAGRAM']),
      currency: 'INR',
      requestedBudgetMinor: '5000000',
      funding: { status: 'not_funded', simulated: false },
      visibility: 'PUBLIC',
      status: 'ACTIVE',
      memberCount: 0,
      maxCreators: 50,
      featured: false,
      saved: false,
      joinStatus: 'sign_in_required',
      stats: {
        rewardedMinor: null,
        remainingBudgetMinor: null,
        views: null,
        availability: 'available_with_tracking_phase_3',
      },
    });
    expect(card.brand.name).toMatch(/Discover Brand/);
    expect(card.brand.verified).toBe(false);

    // Simulated funding (env gate + flag + record) carries the label; never a real amount.
    await h.db.sandboxFundingRecord.create({
      data: {
        campaignId: c.id,
        simulatedRewardBudgetMinor: 5_000_000n,
        appEnv: 'test',
        createdById: owner.userId,
      },
    });
    const off = await discover(anon, `search=${t}`).expect(200);
    expect(off.body.data.items[0].funding).toEqual({ status: 'not_funded', simulated: false });
    await h.setFlag('sandbox.funding', true);
    try {
      const on = await discover(anon, `search=${t}`).expect(200);
      expect(on.body.data.items[0].funding).toEqual({
        status: 'simulated_funded',
        simulated: true,
        label: SIMULATED_FUNDING_LABEL,
        simulatedAmountMinor: '5000000',
      });
    } finally {
      await h.setFlag('sandbox.funding', false);
    }
  });

  it('derives joinStatus from membership, applications and eligibility', async () => {
    const t = tok();
    const open = await makeCampaign(h, owner, { title: `${t} open` });
    const apply = await makeCampaign(h, owner, {
      title: `${t} apply`,
      visibility: 'APPLICATION_ONLY',
    });
    const full = await makeCampaign(h, owner, { title: `${t} full`, maxCreators: 1 });
    const viewer = await creator(h);
    const other = await creator(h);
    await h.db.campaignMember.create({
      data: { campaignId: full.id, creatorId: other.userId, joinedVia: 'OPEN_JOIN' },
    });
    const statuses = async (c: TestClient) => {
      const res = await discover(c, `search=${t}`).expect(200);
      return new Map(
        res.body.data.items.map((x: { id: string; joinStatus: string; joinBlocker: unknown }) => [
          x.id,
          [x.joinStatus, (x.joinBlocker as { code?: string } | null)?.code ?? null],
        ]),
      );
    };
    // No platform connection exists (stub off): fail closed with the specific code.
    const s = await statuses(viewer.client);
    expect(s.get(open.id)).toEqual(['not_eligible', 'SOCIAL_ACCOUNT_NOT_CONNECTED']);
    expect(s.get(full.id)).toEqual(['not_eligible', 'SOCIAL_ACCOUNT_NOT_CONNECTED']);
    // Brand users cannot join.
    const b = await statuses(owner.client);
    expect(b.get(open.id)).toEqual(['not_eligible', 'PERMISSION_DENIED']);
    // Anonymous: capacity is public knowledge.
    const a = await statuses(anon);
    expect(a.get(full.id)).toEqual(['not_eligible', 'CREATOR_NOT_ELIGIBLE']);
    expect(a.get(apply.id)).toEqual(['sign_in_required', null]);
    // Membership and pending application states.
    await h.db.campaignMember.create({
      data: { campaignId: open.id, creatorId: viewer.userId, joinedVia: 'OPEN_JOIN' },
    });
    await h.db.campaignApplication.create({
      data: { campaignId: apply.id, creatorId: viewer.userId, message: 'Hello there brand' },
    });
    const s2 = await statuses(viewer.client);
    expect(s2.get(open.id)).toEqual(['joined', null]);
    expect(s2.get(apply.id)).toEqual(['application_pending', null]);
  });
});

describe('categories', () => {
  it('lists active categories publicly, in order', async () => {
    await h.db.campaignCategory.createMany({
      data: [
        { slug: 'zz-second', name: 'Second', sortOrder: 2 },
        { slug: 'zz-first', name: 'First', sortOrder: 1 },
        { slug: 'zz-hidden', name: 'Hidden', sortOrder: 0, isActive: false },
      ],
    });
    const res = await anon.get('/api/v1/campaign-categories').expect(200);
    const slugs = res.body.data.map((c: { slug: string }) => c.slug);
    expect(slugs).not.toContain('zz-hidden');
    expect(slugs.indexOf('zz-first')).toBeLessThan(slugs.indexOf('zz-second'));
    await anon.get('/api/v1/campaign-categories?x=1').expect(400);
  });
});

describe('bookmarks (MS §32)', () => {
  it('saves, lists, filters and removes visible campaigns only', async () => {
    const t = tok();
    const fan = await creator(h);
    const a = await makeCampaign(h, owner, { title: `${t} a` });
    const b = await makeCampaign(h, owner, { title: `${t} b` });
    const priv = await makeCampaign(h, owner, { title: `${t} p`, visibility: 'PRIVATE' });
    const draft = await makeCampaign(h, owner, { title: `${t} d`, status: 'DRAFT' });

    await anon.post(`/api/v1/creators/me/bookmarks/${a.id}`).expect(401);
    await owner.client.post(`/api/v1/creators/me/bookmarks/${a.id}`).expect(403);
    const first = await fan.client.post(`/api/v1/creators/me/bookmarks/${a.id}`).expect(201);
    expect(first.body.data.campaignId).toBe(a.id);
    await fan.client.post(`/api/v1/creators/me/bookmarks/${a.id}`).expect(200);
    await fan.client.post(`/api/v1/creators/me/bookmarks/${b.id}`).expect(201);
    await fan.client.post(`/api/v1/creators/me/bookmarks/${priv.id}`).expect(404);
    await fan.client.post(`/api/v1/creators/me/bookmarks/${draft.id}`).expect(404);
    expect(await h.db.campaignBookmark.count({ where: { creatorId: fan.userId } })).toBe(2);

    const list = await fan.client.get('/api/v1/creators/me/bookmarks?limit=1').expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].campaign.saved).toBe(true);
    const next = await fan.client
      .get(`/api/v1/creators/me/bookmarks?limit=1&cursor=${list.body.meta.pagination.nextCursor}`)
      .expect(200);
    expect(new Set([list.body.data[0].campaign.id, next.body.data[0].campaign.id])).toEqual(
      new Set([a.id, b.id]),
    );

    const saved = await discover(fan.client, `search=${t}&saved=true`).expect(200);
    expect(new Set(ids(saved))).toEqual(new Set([a.id, b.id]));

    // A saved campaign that is no longer listed drops out of the list.
    await h.db.campaign.update({ where: { id: b.id }, data: { visibility: 'PRIVATE' } });
    const after = await fan.client.get('/api/v1/creators/me/bookmarks').expect(200);
    expect(after.body.data.map((x: { campaign: { id: string } }) => x.campaign.id)).toEqual([a.id]);

    await fan.client.del(`/api/v1/creators/me/bookmarks/${a.id}`).expect(204);
    await fan.client.del(`/api/v1/creators/me/bookmarks/${a.id}`).expect(204);
    const empty = await discover(fan.client, `search=${t}&saved=true`).expect(200);
    expect(empty.body.data.total).toBe(0);
  });
});

describe('admin featured placements and categories (D-019 recent auth)', () => {
  it('requires the permission and recent authentication; audits every change', async () => {
    const t = tok();
    const c = await makeCampaign(h, owner, { title: `${t} feature me` });
    const priv = await makeCampaign(h, owner, { title: `${t} private`, visibility: 'PRIVATE' });
    const paused = await makeCampaign(h, owner, { title: `${t} paused`, status: 'PAUSED' });
    const plain = await creator(h);
    await plain.client
      .post('/api/v1/admin/featured-placements', { campaignId: c.id, reason: 'Editorial pick' })
      .expect(403);

    const adminEmail = `admin-${t}@example.com`;
    const adminClient = await h.registerVerifiedUser(adminEmail);
    await h.grantPlatformRole(adminEmail, 'platform_admin');
    const stale = await adminClient
      .post('/api/v1/admin/featured-placements', { campaignId: c.id, reason: 'Editorial pick' })
      .expect(403);
    expect(stale.body.error.code).toBe('REAUTHENTICATION_REQUIRED');
    await adminClient.get('/api/v1/admin/featured-placements').expect(200);

    await adminClient.post('/api/v1/auth/reauthenticate', { password: PASSWORD }).expect(200);
    const paid = await adminClient
      .post('/api/v1/admin/featured-placements', {
        campaignId: c.id,
        isPaid: true,
        reason: 'Editorial pick',
      })
      .expect(403);
    expect(paid.body.error.code).toBe('FEATURE_DISABLED');
    await adminClient
      .post('/api/v1/admin/featured-placements', { campaignId: priv.id, reason: 'Editorial pick' })
      .expect(400);
    const inactive = await adminClient
      .post('/api/v1/admin/featured-placements', {
        campaignId: paused.id,
        reason: 'Editorial pick',
      })
      .expect(422);
    expect(inactive.body.error.code).toBe('CAMPAIGN_NOT_ACTIVE');
    const created = await adminClient
      .post('/api/v1/admin/featured-placements', {
        campaignId: c.id,
        sortOrder: 3,
        reason: 'Editorial pick',
      })
      .expect(201);
    expect(created.body.data).toMatchObject({ isPaid: false, live: true, sortOrder: 3 });
    await adminClient
      .post('/api/v1/admin/featured-placements', { campaignId: c.id, reason: 'Editorial pick' })
      .expect(409);
    expect(ids(await discover(anon, `search=${t}&featured=true`).expect(200))).toEqual([c.id]);

    const listed = await adminClient.get('/api/v1/admin/featured-placements').expect(200);
    expect(listed.body.data.some((p: { id: string }) => p.id === created.body.data.id)).toBe(true);
    const removed = await adminClient
      .del(`/api/v1/admin/featured-placements/${created.body.data.id}`, {
        reason: 'Rotation ended',
      })
      .expect(200);
    expect(removed.body.data.live).toBe(false);
    await adminClient
      .del(`/api/v1/admin/featured-placements/${created.body.data.id}`, {
        reason: 'Rotation ended',
      })
      .expect(409);
    expect((await discover(anon, `search=${t}&featured=true`).expect(200)).body.data.total).toBe(0);
    const audits = await h.db.auditLog.findMany({
      where: { entityId: created.body.data.id, entityType: 'featured_placement' },
    });
    expect(audits.map((a) => a.action).sort()).toEqual([
      'featured_placement.created',
      'featured_placement.removed',
    ]);
    expect(audits.every((a) => a.actorType === 'admin')).toBe(true);

    // An admin who belongs to the campaign's organization cannot feature it.
    const r = await h.db.role.findUniqueOrThrow({ where: { key: 'brand_member' } });
    await h.db.organizationMember.create({
      data: { organizationId: owner.orgId, userId: await h.userId(adminEmail), roleId: r.id },
    });
    const own = await makeCampaign(h, owner, { title: `${t} own` });
    await adminClient
      .post('/api/v1/admin/featured-placements', { campaignId: own.id, reason: 'Editorial pick' })
      .expect(403);

    // Categories: create (slug immutable, unique), update, audit.
    await plain.client
      .post('/api/v1/admin/categories', { slug: 'x', name: 'X', reason: 'New vertical' })
      .expect(403);
    const cat = await adminClient
      .post('/api/v1/admin/categories', {
        slug: `cat-${t}`,
        name: 'Created',
        reason: 'New vertical',
      })
      .expect(201);
    await adminClient
      .post('/api/v1/admin/categories', { slug: `cat-${t}`, name: 'Again', reason: 'New vertical' })
      .expect(409);
    await adminClient
      .patch(`/api/v1/admin/categories/${cat.body.data.id}`, { slug: 'renamed', reason: 'Typo' })
      .expect(400);
    const upd = await adminClient
      .patch(`/api/v1/admin/categories/${cat.body.data.id}`, {
        name: 'Renamed',
        isActive: false,
        reason: 'Merged',
      })
      .expect(200);
    expect(upd.body.data).toMatchObject({ slug: `cat-${t}`, name: 'Renamed', isActive: false });
    const pub = await anon.get('/api/v1/campaign-categories').expect(200);
    expect(pub.body.data.some((x: { slug: string }) => x.slug === `cat-${t}`)).toBe(false);
    const adminList = await adminClient.get('/api/v1/admin/categories').expect(200);
    expect(adminList.body.data.some((x: { slug: string }) => x.slug === `cat-${t}`)).toBe(true);
    expect(
      await h.db.auditLog.count({
        where: { entityType: 'campaign_category', entityId: cat.body.data.id },
      }),
    ).toBe(2);

    // Without a recent re-authentication, changes are refused again.
    await h.db.authSession.updateMany({
      where: { userId: await h.userId(adminEmail) },
      data: { reauthenticatedAt: new Date(Date.now() - 3_600_000) },
    });
    const late = await adminClient
      .patch(`/api/v1/admin/categories/${cat.body.data.id}`, { name: 'Late', reason: 'Late' })
      .expect(403);
    expect(late.body.error.code).toBe('REAUTHENTICATION_REQUIRED');
  });
});

describe('simulated platform connections (D-023)', () => {
  it('do not exist when the env gate is off, even with the flag on', async () => {
    await h.setFlag('sandbox.platform_connections', true);
    try {
      const fan = await creator(h);
      await fan.client.get('/api/v1/sandbox/platform-connections').expect(404);
      await fan.client
        .post('/api/v1/sandbox/platform-connections', { platform: 'YOUTUBE' })
        .expect(404);
      await anon.get('/api/v1/sandbox/platform-connections').expect(404);
      expect(await h.db.sandboxPlatformConnection.count()).toBe(0);
    } finally {
      await h.setFlag('sandbox.platform_connections', false);
    }
  });
});
