/**
 * Review findings F2 and F4 (API side; the worker jobs are tested in apps/worker and the shared
 * helpers in packages/database).
 *
 * F2: an ASSIGNED invitation is announced to the creator only when it can be used, i.e. when
 * the private campaign is joinable (ACTIVE): at creation on an ACTIVE campaign, otherwise by the
 * transition that makes the campaign ACTIVE (C7 activation, C9 resume, C18 reinstate), exactly
 * once (dedupe key `campaign_invitation:<invitationId>`). Who may see a non-live private
 * campaign is unchanged.
 *
 * F4: the brand's pause and close-submissions notify members through the same bounded,
 * set-based fan-out as the deadline job.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NOTIFY_BATCH_SIZE, notifyPendingCampaignInvitations } from '@clipx/database';
import { PASSWORD, setupApi, type ApiHarness, type TestClient } from './test-helpers';
import {
  brand,
  connect,
  creator,
  makeCampaign,
  walkCampaignTo,
  type Actor,
  type BrandActor,
  type CampaignOpts,
} from './modules/marketplace/testing';

const API = '/api/v1';
const CAMPAIGNS = `${API}/campaigns`;
const MY_INVITATIONS = `${API}/creators/me/invitations`;
const DAY = 86_400_000;

type Res = Awaited<ReturnType<TestClient['get']>>;
type Invitee = Actor & { handle: string };

let h: ApiHarness;
let owner: BrandActor;
let reviewer: Actor;
let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(++seq).toString(36)}`;

beforeAll(async () => {
  h = await setupApi({
    ADMIN_APPROVALS_ENABLED: 'true',
    SANDBOX_FUNDING_ENABLED: 'true',
    SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'true',
  });
  await h.setFlag('sandbox.funding', true);
  await h.setFlag('sandbox.platform_connections', true);
  const email = `fixes-d-reviewer-${uniq()}@example.com`;
  const rc = await h.registerVerifiedUser(email);
  await h.grantPlatformRole(email, 'platform_admin');
  await rc.post(`${API}/auth/reauthenticate`, { password: PASSWORD }).expect(200);
  reviewer = { client: rc, userId: await h.userId(email), email };
}, 240_000);
afterAll(async () => h?.close());
beforeEach(async () => {
  h.rebuild();
  // A fresh brand per test: invitation creation is capped at 20 per inviter per hour (D-030).
  owner = await brand(h, 'Fixes D Brand');
});

const ok = async (p: PromiseLike<Res>, status = 200) => {
  const res = await p;
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return res;
};

async function invitee(): Promise<Invitee> {
  const handle = `inv_${uniq()}`;
  const c = await creator(h, { handle });
  await connect(h, c.userId, 'YOUTUBE');
  return { ...c, handle };
}

const privateCampaign = (status: CampaignOpts['status'], o: CampaignOpts = {}) =>
  makeCampaign(h, owner, { status, visibility: 'PRIVATE', ...o });

const assign = async (campaignId: string, handle: string) =>
  (
    await ok(
      owner.client.post(`${CAMPAIGNS}/${campaignId}/invitations`, {
        type: 'ASSIGNED',
        creatorHandle: handle,
      }),
      201,
    )
  ).body.data as { id: string; status: string };

/** The creator's "You are invited" notifications. */
const notes = (userId: string) =>
  h.db.notification.findMany({ where: { userId, type: 'campaign_invitation' } });
/** Their emails (a new account also gets other notification emails, e.g. the welcome). */
const emails = (userId: string) =>
  h.db.outboxEvent.count({
    where: {
      topic: 'email.notification',
      aggregateId: userId,
      payload: { path: ['type'], equals: 'campaign_invitation' },
    },
  });
/** Invitation ids in the creator's GET /creators/me/invitations. */
const listed = async (who: Actor) =>
  ((await ok(who.client.get(MY_INVITATIONS))).body.data as { id: string }[]).map((i) => i.id);

/** A brand lifecycle action through the API with the current version. */
async function transition(campaignId: string, action: 'publish' | 'pause' | 'resume') {
  const { version } = await h.db.campaign.findUniqueOrThrow({ where: { id: campaignId } });
  return ok(
    owner.client.post(`${CAMPAIGNS}/${campaignId}/${action}`, { expectedVersion: version }),
  );
}

/**
 * C7 stand-in. The real campaign-scheduling job lives in apps/worker and is tested there with
 * the same assertions; like the job, this makes the guarded SCHEDULED -> ACTIVE update and
 * calls the shared notifyPendingCampaignInvitations in the same transaction.
 */
async function activate(campaignId: string) {
  await h.db.$transaction(async (tx) => {
    const c = await tx.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    const r = await tx.campaign.updateMany({
      where: { id: c.id, status: 'SCHEDULED', version: c.version },
      data: { status: 'ACTIVE', version: { increment: 1 } },
    });
    expect(r.count).toBe(1);
    await notifyPendingCampaignInvitations(tx, c);
  });
}

const fund = (campaignId: string) =>
  h.db.sandboxFundingRecord.create({
    data: {
      campaignId,
      simulatedRewardBudgetMinor: 500_000n,
      appEnv: 'test',
      createdById: owner.userId,
    },
  });

async function expectNotFound(who: Actor, campaignId: string) {
  for (const res of [
    await who.client.get(`${CAMPAIGNS}/${campaignId}`),
    await who.client.get(`${CAMPAIGNS}/${campaignId}/membership`),
    await who.client.post(`${CAMPAIGNS}/${campaignId}/join`, {}),
  ]) {
    expect(res.status, JSON.stringify(res.body)).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  }
}

// ───────────── F2 ─────────────

describe('F2: an assigned invitation is announced when the campaign is live', () => {
  it('created before the campaign is live: recorded, but no notification, no email, not listed, not viewable', async () => {
    const fan = await invitee();
    const hidden = [
      'DRAFT',
      'PENDING_REVIEW',
      'APPROVED',
      'FUNDING_REQUIRED',
      'SCHEDULED',
    ] as const;
    for (const status of [...hidden, 'PAUSED'] as const) {
      const c = await privateCampaign(status);
      const inv = await assign(c.id, fan.handle);
      expect(inv.status, status).toBe('PENDING');
      // The brand sees its invitation, and the creation is recorded as before (R-7).
      const mine = await ok(owner.client.get(`${CAMPAIGNS}/${c.id}/invitations`));
      expect(mine.body.data.map((i: { id: string }) => i.id)).toEqual([inv.id]);
      expect(
        await h.db.auditLog.count({
          where: { entityId: inv.id, action: 'campaign.invitation_created' },
        }),
      ).toBe(1);
      expect(
        await h.db.outboxEvent.count({
          where: { aggregateId: inv.id, topic: 'campaign_invitation.pending' },
        }),
      ).toBe(1);
      // The creator is told nothing yet.
      expect(await notes(fan.userId), status).toHaveLength(0);
      expect(await emails(fan.userId), status).toBe(0);
      expect(await listed(fan), status).toEqual([]);
      if (status !== 'PAUSED') await expectNotFound(fan, c.id);
    }
  });

  it('publish now, then activation (C7): exactly one notification, listed, viewable, joinable; another creator still gets 404', async () => {
    const early = await invitee(); // invited while APPROVED
    const late = await invitee(); // invited while SCHEDULED
    const stranger = await invitee();
    const c = await privateCampaign('APPROVED', {
      ruleVersion: false,
      endsAt: new Date(Date.now() + 30 * DAY),
    });
    await fund(c.id);
    const first = await assign(c.id, early.handle);

    const published = await transition(c.id, 'publish');
    expect(published.body.data.status).toBe('SCHEDULED');
    const second = await assign(c.id, late.handle);
    // Published but not live: still nothing for either invitee.
    for (const fan of [early, late]) {
      expect(await notes(fan.userId)).toHaveLength(0);
      expect(await emails(fan.userId)).toBe(0);
      expect(await listed(fan)).toEqual([]);
      await expectNotFound(fan, c.id);
    }

    await activate(c.id);

    for (const [fan, inv] of [
      [early, first],
      [late, second],
    ] as const) {
      const rows = await notes(fan.userId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        title: 'You are invited to a private campaign',
        body: `You were invited to join "${c.title}".`,
        dedupeKey: `campaign_invitation:${inv.id}`,
        deletedAt: null,
      });
      const slug = (await h.db.campaign.findUniqueOrThrow({ where: { id: c.id } })).slug;
      expect(rows[0]!.data).toEqual({ campaignId: c.id, campaignSlug: slug, invitationId: inv.id });
      expect(await emails(fan.userId)).toBe(1);
      expect(await listed(fan)).toEqual([inv.id]);
      const detail = await ok(fan.client.get(`${CAMPAIGNS}/${c.id}`));
      expect(detail.body.data.id).toBe(c.id);
      const ms = await ok(fan.client.get(`${CAMPAIGNS}/${c.id}/membership`));
      expect(ms.body.data).toMatchObject({ joinStatus: 'invited', invitation: { id: inv.id } });
    }
    // Not invited: no notification, an empty list and 404 everywhere.
    expect(await notes(stranger.userId)).toHaveLength(0);
    expect(await listed(stranger)).toEqual([]);
    await expectNotFound(stranger, c.id);

    const joined = await ok(early.client.post(`${CAMPAIGNS}/${c.id}/join`, {}), 201);
    expect(joined.body.data).toMatchObject({ status: 'ACTIVE', joinedVia: 'INVITATION' });
    expect(await listed(early)).toEqual([]);
    expect(await notes(early.userId)).toHaveLength(1);
  });

  it('created while PAUSED: notified by the resume (C9), once', async () => {
    const fan = await invitee();
    const c = await privateCampaign('PAUSED', { endsAt: new Date(Date.now() + 30 * DAY) });
    const inv = await assign(c.id, fan.handle);
    expect(await notes(fan.userId)).toHaveLength(0);
    expect(await listed(fan)).toEqual([]);

    const resumed = await transition(c.id, 'resume');
    expect(resumed.body.data.status).toBe('ACTIVE');
    const rows = await notes(fan.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.dedupeKey).toBe(`campaign_invitation:${inv.id}`);
    expect(rows[0]!.data).toEqual({ campaignId: c.id, campaignSlug: c.slug, invitationId: inv.id });
    expect(await emails(fan.userId)).toBe(1);
    expect(await listed(fan)).toEqual([inv.id]);
    await ok(fan.client.get(`${CAMPAIGNS}/${c.id}`));
  });

  it('created while ACTIVE: notified at once, as before', async () => {
    const fan = await invitee();
    const c = await privateCampaign('ACTIVE');
    const inv = await assign(c.id, fan.handle);
    const rows = await notes(fan.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      title: 'You are invited to a private campaign',
      body: `You were invited to join "${c.title}".`,
      dedupeKey: `campaign_invitation:${inv.id}`,
    });
    expect(rows[0]!.data).toEqual({ campaignId: c.id, campaignSlug: c.slug, invitationId: inv.id });
    expect(await emails(fan.userId)).toBe(1);
    expect(await listed(fan)).toEqual([inv.id]);
    await ok(fan.client.get(`${CAMPAIGNS}/${c.id}`));
  });

  it('revoked, expired or declined before the campaign is live: never notified, also not by a later pause and resume', async () => {
    const [revoked, lapsed, expired, declined, kept] = [
      await invitee(),
      await invitee(),
      await invitee(),
      await invitee(),
      await invitee(),
    ] as const;
    const c = await privateCampaign('SCHEDULED', { endsAt: new Date(Date.now() + 30 * DAY) });
    const r = await assign(c.id, revoked.handle);
    await ok(owner.client.del(`${CAMPAIGNS}/${c.id}/invitations/${r.id}`));
    // Past expires_at but still PENDING in the table (the expiry job has not run yet).
    const l = await assign(c.id, lapsed.handle);
    await h.db.campaignInvitation.update({
      where: { id: l.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    // Expired by the job, and declined: valid §7a transitions written directly.
    const e = await assign(c.id, expired.handle);
    await h.db.campaignInvitation.update({ where: { id: e.id }, data: { status: 'EXPIRED' } });
    const d = await assign(c.id, declined.handle);
    await h.db.campaignInvitation.update({ where: { id: d.id }, data: { status: 'DECLINED' } });
    const k = await assign(c.id, kept.handle);

    await activate(c.id);
    await transition(c.id, 'pause');
    await transition(c.id, 'resume');

    for (const fan of [revoked, lapsed, expired, declined]) {
      expect(await notes(fan.userId)).toHaveLength(0);
      expect(await emails(fan.userId)).toBe(0);
      expect(await listed(fan)).toEqual([]);
      await expectNotFound(fan, c.id);
    }
    expect(await notes(kept.userId)).toHaveLength(1);
    expect(await emails(kept.userId)).toBe(1);
    expect(await listed(kept)).toEqual([k.id]);
  });

  it('repeated pause and resume never notify twice; an invitation made while paused is announced by the next resume', async () => {
    const first = await invitee();
    const second = await invitee();
    const c = await privateCampaign('ACTIVE', { endsAt: new Date(Date.now() + 30 * DAY) });
    await assign(c.id, first.handle);
    expect(await notes(first.userId)).toHaveLength(1);

    await transition(c.id, 'pause');
    const made = await assign(c.id, second.handle);
    expect(await notes(second.userId)).toHaveLength(0);
    await transition(c.id, 'resume');
    expect(await notes(second.userId)).toHaveLength(1);

    for (let i = 0; i < 2; i++) {
      await transition(c.id, 'pause');
      await transition(c.id, 'resume');
    }
    for (const fan of [first, second]) {
      expect(await notes(fan.userId)).toHaveLength(1);
      expect(await emails(fan.userId)).toBe(1);
    }
    expect(await listed(second)).toEqual([made.id]);
  });

  it('an invitation created while the campaign is going live is not lost', async () => {
    const fan = await invitee();
    const c = await privateCampaign('SCHEDULED', { endsAt: new Date(Date.now() + 30 * DAY) });
    // The activation transaction has moved the campaign and announced its invitations, but has
    // not committed yet: the brand's request reads SCHEDULED outside it.
    let entered!: () => void;
    let commit!: () => void;
    const inside = new Promise<void>((res) => (entered = res));
    const gate = new Promise<void>((res) => (commit = res));
    const activation = h.db.$transaction(async (tx) => {
      const row = await tx.campaign.findUniqueOrThrow({ where: { id: c.id } });
      await tx.campaign.updateMany({
        where: { id: c.id, status: 'SCHEDULED', version: row.version },
        data: { status: 'ACTIVE', version: { increment: 1 } },
      });
      await notifyPendingCampaignInvitations(tx, row);
      entered();
      await gate;
    });
    // If the activation fails before it gets there, fail with its error instead of hanging.
    await Promise.race([inside, activation]);
    const creating = owner.client
      .post(`${CAMPAIGNS}/${c.id}/invitations`, { type: 'ASSIGNED', creatorHandle: fan.handle })
      .then((res) => res);
    await new Promise((res) => setTimeout(res, 400));
    commit();
    await activation;
    const res = await creating;
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    // Created after the campaign went live, so it is announced at once.
    const rows = await notes(fan.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.dedupeKey).toBe(`campaign_invitation:${res.body.data.id}`);
    expect(await listed(fan)).toEqual([res.body.data.id]);
  });

  it('reinstating a suspended campaign to ACTIVE (C18) delivers a notice that is still owed', async () => {
    const fan = await invitee();
    const c = await privateCampaign('ACTIVE');
    const suspended = await walkCampaignTo(h, c.id, 'SUSPENDED');
    expect(suspended.statusBeforeSuspension).toBe('ACTIVE');
    // A pending invitation nobody was told about (written directly: no API path leaves one
    // behind on a campaign that was ACTIVE, the reinstate hook is a safeguard).
    const inv = await h.db.campaignInvitation.create({
      data: {
        campaignId: c.id,
        type: 'ASSIGNED',
        creatorId: fan.userId,
        tokenHash: uniq().padEnd(64, 'f'),
        maxUses: 1,
        expiresAt: new Date(Date.now() + 7 * DAY),
        createdById: owner.userId,
      },
    });
    expect(await notes(fan.userId)).toHaveLength(0);
    const res = await ok(
      reviewer.client.post(`${API}/admin/campaigns/${c.id}/reinstate`, {
        expectedVersion: suspended.version,
        reason: 'Investigation resolved',
      }),
    );
    expect(res.body.data.status).toBe('ACTIVE');
    const rows = await notes(fan.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.dedupeKey).toBe(`campaign_invitation:${inv.id}`);
    expect(await listed(fan)).toEqual([inv.id]);
  });
});

// ───────────── F4 ─────────────

describe('F4: the manual pause and close-submissions use the bounded set-based fan-out', () => {
  it('notifies batch size + 1 ACTIVE members exactly once per event and honours preferences', async () => {
    const count = NOTIFY_BATCH_SIZE + 1;
    const c = await makeCampaign(h, owner, {
      status: 'ACTIVE',
      endsAt: new Date(Date.now() + 30 * DAY),
    });
    const tag = `fixes-d-${uniq()}`;
    const users = await h.db.user.createManyAndReturn({
      data: Array.from({ length: count + 1 }, (_, i) => ({
        email: `${tag}-${i}@example.com`,
        displayName: `M${i}`,
        passwordHash: 'x',
      })),
      select: { id: true },
    });
    const members = users.slice(0, count).map((u) => u.id);
    const left = users[count]!.id;
    await h.db.campaignMember.createMany({
      data: [
        ...members.map((creatorId) => ({
          campaignId: c.id,
          creatorId,
          joinedVia: 'OPEN_JOIN' as const,
        })),
        { campaignId: c.id, creatorId: left, joinedVia: 'OPEN_JOIN', status: 'LEFT' },
      ],
    });
    const quiet = members[0]!; // in-app off for both events
    const noEmail = members[count - 1]!; // email off for both events
    await h.db.notificationPreference.createMany({
      data: (['campaign_paused', 'campaign_ending'] as const).flatMap((type) => [
        { userId: quiet, type, inApp: false, email: true },
        { userId: noEmail, type, inApp: true, email: false },
      ]),
    });
    const emailsFor = (dedupeKey: string) =>
      h.db.outboxEvent.count({
        where: { topic: 'email.notification', payload: { path: ['dedupeKey'], equals: dedupeKey } },
      });

    const paused = await transition(c.id, 'pause');
    const pausedKey = `campaign_paused:${c.id}:v${paused.body.data.version}`;
    await transition(c.id, 'resume');
    const { version } = await h.db.campaign.findUniqueOrThrow({ where: { id: c.id } });
    const closed = await ok(
      owner.client.post(`${CAMPAIGNS}/${c.id}/close-submissions`, { expectedVersion: version }),
    );
    expect(closed.body.data.status).toBe('SUBMISSIONS_CLOSED');
    const closedKey = `campaign_ending:${c.id}:v${closed.body.data.version}`;

    for (const [key, title] of [
      [pausedKey, 'Campaign paused'],
      [closedKey, 'Campaign submissions closed'],
    ] as const) {
      const rows = await h.db.notification.findMany({
        where: { dedupeKey: key },
        select: { userId: true, title: true, data: true, deletedAt: true },
      });
      expect(rows).toHaveLength(count);
      expect(new Set(rows.map((r) => r.userId))).toEqual(new Set(members));
      expect(rows.every((r) => r.title === title)).toBe(true);
      expect(rows[0]!.data).toEqual({ campaignId: c.id, slug: c.slug });
      expect(rows.filter((r) => r.deletedAt !== null).map((r) => r.userId)).toEqual([quiet]);
      expect(await emailsFor(key)).toBe(count - 1);
      expect(
        await h.db.outboxEvent.count({
          where: {
            topic: 'email.notification',
            aggregateId: noEmail,
            payload: { path: ['dedupeKey'], equals: key },
          },
        }),
      ).toBe(0);
    }
    expect(await h.db.notification.count({ where: { userId: left } })).toBe(0);
  }, 120_000);
});
