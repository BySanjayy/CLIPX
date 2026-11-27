import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setupApi, type ApiHarness, type TestClient } from './test-helpers';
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
  h = await setupApi({ SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'true' });
  await h.setFlag('sandbox.platform_connections', true);
  owner = await brand(h, 'Apply Brand');
  anon = await h.client();
}, 180_000);
afterAll(async () => h?.close());
beforeEach(() => h.rebuild());

let keySeq = 0;
const key = () => `key-${Date.now()}-${++keySeq}`;
const body = (extra: object = {}) => ({
  message: 'I make short gaming clips every week.',
  portfolioUrls: ['https://example.com/me'],
  relevantPlatform: 'YOUTUBE',
  experience: 'Two years of clipping',
  answers: ['Weekly', 'Hindi and English'],
  ...extra,
});
const QUESTIONS = ['How often do you post?', 'Which languages do you create in?'];

async function applicant(): Promise<Actor> {
  const c = await creator(h);
  await connect(h, c.userId, 'YOUTUBE');
  return c;
}
const apply = (c: TestClient, campaignId: string, b: object = body(), k = key()) =>
  c.post(`/api/v1/campaigns/${campaignId}/applications`, b, { 'Idempotency-Key': k });
const appCampaign = (extra: Parameters<typeof makeCampaign>[2] = {}) =>
  makeCampaign(h, owner, {
    visibility: 'APPLICATION_ONLY',
    applicationQuestions: QUESTIONS,
    ...extra,
  });

describe('A1: apply (STATE_MACHINES §2)', () => {
  it('creates a PENDING application, notifies org owners/admins, and is idempotent', async () => {
    const c = await appCampaign();
    const admin = await orgMember(h, owner.orgId, 'brand_admin');
    const analyst = await orgMember(h, owner.orgId, 'brand_analyst');
    const fan = await applicant();
    await fan.client.post(`/api/v1/campaigns/${c.id}/applications`, body()).expect(400);
    const k = key();
    const res = await apply(fan.client, c.id, body(), k).expect(201);
    expect(res.body.data).toMatchObject({
      campaignId: c.id,
      status: 'PENDING',
      version: 1,
      message: body().message,
      portfolioUrls: ['https://example.com/me'],
      relevantPlatform: 'YOUTUBE',
      answers: [
        { question: QUESTIONS[0], answer: 'Weekly' },
        { question: QUESTIONS[1], answer: 'Hindi and English' },
      ],
      creator: { id: fan.userId },
      campaign: { id: c.id, status: 'ACTIVE' },
    });
    // Persisted in PostgreSQL.
    const row = await h.db.campaignApplication.findUniqueOrThrow({
      where: { id: res.body.data.id },
    });
    expect(row).toMatchObject({ status: 'PENDING', creatorId: fan.userId, campaignId: c.id });

    // Replay: same key + payload returns the stored result; different payload conflicts.
    const replay = await apply(fan.client, c.id, body(), k).expect(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body.data.id).toBe(res.body.data.id);
    const conflict = await apply(fan.client, c.id, body({ experience: 'changed' }), k).expect(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');

    // Second PENDING application (new key) is rejected.
    const second = await apply(fan.client, c.id).expect(409);
    expect(second.body.error.code).toBe('CONFLICT');
    expect(
      await h.db.campaignApplication.count({ where: { campaignId: c.id, creatorId: fan.userId } }),
    ).toBe(1);

    const notified = await h.db.notification.findMany({
      where: { type: 'campaign_application_received', dedupeKey: { endsWith: res.body.data.id } },
    });
    expect(new Set(notified.map((n) => n.userId))).toEqual(new Set([owner.userId, admin.userId]));
    expect(notified.some((n) => n.userId === analyst.userId)).toBe(false);
    expect(
      await h.db.auditLog.count({
        where: { action: 'campaign.application_created', entityId: res.body.data.id },
      }),
    ).toBe(1);
    const mine = await fan.client.get('/api/v1/creators/me/applications').expect(200);
    expect(mine.body.data.map((a: { id: string }) => a.id)).toEqual([res.body.data.id]);
  });

  it('concurrent duplicate applications leave exactly one PENDING row', async () => {
    const c = await appCampaign();
    const fan = await applicant();
    const results = await Promise.all(Array.from({ length: 4 }, () => apply(fan.client, c.id)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    expect(
      await h.db.campaignApplication.count({ where: { campaignId: c.id, status: 'PENDING' } }),
    ).toBe(1);
  });

  it('validates the payload against the campaign questions and platforms', async () => {
    const c = await appCampaign();
    const fan = await applicant();
    const cases: [object, string][] = [
      [body({ answers: ['only one'] }), 'answers'],
      [body({ portfolioUrls: ['javascript:alert(1)'] }), 'portfolioUrls.0'],
      [body({ portfolioUrls: ['ftp://example.com/x'] }), 'portfolioUrls.0'],
      [body({ relevantPlatform: 'INSTAGRAM' }), 'relevantPlatform'],
      [body({ message: 'short' }), 'message'],
      [body({ unknown: true }), '_'],
    ];
    for (const [b, field] of cases) {
      const res = await apply(fan.client, c.id, b).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      if (field !== '_') expect(Object.keys(res.body.error.details.fields)).toContain(field);
    }
    expect(await h.db.campaignApplication.count({ where: { campaignId: c.id } })).toBe(0);
  });

  it('applies only to accepting application-only campaigns, by eligible creators', async () => {
    const fan = await applicant();
    const open = await makeCampaign(h, owner);
    expect((await apply(fan.client, open.id).expect(409)).body.error.code).toBe('CONFLICT');
    const paused = await appCampaign({ status: 'PAUSED' });
    expect((await apply(fan.client, paused.id).expect(422)).body.error.code).toBe(
      'CAMPAIGN_NOT_ACTIVE',
    );
    const geo = await appCampaign({ requirements: { geoCountries: ['US'] } });
    const g = await apply(fan.client, geo.id).expect(422);
    expect(g.body.error).toMatchObject({
      code: 'CREATOR_NOT_ELIGIBLE',
      details: { reason: 'geography' },
    });
    const unconnected = await creator(h);
    const u = await apply(unconnected.client, (await appCampaign()).id).expect(422);
    expect(u.body.error.code).toBe('SOCIAL_ACCOUNT_NOT_CONNECTED');
    await apply(owner.client, (await appCampaign()).id).expect(403);
    await apply(anon, (await appCampaign()).id).expect(401);
    const priv = await makeCampaign(h, owner, { visibility: 'PRIVATE' });
    await apply(fan.client, priv.id).expect(404);
  });
});

describe('A2-A4: decide and withdraw', () => {
  it('A2 accept creates the membership atomically and notifies the creator', async () => {
    const c = await appCampaign();
    const fan = await applicant();
    const created = await apply(fan.client, c.id).expect(201);
    const id = created.body.data.id as string;
    const stale = await owner.client
      .post(`/api/v1/applications/${id}/accept`, { expectedVersion: 9 })
      .expect(409);
    expect(stale.body.error.details.currentVersion).toBe(1);
    await owner.client.post(`/api/v1/applications/${id}/accept`, {}).expect(400);
    const res = await owner.client
      .post(`/api/v1/applications/${id}/accept`, { expectedVersion: 1 })
      .expect(200);
    expect(res.body.data).toMatchObject({ status: 'ACCEPTED', version: 2 });
    expect(res.body.data.decidedAt).not.toBeNull();
    const m = await h.db.campaignMember.findUniqueOrThrow({
      where: { campaignId_creatorId: { campaignId: c.id, creatorId: fan.userId } },
    });
    expect(m).toMatchObject({
      status: 'ACTIVE',
      joinedVia: 'APPLICATION',
      applicationId: id,
      acceptedRuleVersionId: c.activeRuleVersionId,
    });
    const n = await h.db.notification.findFirstOrThrow({
      where: { userId: fan.userId, type: 'application_accepted' },
    });
    expect(n.data).toMatchObject({ campaignId: c.id, applicationId: id });
    expect(
      await h.db.auditLog.count({
        where: { action: 'campaign.application_accepted', entityId: id },
      }),
    ).toBe(1);
    // Terminal: any further decision is a conflict.
    await owner.client
      .post(`/api/v1/applications/${id}/accept`, { expectedVersion: 2 })
      .expect(409);
    await owner.client
      .post(`/api/v1/applications/${id}/decline`, { expectedVersion: 2 })
      .expect(409);
    await fan.client.post(`/api/v1/applications/${id}/withdraw`, {}).expect(409);
    const ms = await fan.client.get(`/api/v1/campaigns/${c.id}/membership`).expect(200);
    expect(ms.body.data).toMatchObject({
      joinStatus: 'joined',
      application: { id, status: 'ACCEPTED' },
    });
    const mine = await fan.client.get('/api/v1/creators/me/campaigns?status=ACTIVE').expect(200);
    expect(mine.body.data[0].membership.joinedVia).toBe('APPLICATION');
  });

  it('concurrent accepts: exactly one succeeds and one membership exists', async () => {
    const c = await appCampaign();
    const fan = await applicant();
    const id = (await apply(fan.client, c.id).expect(201)).body.data.id as string;
    const admin = await orgMember(h, owner.orgId, 'brand_admin');
    const results = await Promise.all([
      owner.client.post(`/api/v1/applications/${id}/accept`, { expectedVersion: 1 }),
      admin.client.post(`/api/v1/applications/${id}/accept`, { expectedVersion: 1 }),
      owner.client.post(`/api/v1/applications/${id}/accept`, { expectedVersion: 1 }),
      admin.client.post(`/api/v1/applications/${id}/decline`, { expectedVersion: 1 }),
    ]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    const final = await h.db.campaignApplication.findUniqueOrThrow({ where: { id } });
    expect(final.version).toBe(2);
    expect(await h.db.campaignMember.count({ where: { campaignId: c.id } })).toBe(
      final.status === 'ACCEPTED' ? 1 : 0,
    );
  });

  it('accept re-runs the join checks for the applicant (fail closed, capacity, status)', async () => {
    const c = await appCampaign({ maxCreators: 1 });
    const a = await applicant();
    const b = await applicant();
    const idA = (await apply(a.client, c.id).expect(201)).body.data.id as string;
    const idB = (await apply(b.client, c.id).expect(201)).body.data.id as string;

    // Applicant's platform connection disappears: SOCIAL_ACCOUNT_NOT_CONNECTED, still PENDING.
    await h.db.sandboxPlatformConnection.deleteMany({ where: { creatorId: a.userId } });
    const nc = await owner.client
      .post(`/api/v1/applications/${idA}/accept`, { expectedVersion: 1 })
      .expect(422);
    expect(nc.body.error.code).toBe('SOCIAL_ACCOUNT_NOT_CONNECTED');
    expect((await h.db.campaignApplication.findUniqueOrThrow({ where: { id: idA } })).status).toBe(
      'PENDING',
    );
    await connect(h, a.userId);

    // Creator status: a suspended applicant is not eligible.
    await h.db.user.update({ where: { id: a.userId }, data: { status: 'suspended' } });
    const susp = await owner.client
      .post(`/api/v1/applications/${idA}/accept`, { expectedVersion: 1 })
      .expect(422);
    expect(susp.body.error).toMatchObject({
      code: 'CREATOR_NOT_ELIGIBLE',
      details: { reason: 'account_inactive' },
    });
    await h.db.user.update({ where: { id: a.userId }, data: { status: 'active' } });

    await owner.client
      .post(`/api/v1/applications/${idA}/accept`, { expectedVersion: 1 })
      .expect(200);
    const full = await owner.client
      .post(`/api/v1/applications/${idB}/accept`, { expectedVersion: 1 })
      .expect(422);
    expect(full.body.error.details.reason).toBe('capacity');

    await h.db.campaign.update({ where: { id: c.id }, data: { status: 'PAUSED' } });
    const paused = await owner.client
      .post(`/api/v1/applications/${idB}/accept`, { expectedVersion: 1 })
      .expect(422);
    expect(paused.body.error.code).toBe('CAMPAIGN_NOT_ACTIVE');
    // Declining still works while paused.
    await owner.client
      .post(`/api/v1/applications/${idB}/decline`, { expectedVersion: 1 })
      .expect(200);
  });

  it('A3 decline records the reason and notifies the creator', async () => {
    const c = await appCampaign();
    const fan = await applicant();
    const id = (await apply(fan.client, c.id).expect(201)).body.data.id as string;
    const res = await owner.client
      .post(`/api/v1/applications/${id}/decline`, {
        expectedVersion: 1,
        reason: 'Looking for Tamil creators',
      })
      .expect(200);
    expect(res.body.data).toMatchObject({
      status: 'DECLINED',
      declineReason: 'Looking for Tamil creators',
    });
    expect(
      await h.db.notification.count({
        where: { userId: fan.userId, type: 'application_declined' },
      }),
    ).toBe(1);
    expect(await h.db.campaignMember.count({ where: { campaignId: c.id } })).toBe(0);
    const seen = await fan.client.get(`/api/v1/applications/${id}`).expect(200);
    expect(seen.body.data.declineReason).toBe('Looking for Tamil creators');
    // Re-applying after a decline creates a new application.
    await apply(fan.client, c.id).expect(201);
  });

  it('A4 withdraw: applicant only; terminal afterwards; can re-apply', async () => {
    const c = await appCampaign();
    const fan = await applicant();
    const other = await applicant();
    const id = (await apply(fan.client, c.id).expect(201)).body.data.id as string;
    await other.client.post(`/api/v1/applications/${id}/withdraw`, {}).expect(404);
    await owner.client.post(`/api/v1/applications/${id}/withdraw`, {}).expect(404);
    await fan.client
      .post(`/api/v1/applications/${id}/withdraw`, { expectedVersion: 5 })
      .expect(409);
    const res = await fan.client.post(`/api/v1/applications/${id}/withdraw`, {}).expect(200);
    expect(res.body.data.status).toBe('WITHDRAWN');
    await fan.client.post(`/api/v1/applications/${id}/withdraw`, {}).expect(409);
    await owner.client
      .post(`/api/v1/applications/${id}/accept`, { expectedVersion: 2 })
      .expect(409);
    const again = await apply(fan.client, c.id).expect(201);
    expect(again.body.data.id).not.toBe(id);
    const listed = await fan.client
      .get('/api/v1/creators/me/applications?status=WITHDRAWN')
      .expect(200);
    expect(listed.body.data.map((a: { id: string }) => a.id)).toEqual([id]);
  });

  it('refuses accept, decline and withdraw from every terminal state (STATE_MACHINES §2)', async () => {
    const c = await appCampaign();
    const fan = await applicant();
    for (const status of ['ACCEPTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED'] as const) {
      const id = (await apply(fan.client, c.id).expect(201)).body.data.id as string;
      // Terminal state set directly in PostgreSQL; the version stays current.
      await h.db.campaignApplication.update({ where: { id }, data: { status } });
      const attempts: [string, TestClient, object][] = [
        ['accept', owner.client, { expectedVersion: 1 }],
        ['decline', owner.client, { expectedVersion: 1 }],
        ['withdraw', fan.client, { expectedVersion: 1 }],
        ['withdraw', fan.client, {}],
      ];
      for (const [action, who, payload] of attempts) {
        const res = await who.post(`/api/v1/applications/${id}/${action}`, payload);
        expect(res.status, `${action} from ${status}`).toBe(409);
        expect(res.body.error).toMatchObject({ code: 'CONFLICT', details: { status } });
      }
      const row = await h.db.campaignApplication.findUniqueOrThrow({ where: { id } });
      expect(row).toMatchObject({ status, version: 1, decidedAt: null });
      expect(
        await h.db.auditLog.count({
          where: { entityType: 'campaign_application', entityId: id },
        }),
      ).toBe(1); // only campaign.application_created
    }
    expect(await h.db.campaignMember.count({ where: { campaignId: c.id } })).toBe(0);
  });

  it('audits decline and withdraw with actor, from/to, reason and the request id', async () => {
    const c = await appCampaign();
    const fan = await applicant();
    const declinedId = (await apply(fan.client, c.id).expect(201)).body.data.id as string;
    const declined = await owner.client
      .post(`/api/v1/applications/${declinedId}/decline`, {
        expectedVersion: 1,
        reason: 'Not a fit this time',
      })
      .expect(200);
    const a1 = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'campaign.application_declined', entityId: declinedId },
    });
    expect(a1).toMatchObject({
      actorUserId: owner.userId,
      actorType: 'user',
      organizationId: owner.orgId,
      before: { status: 'PENDING' },
      after: { status: 'DECLINED' },
      metadata: { reason: 'Not a fit this time' },
    });
    expect(a1.requestId).toBeTruthy();
    expect(a1.requestId).toBe(declined.headers['x-request-id']);

    const withdrawnId = (await apply(fan.client, c.id).expect(201)).body.data.id as string;
    const created = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'campaign.application_created', entityId: withdrawnId },
    });
    expect(created.requestId).toBeTruthy();
    const withdrawn = await fan.client
      .post(`/api/v1/applications/${withdrawnId}/withdraw`, {})
      .expect(200);
    const a2 = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'campaign.application_withdrawn', entityId: withdrawnId },
    });
    expect(a2).toMatchObject({
      actorUserId: fan.userId,
      actorType: 'user',
      organizationId: owner.orgId,
      before: { status: 'PENDING' },
      after: { status: 'WITHDRAWN' },
    });
    expect(a2.requestId).toBeTruthy();
    expect(a2.requestId).toBe(withdrawn.headers['x-request-id']);
    expect(a2.requestId).not.toBe(a1.requestId);
  });
});

describe('reviewing applications: roles and tenant isolation', () => {
  it('only reviewers of the owning organization can list, read and decide', async () => {
    const c = await appCampaign();
    const fan = await applicant();
    const id = (await apply(fan.client, c.id).expect(201)).body.data.id as string;
    const other = await brand(h, 'Rival Brand');
    const stranger = await applicant();
    const analyst = await orgMember(h, owner.orgId, 'brand_analyst');
    const moderator = await orgMember(h, owner.orgId, 'brand_moderator');

    // Other tenant: 404 everywhere, no existence leak.
    await other.client.get(`/api/v1/campaigns/${c.id}/applications`).expect(404);
    await other.client.get(`/api/v1/applications/${id}`).expect(404);
    await other.client
      .post(`/api/v1/applications/${id}/accept`, { expectedVersion: 1 })
      .expect(404);
    await other.client
      .post(`/api/v1/applications/${id}/decline`, { expectedVersion: 1 })
      .expect(404);
    await stranger.client.get(`/api/v1/applications/${id}`).expect(404);
    await stranger.client.get(`/api/v1/campaigns/${c.id}/applications`).expect(404);
    await anon.get(`/api/v1/applications/${id}`).expect(401);
    await owner.client
      .get(`/api/v1/applications/${'0'.repeat(8)}-0000-4000-8000-${'0'.repeat(12)}`)
      .expect(404);

    // Same tenant without campaign:applications:review: 403.
    await analyst.client.get(`/api/v1/campaigns/${c.id}/applications`).expect(403);
    await analyst.client.get(`/api/v1/applications/${id}`).expect(403);
    await analyst.client
      .post(`/api/v1/applications/${id}/accept`, { expectedVersion: 1 })
      .expect(403);

    // Moderators review applicants (PERMISSIONS: campaign:applications:review).
    const list = await moderator.client.get(`/api/v1/campaigns/${c.id}/applications`).expect(200);
    expect(list.body.data.map((a: { id: string }) => a.id)).toEqual([id]);
    await moderator.client.get(`/api/v1/applications/${id}`).expect(200);
    await fan.client.get(`/api/v1/applications/${id}`).expect(200);
    expect((await h.db.campaignApplication.findUniqueOrThrow({ where: { id } })).status).toBe(
      'PENDING',
    );
  });

  it('lists with a status filter and a stable cursor', async () => {
    const c = await appCampaign();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const fan = await applicant();
      ids.push((await apply(fan.client, c.id).expect(201)).body.data.id);
    }
    await owner.client
      .post(`/api/v1/applications/${ids[0]}/decline`, { expectedVersion: 1 })
      .expect(200);
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res: {
        body: { data: { id: string }[]; meta: { pagination: { nextCursor: string | null } } };
      } = await owner.client
        .get(
          `/api/v1/campaigns/${c.id}/applications?status=PENDING&limit=2${cursor ? `&cursor=${cursor}` : ''}`,
        )
        .expect(200);
      seen.push(...res.body.data.map((a) => a.id));
      cursor = res.body.meta.pagination.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(4);
    expect(new Set(seen)).toEqual(new Set(ids.slice(1)));
    await owner.client.get(`/api/v1/campaigns/${c.id}/applications?status=NOPE`).expect(400);
    await owner.client.get(`/api/v1/campaigns/${c.id}/applications?cursor=zzz`).expect(400);
    await owner.client.get(`/api/v1/campaigns/${c.id}/applications?page=2`).expect(400);
  });
});
