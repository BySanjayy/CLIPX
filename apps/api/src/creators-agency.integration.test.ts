import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pino } from 'pino';
import { loadServerEnv } from '@clipx/config';
import { effectiveOrgAccess } from './lib/org-access';
import { setupApi, type ApiHarness, type TestClient } from './test-helpers';

/**
 * Agency workflows (MS §34, §44; delegation model D-031): client invitations, acceptance,
 * delegated (campaign-only) access, cross-client reads, and revocation on the next request.
 */
let h: ApiHarness;
const API = '/api/v1';

let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(++seq).toString(36)}`;
const key = () => ({ 'Idempotency-Key': `key-${uniq()}-abcdef` });

interface Org {
  c: TestClient;
  userId: string;
  orgId: string;
  slug: string;
}
interface Member {
  c: TestClient;
  userId: string;
}

async function org(name: string, intent: 'brand' | 'agency'): Promise<Org> {
  const email = `owner-${uniq()}@example.com`;
  const c = await h.registerVerifiedUser(email, { intent, organizationName: name });
  const userId = await h.userId(email);
  const o = await h.db.organization.findFirstOrThrow({ where: { createdById: userId } });
  return { c, userId, orgId: o.id, slug: o.slug };
}

async function member(orgId: string, roleKey: string): Promise<Member> {
  const email = `${roleKey}-${uniq()}@example.com`;
  const c = await h.registerVerifiedUser(email);
  const userId = await h.userId(email);
  const role = await h.db.role.findUniqueOrThrow({ where: { key: roleKey } });
  await h.db.organizationMember.create({
    data: { organizationId: orgId, userId, roleId: role.id },
  });
  return { c, userId };
}

let agency: Org;
let manager: Member;
let agencyStaff: Member; // brand_member role inside the agency: no delegated access
let client: Org;
let clientAdmin: Member;
let clientAnalyst: Member;
let other: Org;
let relId: string;
let clientCampaigns: string[];

beforeAll(async () => {
  h = await setupApi();
  agency = await org('Reel Agency', 'agency');
  manager = await member(agency.orgId, 'agency_manager');
  agencyStaff = await member(agency.orgId, 'brand_member');
  client = await org('Chai Co', 'brand');
  clientAdmin = await member(client.orgId, 'brand_admin');
  clientAnalyst = await member(client.orgId, 'brand_analyst');
  h.rebuild();
  other = await org('Unrelated Brand', 'brand');
  clientCampaigns = [];
  for (const status of ['ACTIVE', 'DRAFT'] as const) {
    const c = await h.db.campaign.create({
      data: {
        organizationId: client.orgId,
        createdById: client.userId,
        title: `Chai ${status}`,
        slug: `chai-${status.toLowerCase()}-${uniq()}`,
        status,
        requestedRewardBudgetMinor: 5_000_000n,
      },
    });
    clientCampaigns.push(c.id);
  }
  await h.db.campaign.create({
    data: {
      organizationId: other.orgId,
      createdById: other.userId,
      title: 'Not a client campaign',
      slug: `other-${uniq()}`,
      status: 'ACTIVE',
    },
  });
}, 180_000);
afterAll(async () => h?.close());
beforeEach(() => h.rebuild());

const invite = (c: TestClient, slug: string, k = key()) =>
  c.post(`${API}/agencies/${agency.orgId}/client-invitations`, { clientOrganizationSlug: slug }, k);

describe('agency routes require an agency organization', () => {
  it('404s for brand organizations and outsiders, 403 for agency members lacking permission', async () => {
    const brandPath = await client.c.get(`${API}/agencies/${client.orgId}/clients`);
    expect(brandPath.status).toBe(404);
    expect(
      (
        await client.c.post(
          `${API}/agencies/${client.orgId}/client-invitations`,
          { clientOrganizationSlug: other.slug },
          key(),
        )
      ).status,
    ).toBe(404);
    expect((await other.c.get(`${API}/agencies/${agency.orgId}/clients`)).status).toBe(404);
    await agencyStaff.c.get(`${API}/agencies/${agency.orgId}/clients`).expect(200);
    const staffInvite = await invite(agencyStaff.c, client.slug);
    expect(staffInvite.status).toBe(403);
    for (const p of ['campaigns', 'reports', 'analytics']) {
      expect((await agencyStaff.c.get(`${API}/agencies/${agency.orgId}/${p}`)).status, p).toBe(403);
    }
  });
});

describe('client invitation, acceptance and delegated access', () => {
  it('invites an active brand organization (idempotent) and notifies its owners/admins', async () => {
    expect(
      (
        await manager.c.post(`${API}/agencies/${agency.orgId}/client-invitations`, {
          clientOrganizationSlug: client.slug,
        })
      ).status,
    ).toBe(400); // Idempotency-Key required
    expect((await invite(manager.c, 'no-such-org')).status).toBe(404);
    expect((await invite(manager.c, agency.slug)).status).toBe(404); // agencies cannot be clients

    const k = key();
    const res = await invite(manager.c, client.slug, k).expect(201);
    expect(res.body.data).toMatchObject({
      status: 'invited',
      agency: { id: agency.orgId },
      client: { id: client.orgId, slug: client.slug },
      acceptedAt: null,
    });
    relId = res.body.data.id;
    const replay = await invite(manager.c, client.slug, k).expect(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    // A second invitation while pending returns the same relationship, no new notification.
    const again = await invite(manager.c, client.slug).expect(200);
    expect(again.body.data.id).toBe(relId);

    const row = await h.db.agencyClient.findUniqueOrThrow({ where: { id: relId } });
    expect(row).toMatchObject({ status: 'invited', invitedById: manager.userId });
    const notified = await h.db.notification.findMany({
      where: {
        type: 'agency_client_invitation',
        data: { path: ['relationshipId'], equals: relId },
      },
    });
    expect(notified.map((n) => n.userId).sort()).toEqual(
      [client.userId, clientAdmin.userId].sort(),
    );
    expect(notified[0]!.body).toContain('Reel Agency');
    expect(
      await h.db.outboxEvent.count({
        where: {
          topic: 'email.notification',
          aggregateId: { in: [client.userId, clientAdmin.userId] },
          // Welcome emails (sent on email verification) are also email.notification events.
          payload: { path: ['type'], equals: 'agency_client_invitation' },
        },
      }),
    ).toBe(2);
    const audits = await h.db.auditLog.findMany({
      where: { action: 'agency_client.invited', entityId: relId },
    });
    expect(audits.map((a) => a.organizationId).sort()).toEqual([agency.orgId, client.orgId].sort());
  });

  it('grants nothing before acceptance', async () => {
    expect((await manager.c.get(`${API}/organizations/${client.orgId}/dashboard`)).status).toBe(
      404,
    );
    const camps = await manager.c.get(`${API}/agencies/${agency.orgId}/campaigns`).expect(200);
    expect(camps.body.data).toEqual([]);
  });

  it('lets only the client’s owners/admins accept; both sides can read the relationship', async () => {
    expect((await manager.c.post(`${API}/agency-relationships/${relId}/accept`)).status).toBe(403);
    expect((await clientAnalyst.c.post(`${API}/agency-relationships/${relId}/accept`)).status).toBe(
      403,
    );
    expect((await other.c.get(`${API}/agency-relationships/${relId}`)).status).toBe(404);
    expect((await other.c.post(`${API}/agency-relationships/${relId}/accept`)).status).toBe(404);
    await manager.c.get(`${API}/agency-relationships/${relId}`).expect(200);
    await clientAnalyst.c.get(`${API}/agency-relationships/${relId}`).expect(200);

    const res = await clientAdmin.c.post(`${API}/agency-relationships/${relId}/accept`).expect(200);
    expect(res.body.data.status).toBe('active');
    expect(res.body.data.acceptedAt).toBeTruthy();
    const row = await h.db.agencyClient.findUniqueOrThrow({ where: { id: relId } });
    expect(row).toMatchObject({ status: 'active', acceptedById: clientAdmin.userId });
    const again = await client.c.post(`${API}/agency-relationships/${relId}/accept`);
    expect(again.status).toBe(409);
    expect(
      await h.db.auditLog.count({ where: { action: 'agency_client.accepted', entityId: relId } }),
    ).toBe(2);
    const agencyNotes = await h.db.notification.findMany({
      where: {
        title: 'Client invitation accepted',
        data: { path: ['relationshipId'], equals: relId },
      },
    });
    expect(agencyNotes.map((n) => n.userId).sort()).toEqual([agency.userId, manager.userId].sort());
  });

  it('delegates campaign work only: read client data, never members, settings or brands', async () => {
    const ctx = {
      env: loadServerEnv(h.envSource),
      db: h.db,
      logger: pino({ level: 'silent' }),
    };
    const access = await effectiveOrgAccess(ctx, manager.userId, client.orgId);
    expect(access).toMatchObject({ via: 'agency', agencyOrganizationId: agency.orgId });
    expect(access!.permissions.has('campaign:read')).toBe(true);
    for (const p of ['org:members:manage', 'org:members:invite', 'org:update', 'billing:fund']) {
      expect(access!.permissions.has(p as never), p).toBe(false);
    }

    await manager.c.get(`${API}/organizations/${client.orgId}/dashboard`).expect(200);
    await manager.c.get(`${API}/organizations/${client.orgId}/brands`).expect(200);
    await manager.c.get(`${API}/organizations/${client.orgId}/creator-lists`).expect(200);
    expect(
      (
        await manager.c.post(
          `${API}/organizations/${client.orgId}/brands`,
          { name: 'Agency Brand' },
          key(),
        )
      ).status,
    ).toBe(403);
    expect(
      (await manager.c.post(`${API}/organizations/${client.orgId}/creator-lists`, { name: 'L' }))
        .status,
    ).toBe(403);

    // Member management stays with the client's own members.
    const memberRow = await h.db.organizationMember.findFirstOrThrow({
      where: { organizationId: client.orgId, userId: clientAnalyst.userId },
    });
    const patch = await manager.c.patch(
      `${API}/organizations/${client.orgId}/members/${memberRow.id}`,
      { role: 'brand_admin' },
    );
    expect([403, 404]).toContain(patch.status);
    const inviteMember = await manager.c.post(
      `${API}/organizations/${client.orgId}/invitations`,
      { email: 'intruder@example.com', role: 'brand_admin' },
      key(),
    );
    expect([403, 404]).toContain(inviteMember.status);
    const del = await manager.c.del(`${API}/organizations/${client.orgId}/members/${memberRow.id}`);
    expect([403, 404]).toContain(del.status);
    expect(
      (await h.db.organizationMember.findUniqueOrThrow({ where: { id: memberRow.id } })).roleId,
    ).toBe(memberRow.roleId);
    expect(
      await h.db.organizationInvitation.count({ where: { organizationId: client.orgId } }),
    ).toBe(0);
    // Settings: the Phase 1 route requires direct membership (If-Match given so access is checked).
    const settings = await manager.c.patch(
      `${API}/organizations/${client.orgId}`,
      { name: 'Hijacked' },
      { 'If-Match': '1' },
    );
    expect([403, 404]).toContain(settings.status);
    expect((await h.db.organization.findUniqueOrThrow({ where: { id: client.orgId } })).name).toBe(
      'Chai Co',
    );
  });

  it('shows the client activity feed to the agency for campaign work only, without snapshots', async () => {
    await h.db.auditLog.createMany({
      data: [
        {
          action: 'campaign.created',
          entityType: 'campaign',
          entityId: clientCampaigns[0],
          organizationId: client.orgId,
          actorType: 'user',
          after: { title: 'Chai' },
        },
        {
          action: 'organization.member_invited',
          entityType: 'organization_invitation',
          organizationId: client.orgId,
          actorType: 'user',
          after: { email: 'secret@example.com' },
        },
      ],
    });
    const res = await manager.c.get(`${API}/organizations/${client.orgId}/activity`).expect(200);
    const types = new Set(res.body.data.map((r: { entityType: string }) => r.entityType));
    expect(types.has('campaign')).toBe(true);
    expect(types.has('organization_invitation')).toBe(false);
    expect(types.has('agency_client')).toBe(false);
    expect(JSON.stringify(res.body)).not.toContain('secret@example.com');
    for (const r of res.body.data) expect(r).not.toHaveProperty('after');
    // The client's own owner sees everything, with snapshots.
    const own = await client.c.get(`${API}/organizations/${client.orgId}/activity`).expect(200);
    expect(
      own.body.data.some((r: { entityType: string }) => r.entityType === 'agency_client'),
    ).toBe(true);
  });

  it('lists client campaigns (summary only), reports and analytics across active clients', async () => {
    const res = await manager.c.get(`${API}/agencies/${agency.orgId}/campaigns`).expect(200);
    expect(res.body.data.map((c: { id: string }) => c.id).sort()).toEqual(
      [...clientCampaigns].sort(),
    );
    expect(res.body.data[0].organization).toMatchObject({ id: client.orgId, name: 'Chai Co' });
    expect(JSON.stringify(res.body)).not.toMatch(/Minor|budget|5000000/i);
    const page1 = await manager.c
      .get(`${API}/agencies/${agency.orgId}/campaigns?limit=1`)
      .expect(200);
    expect(page1.body.data).toHaveLength(1);
    const next = page1.body.meta.pagination.nextCursor as string;
    const page2 = await manager.c
      .get(`${API}/agencies/${agency.orgId}/campaigns?limit=1&cursor=${next}`)
      .expect(200);
    expect(page2.body.data[0].id).not.toBe(page1.body.data[0].id);
    expect(
      (
        await manager.c.get(
          `${API}/agencies/${agency.orgId}/campaigns?clientOrganizationId=${other.orgId}`,
        )
      ).status,
    ).toBe(404);

    const reports = await manager.c.get(`${API}/agencies/${agency.orgId}/reports`).expect(200);
    expect(reports.body.data.clients).toHaveLength(1);
    expect(reports.body.data.clients[0]).toMatchObject({
      relationshipId: relId,
      client: { id: client.orgId },
      campaigns: { total: 2, byStatus: { ACTIVE: 1, DRAFT: 1 } },
      activeCreators: 0,
      pendingApplications: 0,
    });
    for (const v of Object.values(reports.body.data.clients[0].metrics)) expect(v).toBeNull();

    const analytics = await agency.c.get(`${API}/agencies/${agency.orgId}/analytics`).expect(200);
    expect(analytics.body.data).toMatchObject({ activeClients: 1, campaigns: { total: 2 } });
    expect(analytics.body.data.availability.effectiveCpm).toBe('available_with_tracking_phase_3');

    const clients = await agencyStaff.c.get(`${API}/agencies/${agency.orgId}/clients`).expect(200);
    expect(clients.body.data.map((r: { id: string; status: string }) => [r.id, r.status])).toEqual([
      [relId, 'active'],
    ]);
  });

  it('ends the relationship (owner/admin only) and revokes access on the very next request', async () => {
    // Warm the same agent/session: access works right before ending.
    await manager.c.get(`${API}/organizations/${client.orgId}/dashboard`).expect(200);
    expect((await manager.c.post(`${API}/agency-relationships/${relId}/end`)).status).toBe(403);
    expect((await clientAnalyst.c.post(`${API}/agency-relationships/${relId}/end`)).status).toBe(
      403,
    );
    const ended = await agency.c.post(`${API}/agency-relationships/${relId}/end`).expect(200);
    expect(ended.body.data.status).toBe('ended');
    expect(ended.body.data.endedAt).toBeTruthy();

    expect((await manager.c.get(`${API}/organizations/${client.orgId}/dashboard`)).status).toBe(
      404,
    );
    expect((await manager.c.get(`${API}/organizations/${client.orgId}/brands`)).status).toBe(404);
    const camps = await manager.c.get(`${API}/agencies/${agency.orgId}/campaigns`).expect(200);
    expect(camps.body.data).toEqual([]);
    const reports = await manager.c.get(`${API}/agencies/${agency.orgId}/reports`).expect(200);
    expect(reports.body.data.clients).toEqual([]);
    expect((await agency.c.post(`${API}/agency-relationships/${relId}/end`)).status).toBe(409);
    expect(
      await h.db.auditLog.count({ where: { action: 'agency_client.ended', entityId: relId } }),
    ).toBe(2);
  });

  it('re-invites an ended relationship on the same row; the client can decline', async () => {
    const res = await invite(agency.c, client.slug).expect(201);
    expect(res.body.data).toMatchObject({ id: relId, status: 'invited', endedAt: null });
    expect(
      await h.db.notification.count({
        where: {
          userId: client.userId,
          type: 'agency_client_invitation',
          data: { path: ['relationshipId'], equals: relId },
        },
      }),
    ).toBe(2);
    const declined = await client.c
      .post(`${API}/agency-relationships/${relId}/decline`)
      .expect(200);
    expect(declined.body.data.status).toBe('declined');
    expect((await client.c.post(`${API}/agency-relationships/${relId}/decline`)).status).toBe(409);
    expect((await client.c.post(`${API}/agency-relationships/${relId}/end`)).status).toBe(409);
    expect((await manager.c.get(`${API}/organizations/${client.orgId}/dashboard`)).status).toBe(
      404,
    );
    const list = await manager.c
      .get(`${API}/agencies/${agency.orgId}/clients?status=declined`)
      .expect(200);
    expect(list.body.data.map((r: { id: string }) => r.id)).toEqual([relId]);
    expect(
      (await manager.c.get(`${API}/agencies/${agency.orgId}/clients?status=active`)).body.data,
    ).toEqual([]);
    expect((await manager.c.get(`${API}/agencies/${agency.orgId}/clients?status=x`)).status).toBe(
      400,
    );
  });

  it('caps client invitations per inviter (D-030 values)', async () => {
    const capped = await member(agency.orgId, 'agency_manager');
    await h.db.auditLog.createMany({
      data: Array.from({ length: 20 }, () => ({
        action: 'agency_client.invited',
        entityType: 'agency_client',
        organizationId: agency.orgId,
        actorUserId: capped.userId,
        actorType: 'user',
      })),
    });
    const res = await invite(capped.c, other.slug);
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(await h.db.agencyClient.count({ where: { clientOrgId: other.orgId } })).toBe(0);
  });
});

describe('client invitation idempotency (criterion 19)', () => {
  it('replays the stored result for the same key + payload; a different payload is 409', async () => {
    const agencyOrg = await org('Replay Agency', 'agency');
    const first = await org('Replay Client One', 'brand');
    const second = await org('Replay Client Two', 'brand');
    const url = `${API}/agencies/${agencyOrg.orgId}/client-invitations`;
    const k = key();
    const created = await agencyOrg.c
      .post(url, { clientOrganizationSlug: first.slug }, k)
      .expect(201);
    const replay = await agencyOrg.c
      .post(url, { clientOrganizationSlug: first.slug }, k)
      .expect(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body.data).toEqual(created.body.data);

    const conflict = await agencyOrg.c
      .post(url, { clientOrganizationSlug: second.slug }, k)
      .expect(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(await h.db.agencyClient.count({ where: { agencyOrgId: agencyOrg.orgId } })).toBe(1);
    expect(await h.db.agencyClient.count({ where: { clientOrgId: second.orgId } })).toBe(0);
    const audits = await h.db.auditLog.findMany({
      where: { action: 'agency_client.invited', entityId: created.body.data.id },
    });
    expect(audits).toHaveLength(2); // one row per side, written once
    for (const a of audits) {
      expect(a.requestId).toBeTruthy();
      expect(a.requestId).toBe(created.headers['x-request-id']);
    }
  });
});

describe('client-side relationship list (GET /organizations/:id/agency-relationships)', () => {
  it('lists the client org relationships for its members only', async () => {
    const agencyOrg = await org('List Agency', 'agency');
    const clientOrg = await org('List Client', 'brand');
    await agencyOrg.c
      .post(
        `${API}/agencies/${agencyOrg.orgId}/client-invitations`,
        { clientOrganizationSlug: clientOrg.slug },
        key(),
      )
      .expect(201);
    const res = await clientOrg.c
      .get(`/api/v1/organizations/${clientOrg.orgId}/agency-relationships`)
      .expect(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ status: 'invited', agency: { name: 'List Agency' } });
    // The agency (not a member of the client org) cannot list the client's relationships.
    await agencyOrg.c
      .get(`/api/v1/organizations/${clientOrg.orgId}/agency-relationships`)
      .expect(404);
  });
});
