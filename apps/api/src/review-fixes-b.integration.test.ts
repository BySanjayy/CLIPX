/**
 * Phase 2 final review, corrective batch B (DEVELOPMENT_PROGRESS "Phase 2 final review
 * findings", D-036): R-1 assigned invitations reachable, R-4 rejected resubmission after an
 * asset edit, R-7 invitation audit + outbox (API paths), P-6 attribution of automatic
 * consequences of a human action (C22). The worker parts of R-7/R-8 are in apps/worker.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AuditLogModel } from '@clipx/database';
import { PASSWORD, setupApi, type ApiHarness, type TestClient } from './test-helpers';
import {
  brand,
  connect,
  creator,
  makeCampaign,
  type Actor,
  type BrandActor,
} from './modules/marketplace/testing';

const API = '/api/v1';
const CAMPAIGNS = `${API}/campaigns`;
const MY_INVITATIONS = `${API}/creators/me/invitations`;

type Res = Awaited<ReturnType<TestClient['get']>>;

let h: ApiHarness;
let owner: BrandActor;
let reviewer: Actor;
let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(++seq).toString(36)}`;
const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const ACCEPT = {
  acceptContentRights: true,
  acceptCampaignPolicy: true,
  acceptCommercialTerms: true,
};

beforeAll(async () => {
  h = await setupApi({
    ADMIN_APPROVALS_ENABLED: 'true',
    SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'true',
  });
  await h.setFlag('sandbox.platform_connections', true);
  const email = `fixes-b-reviewer-${uniq()}@example.com`;
  const rc = await h.registerVerifiedUser(email);
  await h.grantPlatformRole(email, 'platform_admin');
  await rc.post(`${API}/auth/reauthenticate`, { password: PASSWORD }).expect(200);
  reviewer = { client: rc, userId: await h.userId(email), email };
}, 240_000);
afterAll(async () => h?.close());
beforeEach(async () => {
  h.rebuild();
  // A fresh brand per test: invitation creation is capped at 20 per inviter per hour (D-030).
  owner = await brand(h, 'Fixes B Brand');
});

const ok = async (p: PromiseLike<Res>, status = 200) => {
  const res = await p;
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return res;
};

async function invitee(): Promise<Actor & { handle: string }> {
  const handle = `inv_${uniq()}`;
  const c = await creator(h, { handle });
  await connect(h, c.userId, 'YOUTUBE');
  return { ...c, handle };
}

const assign = (campaignId: string, handle: string, expiresInDays = 7) =>
  ok(
    owner.client.post(`${CAMPAIGNS}/${campaignId}/invitations`, {
      type: 'ASSIGNED',
      creatorHandle: handle,
      expiresInDays,
    }),
    201,
  );

const privateActive = (title?: string) =>
  makeCampaign(h, owner, { status: 'ACTIVE', visibility: 'PRIVATE', ...(title ? { title } : {}) });

const outboxFor = (aggregateId: string, topic?: string) =>
  h.db.outboxEvent.findMany({
    where: { aggregateId, ...(topic ? { topic } : {}) },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

const auditsFor = (entityId: string, action: string) =>
  h.db.auditLog.findMany({
    where: { entityId, action },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

// ───────────── R-1 ─────────────

describe('R-1: GET /creators/me/invitations (assigned private-campaign invitations)', () => {
  it("lists only the caller's own pending ASSIGNED invitations, newest first, cursor paged", async () => {
    const fan = await invitee();
    const stranger = await invitee();
    const t = uniq();
    const older = await privateActive(`Older ${t}`);
    const newer = await privateActive(`Newer ${t}`);
    const first = await assign(older.id, fan.handle);
    const second = await assign(newer.id, fan.handle, 3);
    // A LINK invitation on the same campaign is never listed (it is not bound to anyone).
    await ok(owner.client.post(`${CAMPAIGNS}/${newer.id}/invitations`, { type: 'LINK' }), 201);
    // Another creator's invitation is not the caller's.
    await assign(older.id, stranger.handle);

    const all = await ok(fan.client.get(MY_INVITATIONS));
    expect(all.body.data.map((i: { id: string }) => i.id)).toEqual([
      second.body.data.id,
      first.body.data.id,
    ]);
    const item = all.body.data[0];
    expect(Object.keys(item).sort()).toEqual(
      ['campaign', 'createdAt', 'expiresAt', 'id', 'status', 'type'].sort(),
    );
    expect(item).toMatchObject({
      id: second.body.data.id,
      type: 'ASSIGNED',
      status: 'PENDING',
      expiresAt: second.body.data.expiresAt,
      createdAt: second.body.data.createdAt,
    });
    // The same card the discovery list renders.
    expect(item.campaign).toMatchObject({
      id: newer.id,
      slug: newer.slug,
      title: `Newer ${t}`,
      visibility: 'PRIVATE',
      status: 'ACTIVE',
      joinStatus: 'invited',
    });
    expect(item.campaign.stats).toMatchObject({ rewardedMinor: null, views: null });
    expect(item.token).toBeUndefined();

    const p1 = await ok(fan.client.get(`${MY_INVITATIONS}?limit=1`));
    expect(p1.body.data.map((i: { id: string }) => i.id)).toEqual([second.body.data.id]);
    expect(p1.body.meta.pagination).toMatchObject({ limit: 1 });
    expect(p1.body.meta.pagination.nextCursor).toEqual(expect.any(String));
    const p2 = await ok(
      fan.client.get(`${MY_INVITATIONS}?limit=1&cursor=${p1.body.meta.pagination.nextCursor}`),
    );
    expect(p2.body.data.map((i: { id: string }) => i.id)).toEqual([first.body.data.id]);
    expect(p2.body.meta.pagination.nextCursor).toBeNull();

    const theirs = await ok(stranger.client.get(MY_INVITATIONS));
    expect(theirs.body.data).toHaveLength(1);
    expect(theirs.body.data[0].campaign.id).toBe(older.id);
    // A cursor naming someone else's invitation is refused, not used.
    const foreign = Buffer.from(JSON.stringify({ id: first.body.data.id })).toString('base64url');
    const bad = await stranger.client.get(`${MY_INVITATIONS}?cursor=${foreign}`);
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_FAILED');
    // Brand and anonymous callers.
    expect((await ok(owner.client.get(MY_INVITATIONS))).body.data).toEqual([]);
    expect((await (await h.client()).get(MY_INVITATIONS)).status).toBe(401);
    expect((await fan.client.get(`${MY_INVITATIONS}?status=PENDING`)).status).toBe(400);
  });

  it('excludes revoked, expired, declined, accepted, deleted and non-joinable invitations', async () => {
    const fan = await invitee();
    const listed = async () =>
      (await ok(fan.client.get(MY_INVITATIONS))).body.data.map(
        (i: { campaign: { id: string } }) => i.campaign.id,
      ) as string[];

    const revoked = await privateActive();
    const r = await assign(revoked.id, fan.handle);
    await ok(owner.client.del(`${CAMPAIGNS}/${revoked.id}/invitations/${r.body.data.id}`));

    const expired = await privateActive();
    const e = await assign(expired.id, fan.handle);
    // Still PENDING in the table (the expiry job has not run), but past expires_at.
    await h.db.campaignInvitation.update({
      where: { id: e.body.data.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const declined = await privateActive();
    const d = await assign(declined.id, fan.handle);
    await ok(fan.client.post(`${API}/campaign-invitations/${d.body.data.id}/decline`, {}));

    const accepted = await privateActive();
    const a = await assign(accepted.id, fan.handle);
    await ok(fan.client.post(`${API}/campaign-invitations/${a.body.data.id}/accept`, {}), 201);

    const paused = await privateActive();
    await assign(paused.id, fan.handle);
    await h.db.campaign.update({ where: { id: paused.id }, data: { status: 'PAUSED' } });

    // Only drafts can be soft-deleted (campaigns_soft_delete_chk).
    const deleted = await makeCampaign(h, owner, { status: 'DRAFT', visibility: 'PRIVATE' });
    await assign(deleted.id, fan.handle);
    await h.db.campaign.update({ where: { id: deleted.id }, data: { deletedAt: new Date() } });

    const prelaunch = await makeCampaign(h, owner, { status: 'SCHEDULED', visibility: 'PRIVATE' });
    await assign(prelaunch.id, fan.handle);

    const live = await privateActive();
    await assign(live.id, fan.handle);

    expect(await listed()).toEqual([live.id]);
  });

  it('accepting by joining removes the item and creates the membership; others get 404', async () => {
    const fan = await invitee();
    const stranger = await invitee();
    const priv = await privateActive();
    const inv = await assign(priv.id, fan.handle);
    expect((await ok(fan.client.get(MY_INVITATIONS))).body.data[0].id).toBe(inv.body.data.id);

    // The invitee can open the campaign it links to; another creator cannot.
    await ok(fan.client.get(`${CAMPAIGNS}/${priv.id}`));
    for (const res of [
      await stranger.client.get(`${CAMPAIGNS}/${priv.id}`),
      await stranger.client.get(`${CAMPAIGNS}/${priv.id}/membership`),
      await stranger.client.post(`${CAMPAIGNS}/${priv.id}/join`, {}),
    ]) {
      expect(res.status, JSON.stringify(res.body)).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
    expect((await ok(stranger.client.get(MY_INVITATIONS))).body.data).toEqual([]);

    const joined = await ok(fan.client.post(`${CAMPAIGNS}/${priv.id}/join`, {}), 201);
    expect(joined.body.data).toMatchObject({ status: 'ACTIVE', joinedVia: 'INVITATION' });
    expect((await ok(fan.client.get(MY_INVITATIONS))).body.data).toEqual([]);
    const member = await h.db.campaignMember.findUniqueOrThrow({
      where: { campaignId_creatorId: { campaignId: priv.id, creatorId: fan.userId } },
    });
    expect(member).toMatchObject({ status: 'ACTIVE', invitationId: inv.body.data.id });
    // The notification keeps its routing data.
    const note = await h.db.notification.findFirstOrThrow({
      where: { userId: fan.userId, type: 'campaign_invitation' },
    });
    expect(note.data).toEqual({
      campaignId: priv.id,
      campaignSlug: priv.slug,
      invitationId: inv.body.data.id,
    });
  });
});

// ───────────── R-4 ─────────────

describe('R-4: a REJECTED campaign returns to DRAFT on an asset edit (C20)', () => {
  const completePatch = {
    shortDescription: 'Clip the best moments of our weekly podcast',
    description: 'Short vertical clips from the episodes linked in the brief.',
    contentType: 'CLIPPING',
    rewardModel: 'CPM',
    rewardRules: { ratePerThousandViewsMinor: '10000' },
    platforms: ['YOUTUBE'],
    requestedRewardBudgetMinor: '500000',
    endsAt: days(30),
    visibility: 'PUBLIC',
  };

  async function rejectedCampaign(withAsset = false) {
    const created = await ok(
      owner.client.post(
        CAMPAIGNS,
        { organizationId: owner.orgId, title: `Rejected ${uniq()}` },
        { 'Idempotency-Key': `fixes-b-${uniq()}` },
      ),
      201,
    );
    const id = created.body.data.id as string;
    let res = await ok(
      owner.client.patch(`${CAMPAIGNS}/${id}`, completePatch, { 'If-Match': '1' }),
    );
    let assetId: string | null = null;
    if (withAsset) {
      assetId = (await ok(addAsset(id, await cleanFile()), 201)).body.data.id as string;
    }
    const v = (await h.db.campaign.findUniqueOrThrow({ where: { id } })).version;
    res = await ok(
      owner.client.post(`${CAMPAIGNS}/${id}/submit-for-review`, { expectedVersion: v, ...ACCEPT }),
    );
    res = await ok(
      reviewer.client.post(`${API}/admin/campaigns/${id}/reject`, {
        expectedVersion: res.body.data.version,
        reason: 'Add the #ad disclosure',
      }),
    );
    expect(res.body.data.status).toBe('REJECTED');
    return { id, version: res.body.data.version as number, assetId };
  }

  async function cleanFile() {
    const f = await h.db.file.create({
      data: {
        ownerUserId: owner.userId,
        organizationId: owner.orgId,
        purpose: 'campaign_asset',
        storageKey: `campaign_asset/fixes-b-${uniq()}`,
        originalName: 'brief.png',
        contentType: 'image/png',
        sizeBytes: 12,
        sha256: 'b'.repeat(64),
        scanStatus: 'clean',
      },
    });
    return f.id;
  }

  const addAsset = (id: string, fileId: string) =>
    owner.client.post(`${CAMPAIGNS}/${id}/assets`, {
      fileId,
      kind: 'SOURCE_MATERIAL',
      access: 'PUBLIC',
    });

  async function expectReturnedToDraft(id: string, v0: number, res: Res, change: string) {
    const row = await h.db.campaign.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'DRAFT', version: v0 + 1 });
    const rows = await auditsFor(id, 'campaign.returned_to_draft');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorUserId: owner.userId,
      actorType: 'user',
      organizationId: owner.orgId,
      requestId: res.headers['x-request-id'],
      before: { status: 'REJECTED', version: v0 },
      after: { status: 'DRAFT', version: v0 + 1 },
      metadata: { from: 'REJECTED', to: 'DRAFT', reason: 'edited after rejection', change },
    });
    const events = await outboxFor(id, 'campaign.draft');
    expect(events).toHaveLength(1);
    expect(events[0]!.payload).toMatchObject({
      campaignId: id,
      from: 'REJECTED',
      to: 'DRAFT',
      version: v0 + 1,
      actorUserId: owner.userId,
    });
    return row.version;
  }

  it('adding an asset moves REJECTED to DRAFT with audit + outbox; submit-for-review then works', async () => {
    const c = await rejectedCampaign();
    const added = await ok(addAsset(c.id, await cleanFile()), 201);
    const v = await expectReturnedToDraft(c.id, c.version, added, 'asset_added');
    const submitted = await ok(
      owner.client.post(`${CAMPAIGNS}/${c.id}/submit-for-review`, {
        expectedVersion: v,
        ...ACCEPT,
      }),
    );
    expect(submitted.body.data.status).toBe('PENDING_REVIEW');
  });

  it('removing an asset moves REJECTED to DRAFT the same way', async () => {
    const c = await rejectedCampaign(true);
    const removed = await ok(owner.client.del(`${CAMPAIGNS}/${c.id}/assets/${c.assetId}`), 204);
    const v = await expectReturnedToDraft(c.id, c.version, removed, 'asset_removed');
    await ok(
      owner.client.post(`${CAMPAIGNS}/${c.id}/submit-for-review`, {
        expectedVersion: v,
        ...ACCEPT,
      }),
    );
  });

  it('a REJECTED campaign with no edit still cannot be submitted (409, nothing written)', async () => {
    const c = await rejectedCampaign();
    const before = await h.db.auditLog.count({ where: { entityId: c.id } });
    const res = await owner.client.post(`${CAMPAIGNS}/${c.id}/submit-for-review`, {
      expectedVersion: c.version,
      ...ACCEPT,
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_CAMPAIGN_TRANSITION');
    expect((await h.db.campaign.findUniqueOrThrow({ where: { id: c.id } })).status).toBe(
      'REJECTED',
    );
    expect(await h.db.auditLog.count({ where: { entityId: c.id } })).toBe(before);
    expect(await outboxFor(c.id, 'campaign.draft')).toHaveLength(0);
  });

  it('P-6/C22: approval invalidated by an asset change is a system row naming its initiator', async () => {
    const c = await makeCampaign(h, owner, { status: 'APPROVED' });
    const res = await ok(addAsset(c.id, await cleanFile()), 201);
    const [row] = await auditsFor(c.id, 'campaign.approval_invalidated');
    expect(row).toMatchObject({
      actorType: 'system',
      actorUserId: null,
      organizationId: owner.orgId,
      requestId: res.headers['x-request-id'],
      before: { status: 'APPROVED' },
      after: { status: 'PENDING_REVIEW' },
      metadata: {
        from: 'APPROVED',
        to: 'PENDING_REVIEW',
        initiatedByUserId: owner.userId,
        causedByAction: 'campaign.asset_added',
        change: 'asset_added',
      },
    });
    expect((row!.metadata as { reason: string }).reason).toMatch(/files changed/);
    // The human action itself stays attributed to the user.
    const [human] = await auditsFor(c.id, 'campaign.asset_added');
    expect(human).toMatchObject({ actorType: 'user', actorUserId: owner.userId });
    const [ev] = await outboxFor(c.id, 'campaign.pending_review');
    expect(ev!.payload).toMatchObject({
      from: 'APPROVED',
      to: 'PENDING_REVIEW',
      actorUserId: null,
      initiatedByUserId: owner.userId,
    });
  });
});

// ───────────── R-7 (API paths) ─────────────

describe('R-7: campaign invitation transitions write audit and outbox rows', () => {
  const one = async (id: string, action: string, res: Res, expected: Record<string, unknown>) => {
    const rows = (await auditsFor(id, action)).filter(
      (r) => r.requestId === res.headers['x-request-id'],
    );
    expect(rows, action).toHaveLength(1);
    expect(rows[0], action).toMatchObject(expected);
    return rows[0] as AuditLogModel;
  };
  const topics = async (id: string) => (await outboxFor(id)).map((e) => e.topic);

  it('create (LINK and ASSIGNED): audit null -> PENDING and outbox campaign_invitation.pending', async () => {
    const fan = await invitee();
    const priv = await privateActive();
    const link = await ok(
      owner.client.post(`${CAMPAIGNS}/${priv.id}/invitations`, { type: 'LINK', maxUses: 2 }),
      201,
    );
    const assigned = await assign(priv.id, fan.handle);
    for (const [res, type, creatorId] of [
      [link, 'LINK', null],
      [assigned, 'ASSIGNED', fan.userId],
    ] as const) {
      const id = res.body.data.id as string;
      await one(id, 'campaign.invitation_created', res, {
        actorUserId: owner.userId,
        actorType: 'user',
        organizationId: owner.orgId,
        before: { status: null },
        after: { status: 'PENDING', type, creatorId },
        metadata: { from: null, to: 'PENDING' },
      });
      expect(await topics(id)).toEqual(['campaign_invitation.pending']);
      const [ev] = await outboxFor(id);
      expect(ev!.payload).toMatchObject({ invitationId: id, campaignId: priv.id, type, creatorId });
      expect(JSON.stringify(ev!.payload)).not.toContain(String(link.body.data.token));
    }
  });

  it('LINK use -> campaign_invitation.used; ASSIGNED accept (join or accept route) -> .accepted', async () => {
    const priv = await privateActive();
    const link = await ok(
      owner.client.post(`${CAMPAIGNS}/${priv.id}/invitations`, { type: 'LINK', maxUses: 5 }),
      201,
    );
    const linkId = link.body.data.id as string;
    const user1 = await invitee();
    const used = await ok(
      user1.client.post(`${API}/campaign-invitations/${link.body.data.token}/accept`, {}),
      201,
    );
    await one(linkId, 'campaign.invitation_used', used, {
      actorUserId: user1.userId,
      actorType: 'user',
      before: { status: 'PENDING', useCount: 0 },
      after: { status: 'PENDING', useCount: 1 },
      metadata: { type: 'LINK', from: 'PENDING', to: 'PENDING' },
    });
    expect(await topics(linkId)).toEqual([
      'campaign_invitation.pending',
      'campaign_invitation.used',
    ]);
    const [, usedEv] = await outboxFor(linkId);
    expect(usedEv!.payload).toMatchObject({
      invitationId: linkId,
      campaignId: priv.id,
      type: 'LINK',
      creatorId: user1.userId,
      from: 'PENDING',
      to: 'PENDING',
      useCount: 1,
      membershipId: used.body.data.membership.id,
    });

    // ASSIGNED, accepted through POST /campaigns/:id/join and through the accept route.
    for (const via of ['join', 'accept'] as const) {
      const fan = await invitee();
      const inv = await assign(priv.id, fan.handle);
      const id = inv.body.data.id as string;
      const res =
        via === 'join'
          ? await ok(fan.client.post(`${CAMPAIGNS}/${priv.id}/join`, {}), 201)
          : await ok(fan.client.post(`${API}/campaign-invitations/${id}/accept`, {}), 201);
      await one(id, 'campaign.invitation_used', res, {
        actorUserId: fan.userId,
        after: { status: 'ACCEPTED', useCount: 1 },
        metadata: { type: 'ASSIGNED', from: 'PENDING', to: 'ACCEPTED' },
      });
      expect(await topics(id), via).toEqual([
        'campaign_invitation.pending',
        'campaign_invitation.accepted',
      ]);
    }
  });

  it('decline -> campaign_invitation.declined; revoke -> campaign_invitation.revoked', async () => {
    const fan = await invitee();
    const priv = await privateActive();
    const inv = await assign(priv.id, fan.handle);
    const id = inv.body.data.id as string;
    const declined = await ok(fan.client.post(`${API}/campaign-invitations/${id}/decline`, {}));
    await one(id, 'campaign.invitation_declined', declined, {
      actorUserId: fan.userId,
      metadata: { type: 'ASSIGNED', from: 'PENDING', to: 'DECLINED' },
    });
    expect(await topics(id)).toEqual([
      'campaign_invitation.pending',
      'campaign_invitation.declined',
    ]);

    const link = await ok(
      owner.client.post(`${CAMPAIGNS}/${priv.id}/invitations`, { type: 'LINK' }),
      201,
    );
    const linkId = link.body.data.id as string;
    const revoked = await ok(owner.client.del(`${CAMPAIGNS}/${priv.id}/invitations/${linkId}`));
    await one(linkId, 'campaign.invitation_revoked', revoked, {
      actorUserId: owner.userId,
      actorType: 'user',
      before: { status: 'PENDING' },
      after: { status: 'REVOKED' },
      metadata: { from: 'PENDING', to: 'REVOKED' },
    });
    expect(await topics(linkId)).toEqual([
      'campaign_invitation.pending',
      'campaign_invitation.revoked',
    ]);
    // A refused second revoke writes neither.
    await owner.client.del(`${CAMPAIGNS}/${priv.id}/invitations/${linkId}`).expect(409);
    expect(await topics(linkId)).toHaveLength(2);
  });

  it('leaving PRIVATE revokes each pending invitation with a system audit row and an outbox row', async () => {
    const fan = await invitee();
    const draft = await makeCampaign(h, owner, { status: 'DRAFT', visibility: 'PRIVATE' });
    const link = await ok(
      owner.client.post(`${CAMPAIGNS}/${draft.id}/invitations`, { type: 'LINK' }),
      201,
    );
    const assigned = await assign(draft.id, fan.handle);
    const gone = await ok(
      owner.client.post(`${CAMPAIGNS}/${draft.id}/invitations`, { type: 'LINK' }),
      201,
    );
    await ok(owner.client.del(`${CAMPAIGNS}/${draft.id}/invitations/${gone.body.data.id}`));
    const { version } = await h.db.campaign.findUniqueOrThrow({ where: { id: draft.id } });
    const saved = await ok(
      owner.client.patch(
        `${CAMPAIGNS}/${draft.id}`,
        { visibility: 'PUBLIC' },
        { 'If-Match': String(version) },
      ),
    );
    for (const id of [link.body.data.id as string, assigned.body.data.id as string]) {
      expect((await h.db.campaignInvitation.findUniqueOrThrow({ where: { id } })).status).toBe(
        'REVOKED',
      );
      await one(id, 'campaign.invitation_revoked', saved, {
        actorType: 'system',
        actorUserId: null,
        organizationId: owner.orgId,
        before: { status: 'PENDING' },
        after: { status: 'REVOKED' },
        metadata: {
          from: 'PENDING',
          to: 'REVOKED',
          reason: 'campaign is no longer private',
          initiatedByUserId: owner.userId,
          causedByAction: 'campaign.draft_saved',
        },
      });
      expect(await topics(id)).toEqual([
        'campaign_invitation.pending',
        'campaign_invitation.revoked',
      ]);
    }
    // The invitation revoked earlier by hand is not touched again.
    expect(await auditsFor(gone.body.data.id, 'campaign.invitation_revoked')).toHaveLength(1);
    expect(await topics(gone.body.data.id)).toHaveLength(2);
  });

  it('the create-time sweep expires a stale assigned invitation with a system row and outbox', async () => {
    const fan = await invitee();
    const priv = await privateActive();
    const stale = await assign(priv.id, fan.handle);
    const staleId = stale.body.data.id as string;
    await h.db.campaignInvitation.update({
      where: { id: staleId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const again = await assign(priv.id, fan.handle);
    expect(again.body.data.id).not.toBe(staleId);
    expect(
      (await h.db.campaignInvitation.findUniqueOrThrow({ where: { id: staleId } })).status,
    ).toBe('EXPIRED');
    await one(staleId, 'campaign.invitation_expired', again, {
      actorType: 'system',
      actorUserId: null,
      organizationId: owner.orgId,
      before: { status: 'PENDING' },
      after: { status: 'EXPIRED' },
      metadata: { from: 'PENDING', to: 'EXPIRED' },
    });
    expect(await topics(staleId)).toEqual([
      'campaign_invitation.pending',
      'campaign_invitation.expired',
    ]);
  });
});
