import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sha256Hex } from '@clipx/utilities';
import { SIMULATED_CONNECTION_LABEL } from '@clipx/contracts';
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

let h: ApiHarness;
let owner: BrandActor;
let anon: TestClient;

beforeAll(async () => {
  // Local/test simulation of platform connections (D-023): env gate + flag.
  h = await setupApi({ SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'true' });
  await h.setFlag('sandbox.platform_connections', true);
  owner = await brand(h, 'Join Brand');
  anon = await h.client();
}, 180_000);
afterAll(async () => h?.close());
beforeEach(() => h.rebuild());

const join = (c: TestClient, id: string) => c.post(`/api/v1/campaigns/${id}/join`, {});
async function connectedCreator(opts: Parameters<typeof creator>[1] = {}): Promise<Actor> {
  const c = await creator(h, opts);
  await connect(h, c.userId, 'YOUTUBE');
  return c;
}
const expectError = (
  res: { status: number; body: { error: { code: string; details: Record<string, unknown> } } },
  status: number,
  code: string,
  reason?: string,
) => {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
  if (reason) expect(res.body.error.details.reason).toBe(reason);
};

describe('platform connection fails closed (D-023)', () => {
  it('rejects joins while the stub is off, even if a simulated row exists', async () => {
    const c = await makeCampaign(h, owner);
    const fan = await connectedCreator();
    await h.setFlag('sandbox.platform_connections', false);
    try {
      expectError(await join(fan.client, c.id), 422, 'SOCIAL_ACCOUNT_NOT_CONNECTED');
    } finally {
      await h.setFlag('sandbox.platform_connections', true);
    }
    // Production-like process: env gate off.
    h.rebuild({ SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'false' });
    try {
      const prodLike = await connectedCreator();
      expectError(await join(prodLike.client, c.id), 422, 'SOCIAL_ACCOUNT_NOT_CONNECTED');
      await prodLike.client.get('/api/v1/sandbox/platform-connections').expect(404);
    } finally {
      h.rebuild({ SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'true' });
    }
    expect(await h.db.campaignMember.count({ where: { campaignId: c.id } })).toBe(0);
  });

  it('joins with a simulated connection and records the rule version and check snapshot', async () => {
    const c = await makeCampaign(h, owner);
    const fan = await connectedCreator();
    const res = await join(fan.client, c.id).expect(201);
    expect(res.body.data).toMatchObject({
      campaignId: c.id,
      status: 'ACTIVE',
      joinedVia: 'OPEN_JOIN',
      acceptedRuleVersionId: c.activeRuleVersionId,
      platformConnection: { source: 'sandbox', simulated: true },
    });
    const m = await h.db.campaignMember.findUniqueOrThrow({ where: { id: res.body.data.id } });
    expect(m.acceptedRuleVersionId).toBe(c.activeRuleVersionId);
    expect(m.joinCheck).toMatchObject({
      platformConnection: { status: 'simulated_connected', source: 'sandbox', simulated: true },
      joinedVia: 'OPEN_JOIN',
    });
    expect(
      await h.db.auditLog.count({ where: { action: 'campaign.member_joined', entityId: m.id } }),
    ).toBe(1);
    expect(
      await h.db.outboxEvent.count({
        where: { topic: 'campaign.member_joined', aggregateId: m.id },
      }),
    ).toBe(1);
    const status = await fan.client.get(`/api/v1/campaigns/${c.id}/membership`).expect(200);
    expect(status.body.data).toMatchObject({ joinStatus: 'joined', membership: { id: m.id } });
    const mine = await fan.client.get('/api/v1/creators/me/campaigns').expect(200);
    expect(mine.body.data[0]).toMatchObject({
      membership: { id: m.id, status: 'ACTIVE' },
      campaign: { id: c.id, slug: c.slug },
    });
    // Real member count on the card.
    const card = await anon.get(`/api/v1/campaigns?search=${encodeURIComponent(c.title)}`);
    expect(card.body.data.items[0].memberCount).toBe(1);
  });
});

describe('MS §17 join checks: one specific error per check', () => {
  it('requires a signed-in, verified creator account', async () => {
    const c = await makeCampaign(h, owner);
    expectError(await join(anon, c.id), 401, 'AUTH_REQUIRED');
    expectError(await join(owner.client, c.id), 403, 'PERMISSION_DENIED');
    const unverified = await h.client();
    const email = `unverified-${Date.now()}@example.com`;
    await unverified
      .post('/api/v1/auth/register', {
        email,
        password: PASSWORD,
        displayName: 'Unverified',
        acceptTerms: true,
      })
      .expect(202);
    await unverified.post('/api/v1/auth/login', { email, password: PASSWORD }).expect(200);
    expectError(await join(unverified, c.id), 403, 'EMAIL_NOT_VERIFIED');
    const fan = await connectedCreator();
    await fan.client.post(`/api/v1/campaigns/${c.id}/join`, { extra: 1 }).expect(400);
    await fan.client.post('/api/v1/campaigns/not-a-uuid/join', {}).expect(400);
  });

  it('campaign status and availability: CAMPAIGN_NOT_ACTIVE', async () => {
    const fan = await connectedCreator();
    const paused = await makeCampaign(h, owner, { status: 'PAUSED' });
    expectError(await join(fan.client, paused.id), 422, 'CAMPAIGN_NOT_ACTIVE', 'status');
    const ended = await makeCampaign(h, owner, { endsAt: new Date(Date.now() - 60_000) });
    expectError(await join(fan.client, ended.id), 422, 'CAMPAIGN_NOT_ACTIVE', 'ended');
    const closed = await makeCampaign(h, owner, {
      submissionDeadlineAt: new Date(Date.now() - 60_000),
    });
    expectError(
      await join(fan.client, closed.id),
      422,
      'CAMPAIGN_NOT_ACTIVE',
      'submissions_closed',
    );
    const unpublished = await makeCampaign(h, owner, { ruleVersion: false });
    expectError(
      await join(fan.client, unpublished.id),
      422,
      'CAMPAIGN_NOT_ACTIVE',
      'rules_unpublished',
    );
    // Not publicly resolvable at all: 404, no existence leak.
    const draft = await makeCampaign(h, owner, { status: 'DRAFT' });
    expectError(await join(fan.client, draft.id), 404, 'NOT_FOUND');
    const scheduled = await makeCampaign(h, owner, { status: 'SCHEDULED' });
    expectError(await join(fan.client, scheduled.id), 404, 'NOT_FOUND');
  });

  it('visibility: APPLICATION_REQUIRED and private campaigns 404 without an invitation', async () => {
    const fan = await connectedCreator();
    const apply = await makeCampaign(h, owner, { visibility: 'APPLICATION_ONLY' });
    expectError(await join(fan.client, apply.id), 422, 'APPLICATION_REQUIRED');
    const priv = await makeCampaign(h, owner, { visibility: 'PRIVATE' });
    expectError(await join(fan.client, priv.id), 404, 'NOT_FOUND');
  });

  it('platform connection: SOCIAL_ACCOUNT_NOT_CONNECTED / UNSUPPORTED_PLATFORM', async () => {
    const c = await makeCampaign(h, owner, { platforms: ['INSTAGRAM'] });
    const fan = await connectedCreator(); // YouTube only
    const res = await join(fan.client, c.id);
    expectError(res, 422, 'SOCIAL_ACCOUNT_NOT_CONNECTED', 'platform_connection');
    expect(res.body.error.details.platforms).toEqual(['INSTAGRAM']);
    await connect(h, fan.userId, 'INSTAGRAM');
    await join(fan.client, c.id).expect(201);
    const tiktok = await makeCampaign(h, owner, { platforms: ['TIKTOK'] });
    expectError(await join(fan.client, tiktok.id), 422, 'UNSUPPORTED_PLATFORM');
  });

  it('geography: CREATOR_NOT_ELIGIBLE', async () => {
    const c = await makeCampaign(h, owner, { requirements: { geoCountries: ['US', 'GB'] } });
    const indian = await connectedCreator({ country: 'IN' });
    expectError(await join(indian.client, c.id), 422, 'CREATOR_NOT_ELIGIBLE', 'geography');
    const uk = await connectedCreator({ country: 'GB' });
    await join(uk.client, c.id).expect(201);
  });

  it('content eligibility (declared languages): CREATOR_NOT_ELIGIBLE', async () => {
    const c = await makeCampaign(h, owner, { requirements: { languages: ['Tamil', 'Telugu'] } });
    const none = await connectedCreator();
    expectError(await join(none.client, c.id), 422, 'CREATOR_NOT_ELIGIBLE', 'content_language');
    const hindi = await connectedCreator({ languages: ['Hindi'] });
    expectError(await join(hindi.client, c.id), 422, 'CREATOR_NOT_ELIGIBLE', 'content_language');
    const tamil = await connectedCreator({ languages: ['tamil'] });
    await join(tamil.client, c.id).expect(201);
  });

  it('account requirements with unknown data fail closed: CREATOR_NOT_ELIGIBLE', async () => {
    const fan = await connectedCreator();
    const followers = await makeCampaign(h, owner, { requirements: { minFollowers: 1000 } });
    const res = await join(fan.client, followers.id);
    expectError(res, 422, 'CREATOR_NOT_ELIGIBLE', 'account_data_unavailable');
    expect(res.body.error.message).toMatch(/account data is unavailable/);
    const account = await makeCampaign(h, owner, {
      requirements: { accountEligibility: 'Accounts older than 6 months' },
    });
    expectError(
      await join(fan.client, account.id),
      422,
      'CREATOR_NOT_ELIGIBLE',
      'account_data_unavailable',
    );
    // min_followers = 0 is no requirement.
    const zero = await makeCampaign(h, owner, { requirements: { minFollowers: 0 } });
    await join(fan.client, zero.id).expect(201);
  });

  it('creator capacity: CREATOR_NOT_ELIGIBLE when max creators is reached', async () => {
    const c = await makeCampaign(h, owner, { maxCreators: 1 });
    const first = await connectedCreator();
    const second = await connectedCreator();
    await join(first.client, c.id).expect(201);
    expectError(await join(second.client, c.id), 422, 'CREATOR_NOT_ELIGIBLE', 'capacity');
    // Leaving frees the seat.
    await first.client.post(`/api/v1/campaigns/${c.id}/leave`, {}).expect(200);
    await join(second.client, c.id).expect(201);
  });

  it('membership duplication: ALREADY_JOINED; removed creators cannot rejoin', async () => {
    const c = await makeCampaign(h, owner);
    const fan = await connectedCreator();
    await join(fan.client, c.id).expect(201);
    expectError(await join(fan.client, c.id), 409, 'ALREADY_JOINED');
    await h.db.campaignMember.updateMany({
      where: { campaignId: c.id, creatorId: fan.userId },
      data: { status: 'REMOVED', removedReason: 'test' },
    });
    expectError(await join(fan.client, c.id), 422, 'CREATOR_NOT_ELIGIBLE', 'removed');
  });
});

describe('membership lifecycle and concurrency', () => {
  it('concurrent duplicate joins create exactly one membership', async () => {
    const c = await makeCampaign(h, owner);
    const fan = await connectedCreator();
    const results = await Promise.all(Array.from({ length: 6 }, () => join(fan.client, c.id)));
    const codes = results.map((r) => r.status).sort();
    expect(codes).toEqual([201, 409, 409, 409, 409, 409]);
    expect(
      results.filter((r) => r.status === 409).every((r) => r.body.error.code === 'ALREADY_JOINED'),
    ).toBe(true);
    expect(await h.db.campaignMember.count({ where: { campaignId: c.id } })).toBe(1);
  });

  it('concurrent joins never exceed capacity', async () => {
    const c = await makeCampaign(h, owner, { maxCreators: 2 });
    const fans = [];
    for (let i = 0; i < 5; i++) fans.push(await connectedCreator());
    const results = await Promise.all(fans.map((f) => join(f.client, c.id)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    expect(
      results
        .filter((r) => r.status !== 201)
        .every((r) => r.status === 422 && r.body.error.details.reason === 'capacity'),
    ).toBe(true);
    expect(await h.db.campaignMember.count({ where: { campaignId: c.id, status: 'ACTIVE' } })).toBe(
      2,
    );
  });

  it('leave sets LEFT and re-joining re-activates the same row', async () => {
    const c = await makeCampaign(h, owner);
    const fan = await connectedCreator();
    const joined = await join(fan.client, c.id).expect(201);
    await anon.post(`/api/v1/campaigns/${c.id}/leave`, {}).expect(401);
    const left = await fan.client
      .post(`/api/v1/campaigns/${c.id}/leave`, { reason: 'busy' })
      .expect(200);
    expect(left.body.data).toMatchObject({ status: 'LEFT', id: joined.body.data.id });
    expect(left.body.data.leftAt).not.toBeNull();
    await fan.client.post(`/api/v1/campaigns/${c.id}/leave`, {}).expect(409);
    const again = await join(fan.client, c.id).expect(201);
    expect(again.body.data.id).toBe(joined.body.data.id);
    expect(again.body.data.status).toBe('ACTIVE');
    expect(again.body.data.version).toBe(3);
    const other = await connectedCreator();
    await other.client.post(`/api/v1/campaigns/${c.id}/leave`, {}).expect(404);
    expect(
      await h.db.auditLog.count({
        where: { entityId: joined.body.data.id, action: { startsWith: 'campaign.member_' } },
      }),
    ).toBe(3);
  });

  it('GET membership returns the primary action and its blocker', async () => {
    const c = await makeCampaign(h, owner, { requirements: { geoCountries: ['US'] } });
    const fan = await connectedCreator({ country: 'IN' });
    await anon.get(`/api/v1/campaigns/${c.id}/membership`).expect(401);
    const res = await fan.client.get(`/api/v1/campaigns/${c.id}/membership`).expect(200);
    expect(res.body.data).toMatchObject({
      membership: null,
      application: null,
      joinStatus: 'not_eligible',
      joinBlocker: { code: 'CREATOR_NOT_ELIGIBLE', reason: 'geography' },
    });
    const priv = await makeCampaign(h, owner, { visibility: 'PRIVATE' });
    await fan.client.get(`/api/v1/campaigns/${priv.id}/membership`).expect(404);
  });
});

describe('joinable discovery filter mirrors the join checks', () => {
  it('returns only campaigns the viewer could join now', async () => {
    const t = `jn${Date.now().toString(36)}`;
    const ok = await makeCampaign(h, owner, { title: `${t} ok` });
    const insta = await makeCampaign(h, owner, { title: `${t} insta`, platforms: ['INSTAGRAM'] });
    const geo = await makeCampaign(h, owner, {
      title: `${t} geo`,
      requirements: { geoCountries: ['US'] },
    });
    const followers = await makeCampaign(h, owner, {
      title: `${t} followers`,
      requirements: { minFollowers: 10 },
    });
    const apply = await makeCampaign(h, owner, {
      title: `${t} apply`,
      visibility: 'APPLICATION_ONLY',
    });
    const full = await makeCampaign(h, owner, { title: `${t} full`, maxCreators: 1 });
    const mine = await makeCampaign(h, owner, { title: `${t} mine` });
    const tiktok = await makeCampaign(h, owner, { title: `${t} tiktok`, platforms: ['TIKTOK'] });
    const fan = await connectedCreator({ country: 'IN' });
    const someone = await connectedCreator();
    await join(someone.client, full.id).expect(201);
    await join(fan.client, mine.id).expect(201);

    const res = await fan.client.get(`/api/v1/campaigns?search=${t}&joinable=true`).expect(200);
    const items = res.body.data.items as { id: string; joinStatus: string }[];
    expect(items.map((i) => i.id)).toEqual([ok.id]);
    expect(items.every((i) => i.joinStatus === 'eligible_to_join')).toBe(true);
    // Consistency: everything else on the unfiltered list is not "eligible_to_join".
    const all = await fan.client.get(`/api/v1/campaigns?search=${t}`).expect(200);
    for (const card of all.body.data.items as { id: string; joinStatus: string }[]) {
      expect(card.joinStatus === 'eligible_to_join', card.id).toBe(card.id === ok.id);
    }
    // Anonymous: campaign-level checks only (status, capacity, unverifiable requirements).
    const pub = await anon.get(`/api/v1/campaigns?search=${t}&joinable=true`).expect(200);
    expect(new Set(pub.body.data.items.map((i: { id: string }) => i.id))).toEqual(
      new Set([ok.id, insta.id, geo.id, mine.id]),
    );
    // Brand accounts can never join.
    const brandView = await owner.client
      .get(`/api/v1/campaigns?search=${t}&joinable=true`)
      .expect(200);
    expect(brandView.body.data.total).toBe(0);
    const anonAll = await anon.get(`/api/v1/campaigns?search=${t}`).expect(200);
    const anonStatus = new Map(
      anonAll.body.data.items.map((i: { id: string; joinStatus: string }) => [i.id, i.joinStatus]),
    );
    expect(anonStatus.get(tiktok.id)).toBe('not_eligible');
    expect(anonStatus.get(followers.id)).toBe('not_eligible');
    expect(anonStatus.get(apply.id)).toBe('sign_in_required');
  });
});

describe('private campaign invitations (MS §17)', () => {
  it('are absent from discovery and 404 for outsiders', async () => {
    const t = `pv${Date.now().toString(36)}`;
    const priv = await makeCampaign(h, owner, { title: `${t} secret`, visibility: 'PRIVATE' });
    const fan = await connectedCreator();
    for (const c of [anon, fan.client, owner.client]) {
      const res = await c.get(`/api/v1/campaigns?search=${t}`).expect(200);
      expect(res.body.data.total).toBe(0);
    }
    await fan.client.get(`/api/v1/campaigns/${priv.id}/membership`).expect(404);
    await fan.client.post(`/api/v1/creators/me/bookmarks/${priv.id}`).expect(404);
    expectError(await join(fan.client, priv.id), 404, 'NOT_FOUND');
  });

  it('LINK invitations: token stored hashed, returned once, uses enforced atomically', async () => {
    const priv = await makeCampaign(h, owner, { visibility: 'PRIVATE' });
    const created = await owner.client
      .post(`/api/v1/campaigns/${priv.id}/invitations`, { type: 'LINK', maxUses: 2 })
      .expect(201);
    const token = created.body.data.token as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(created.headers['cache-control']).toBe('no-store');
    const row = await h.db.campaignInvitation.findUniqueOrThrow({
      where: { id: created.body.data.id },
    });
    expect(row.tokenHash).toBe(sha256Hex(token));
    expect(JSON.stringify(row)).not.toContain(token);
    const audits = await h.db.auditLog.findMany({ where: { entityId: row.id } });
    expect(JSON.stringify(audits)).not.toContain(token);
    const list = await owner.client.get(`/api/v1/campaigns/${priv.id}/invitations`).expect(200);
    expect(list.body.data[0]).toMatchObject({ id: row.id, type: 'LINK', useCount: 0, maxUses: 2 });
    expect(list.body.data[0].token).toBeUndefined();

    // Four creators race for two uses.
    const fans = [];
    for (let i = 0; i < 4; i++) fans.push(await connectedCreator());
    const results = await Promise.all(
      fans.map((f) => f.client.post(`/api/v1/campaign-invitations/${token}/accept`, {})),
    );
    const winners = results.filter((r) => r.status === 201);
    expect(winners).toHaveLength(2);
    expect(winners[0]!.body.data.membership.joinedVia).toBe('INVITATION');
    expect(
      results.filter((r) => r.status !== 201).every((r) => r.body.error.code === 'INVALID_TOKEN'),
    ).toBe(true);
    const after = await h.db.campaignInvitation.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.useCount).toBe(2);
    expect(await h.db.campaignMember.count({ where: { campaignId: priv.id } })).toBe(2);
    // A member can now see the private campaign.
    const winner = fans[results.findIndex((r) => r.status === 201)]!;
    const ms = await winner.client.get(`/api/v1/campaigns/${priv.id}/membership`).expect(200);
    expect(ms.body.data.joinStatus).toBe('joined');
  });

  it('rejects expired, revoked and unknown invitation tokens', async () => {
    const priv = await makeCampaign(h, owner, { visibility: 'PRIVATE' });
    const fan = await connectedCreator();
    const mk = async () =>
      (
        await owner.client
          .post(`/api/v1/campaigns/${priv.id}/invitations`, { type: 'LINK', expiresInDays: 1 })
          .expect(201)
      ).body.data as { id: string; token: string };
    const expired = await mk();
    await h.db.campaignInvitation.update({
      where: { id: expired.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expectError(
      await fan.client.post(`/api/v1/campaign-invitations/${expired.token}/accept`, {}),
      400,
      'INVALID_TOKEN',
    );
    const listed = await owner.client.get(`/api/v1/campaigns/${priv.id}/invitations`).expect(200);
    expect(listed.body.data.find((i: { id: string }) => i.id === expired.id).status).toBe(
      'EXPIRED',
    );

    const revoked = await mk();
    const rv = await owner.client
      .del(`/api/v1/campaigns/${priv.id}/invitations/${revoked.id}`)
      .expect(200);
    expect(rv.body.data.status).toBe('REVOKED');
    await owner.client.del(`/api/v1/campaigns/${priv.id}/invitations/${revoked.id}`).expect(409);
    expectError(
      await fan.client.post(`/api/v1/campaign-invitations/${revoked.token}/accept`, {}),
      400,
      'INVALID_TOKEN',
    );
    expectError(
      await fan.client.post(`/api/v1/campaign-invitations/${'x'.repeat(43)}/accept`, {}),
      400,
      'INVALID_TOKEN',
    );
    // Brand accounts cannot accept; the link still works for creators afterwards.
    const valid = await mk();
    await owner.client.post(`/api/v1/campaign-invitations/${valid.token}/accept`, {}).expect(403);
    expect(await h.db.campaignMember.count({ where: { campaignId: priv.id } })).toBe(0);
    // Declining a shared link changes nothing for others.
    await fan.client.post(`/api/v1/campaign-invitations/${valid.token}/decline`, {}).expect(200);
    await fan.client.post(`/api/v1/campaign-invitations/${valid.token}/accept`, {}).expect(201);
  });

  it('a join through a link still runs the MS §17 checks without consuming a use', async () => {
    const priv = await makeCampaign(h, owner, {
      visibility: 'PRIVATE',
      requirements: { geoCountries: ['US'] },
    });
    const link = await owner.client
      .post(`/api/v1/campaigns/${priv.id}/invitations`, { type: 'LINK', maxUses: 1 })
      .expect(201);
    const fan = await connectedCreator({ country: 'IN' });
    expectError(
      await fan.client.post(`/api/v1/campaign-invitations/${link.body.data.token}/accept`, {}),
      422,
      'CREATOR_NOT_ELIGIBLE',
      'geography',
    );
    const row = await h.db.campaignInvitation.findUniqueOrThrow({
      where: { id: link.body.data.id },
    });
    expect(row.useCount).toBe(0);
  });

  it('ASSIGNED invitations: notify the creator, grant visibility, accept by joining', async () => {
    const priv = await makeCampaign(h, owner, { visibility: 'PRIVATE' });
    const handle = `inv_${Date.now().toString(36)}`;
    const fan = await creator(h, { handle });
    await connect(h, fan.userId);
    await owner.client
      .post(`/api/v1/campaigns/${priv.id}/invitations`, {
        type: 'ASSIGNED',
        creatorHandle: 'nobody_here',
      })
      .expect(404);
    const inv = await owner.client
      .post(`/api/v1/campaigns/${priv.id}/invitations`, {
        type: 'ASSIGNED',
        creatorHandle: handle.toUpperCase(),
      })
      .expect(201);
    expect(inv.body.data).toMatchObject({
      type: 'ASSIGNED',
      status: 'PENDING',
      creator: { id: fan.userId, handle },
    });
    expect(inv.body.data.token).toBeUndefined();
    await owner.client
      .post(`/api/v1/campaigns/${priv.id}/invitations`, { type: 'ASSIGNED', creatorHandle: handle })
      .expect(409);
    const note = await h.db.notification.findFirstOrThrow({
      where: { userId: fan.userId, type: 'campaign_invitation' },
    });
    expect(note.data).toMatchObject({ campaignId: priv.id, invitationId: inv.body.data.id });
    expect(
      await h.db.outboxEvent.count({
        where: { topic: 'email.notification', aggregateId: fan.userId },
      }),
    ).toBeGreaterThan(0);

    const ms = await fan.client.get(`/api/v1/campaigns/${priv.id}/membership`).expect(200);
    expect(ms.body.data).toMatchObject({
      joinStatus: 'invited',
      invitation: { id: inv.body.data.id },
    });
    const joined = await join(fan.client, priv.id).expect(201);
    expect(joined.body.data.joinedVia).toBe('INVITATION');
    const row = await h.db.campaignInvitation.findUniqueOrThrow({
      where: { id: inv.body.data.id },
    });
    expect(row).toMatchObject({ status: 'ACCEPTED', useCount: 1 });
    const member = await h.db.campaignMember.findUniqueOrThrow({
      where: { id: joined.body.data.id },
    });
    expect(member.invitationId).toBe(row.id);
    // Already a member: cannot be invited again.
    await owner.client
      .post(`/api/v1/campaigns/${priv.id}/invitations`, { type: 'ASSIGNED', creatorHandle: handle })
      .expect(409);
  });

  it('ASSIGNED invitations can be declined by id only by the invited creator', async () => {
    const priv = await makeCampaign(h, owner, { visibility: 'PRIVATE' });
    const handle = `dec_${Date.now().toString(36)}`;
    const fan = await creator(h, { handle });
    const stranger = await creator(h);
    const inv = await owner.client
      .post(`/api/v1/campaigns/${priv.id}/invitations`, { type: 'ASSIGNED', creatorHandle: handle })
      .expect(201);
    const id = inv.body.data.id as string;
    await stranger.client.post(`/api/v1/campaign-invitations/${id}/decline`, {}).expect(404);
    await stranger.client.post(`/api/v1/campaign-invitations/${id}/accept`, {}).expect(404);
    const res = await fan.client.post(`/api/v1/campaign-invitations/${id}/decline`, {}).expect(200);
    expect(res.body.data.status).toBe('DECLINED');
    expectError(
      await fan.client.post(`/api/v1/campaign-invitations/${id}/accept`, {}),
      400,
      'INVALID_TOKEN',
    );
    // Declined: the campaign is invisible again.
    await fan.client.get(`/api/v1/campaigns/${priv.id}/membership`).expect(404);
  });

  it('invitation management needs campaign:invitations:manage in the owning org', async () => {
    const priv = await makeCampaign(h, owner, { visibility: 'PRIVATE' });
    const pub = await makeCampaign(h, owner);
    const other = await brand(h, 'Other Brand');
    const analyst = await orgMember(h, owner.orgId, 'brand_analyst');
    await other.client
      .post(`/api/v1/campaigns/${priv.id}/invitations`, { type: 'LINK' })
      .expect(404);
    await other.client.get(`/api/v1/campaigns/${priv.id}/invitations`).expect(404);
    await analyst.client
      .post(`/api/v1/campaigns/${priv.id}/invitations`, { type: 'LINK' })
      .expect(403);
    const conflict = await owner.client
      .post(`/api/v1/campaigns/${pub.id}/invitations`, { type: 'LINK' })
      .expect(409);
    expect(conflict.body.error.code).toBe('CONFLICT');
    await owner.client
      .post(`/api/v1/campaigns/${priv.id}/invitations`, { type: 'LINK', expiresInDays: 31 })
      .expect(400);
    await owner.client
      .post(`/api/v1/campaigns/${priv.id}/invitations`, { type: 'BOTH' })
      .expect(400);
    const inv = await owner.client
      .post(`/api/v1/campaigns/${priv.id}/invitations`, { type: 'LINK' })
      .expect(201);
    await other.client
      .del(`/api/v1/campaigns/${priv.id}/invitations/${inv.body.data.id}`)
      .expect(404);
    expect(
      await h.db.auditLog.count({
        where: { entityId: inv.body.data.id, action: 'campaign.invitation_created' },
      }),
    ).toBe(1);
  });

  it('audits creation and revocation with actor, from/to and the request id (criterion 20)', async () => {
    const priv = await makeCampaign(h, owner, { visibility: 'PRIVATE' });
    const created = await owner.client
      .post(`/api/v1/campaigns/${priv.id}/invitations`, { type: 'LINK', maxUses: 3 })
      .expect(201);
    const id = created.body.data.id as string;
    const a1 = await h.db.auditLog.findFirstOrThrow({
      where: { entityId: id, action: 'campaign.invitation_created' },
    });
    expect(a1.requestId).toBeTruthy();
    expect(a1.requestId).toBe(created.headers['x-request-id']);

    const revoked = await owner.client
      .del(`/api/v1/campaigns/${priv.id}/invitations/${id}`)
      .expect(200);
    const a2 = await h.db.auditLog.findFirstOrThrow({
      where: { entityId: id, action: 'campaign.invitation_revoked' },
    });
    expect(a2).toMatchObject({
      entityType: 'campaign_invitation',
      actorUserId: owner.userId,
      actorType: 'user',
      organizationId: owner.orgId,
      before: { status: 'PENDING' },
      after: { status: 'REVOKED' },
    });
    expect(a2.requestId).toBeTruthy();
    expect(a2.requestId).toBe(revoked.headers['x-request-id']);
    // A refused second revoke writes nothing.
    await owner.client.del(`/api/v1/campaigns/${priv.id}/invitations/${id}`).expect(409);
    expect(
      await h.db.auditLog.count({ where: { entityId: id, action: 'campaign.invitation_revoked' } }),
    ).toBe(1);
  });
});

describe('simulated platform connection routes (D-023)', () => {
  it('404 while the flag is off; creators only; enabled platforms only; no account data', async () => {
    const fan = await creator(h);
    await h.setFlag('sandbox.platform_connections', false);
    try {
      await fan.client.get('/api/v1/sandbox/platform-connections').expect(404);
    } finally {
      await h.setFlag('sandbox.platform_connections', true);
    }
    await anon.get('/api/v1/sandbox/platform-connections').expect(401);
    await owner.client.get('/api/v1/sandbox/platform-connections').expect(403);
    const created = await fan.client
      .post('/api/v1/sandbox/platform-connections', { platform: 'YOUTUBE' })
      .expect(201);
    expect(created.body.data).toEqual({
      platform: 'YOUTUBE',
      status: 'simulated_connected',
      simulated: true,
      label: SIMULATED_CONNECTION_LABEL,
      createdAt: expect.any(String),
    });
    await fan.client
      .post('/api/v1/sandbox/platform-connections', { platform: 'YOUTUBE' })
      .expect(201);
    const tiktok = await fan.client
      .post('/api/v1/sandbox/platform-connections', { platform: 'TIKTOK' })
      .expect(422);
    expect(tiktok.body.error.code).toBe('UNSUPPORTED_PLATFORM');
    await fan.client
      .post('/api/v1/sandbox/platform-connections', { platform: 'YOUTUBE', handle: '@me' })
      .expect(400);
    const list = await fan.client.get('/api/v1/sandbox/platform-connections').expect(200);
    expect(list.body.data).toMatchObject({ simulated: true, label: SIMULATED_CONNECTION_LABEL });
    expect(list.body.data.connections).toHaveLength(1);
    const rows = await h.db.sandboxPlatformConnection.findMany({
      where: { creatorId: fan.userId },
    });
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]!).sort()).toEqual(
      ['appEnv', 'createdAt', 'creatorId', 'id', 'isSimulated', 'platform', 'status'].sort(),
    );
    expect(rows[0]).toMatchObject({ isSimulated: true, appEnv: 'test' });
    // The simulated connection lets the creator join.
    const c = await makeCampaign(h, owner);
    await join(fan.client, c.id).expect(201);
    await fan.client.del('/api/v1/sandbox/platform-connections/youtube').expect(204);
    await fan.client.del('/api/v1/sandbox/platform-connections/youtube').expect(404);
    expect(
      await h.db.auditLog.count({
        where: { entityType: 'sandbox_platform_connection', actorUserId: fan.userId },
      }),
    ).toBe(2);
  });
});
