/**
 * Regression tests for the Phase 2 independent security review (findings 1-4, 6-11, 14).
 * Real PostgreSQL via the shared harness; states and links are arranged directly in the
 * database where the path under test is not the one that creates them.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PASSWORD, setupApi, type ApiHarness, type TestClient } from './test-helpers';
import {
  brand,
  connect,
  creator,
  makeCampaign,
  orgMember,
  type BrandActor,
} from './modules/marketplace/testing';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7, 7]);
let h: ApiHarness;
let owner: BrandActor;
let n = 0;
const tok = () => `sr${Date.now().toString(36)}${++n}`;

async function upload(c: TestClient, organizationId?: string, filename = 'brief.png') {
  const csrf = (await c.get('/api/v1/auth/csrf')).body.data.csrfToken as string;
  const q = organizationId ? `&organizationId=${organizationId}` : '';
  return c.agent
    .post(`/api/v1/files?purpose=campaign_asset${q}`)
    .set('X-CSRF-Token', csrf)
    .set('Content-Type', 'image/png')
    .set('X-Filename', filename)
    .send(PNG);
}

beforeAll(async () => {
  process.env.CLIPX_UPLOAD_DIR = mkdtempSync(join(tmpdir(), 'clipx-security-review-'));
  h = await setupApi({
    SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'true',
    UPLOADS_ENABLED: 'true',
    UPLOADS_DEV_SCAN_AUTOCLEAN: 'true',
  });
  await h.setFlag('sandbox.platform_connections', true);
  await h.setFlag('uploads.enabled', true);
  owner = await brand(h, 'Review Brand');
}, 240_000);
afterAll(async () => h?.close());
beforeEach(() => h.rebuild());

describe('F1: expired assigned invitations', () => {
  it('stop granting visibility and never block a fresh invitation', async () => {
    const handle = tok();
    const fan = await creator(h, { handle });
    const priv = await makeCampaign(h, owner, { visibility: 'PRIVATE' });
    await owner.client
      .post(`/api/v1/campaigns/${priv.id}/invitations`, {
        type: 'ASSIGNED',
        creatorHandle: handle,
        expiresInDays: 7,
      })
      .expect(201);
    await fan.client.get(`/api/v1/campaigns/${priv.id}`).expect(200);
    await h.db.campaignInvitation.updateMany({
      where: { campaignId: priv.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await fan.client.get(`/api/v1/campaigns/${priv.id}`).expect(404);
    await fan.client.get(`/api/v1/campaigns/${priv.id}/membership`).expect(404);
    // Re-inviting works even before the expiry job runs.
    await owner.client
      .post(`/api/v1/campaigns/${priv.id}/invitations`, {
        type: 'ASSIGNED',
        creatorHandle: handle,
        expiresInDays: 7,
      })
      .expect(201);
    const rows = await h.db.campaignInvitation.findMany({ where: { campaignId: priv.id } });
    expect(rows.map((r) => r.status).sort()).toEqual(['EXPIRED', 'PENDING']);
  });
});

describe('F2 + F3: brand-facing activity and creator names', () => {
  it('hides staff identities, limits snapshots, and never shows a creator account name', async () => {
    const c = await makeCampaign(h, owner, {});
    const staffEmail = `staff-${tok()}@example.com`;
    await h.registerVerifiedUser(staffEmail);
    await h.grantPlatformRole(staffEmail, 'platform_admin');
    await h.db.auditLog.create({
      data: {
        action: 'campaign.rejected',
        entityType: 'campaign',
        entityId: c.id,
        organizationId: owner.orgId,
        actorUserId: await h.userId(staffEmail),
        actorType: 'admin',
        before: { requestedRewardBudgetMinor: '100' },
      },
    });
    const analyst = await orgMember(h, owner.orgId, 'brand_analyst');
    for (const viewer of [owner.client, analyst.client]) {
      const feed = await viewer.get(`/api/v1/campaigns/${c.id}/activity`).expect(200);
      const row = feed.body.data.find((a: { action: string }) => a.action === 'campaign.rejected');
      expect(row.actor).toEqual({ userId: null, displayName: 'Platform team', type: 'staff' });
      const org = await viewer.get(`/api/v1/organizations/${owner.orgId}/activity`).expect(200);
      const orgRow = org.body.data.find(
        (a: { action: string }) => a.action === 'campaign.rejected',
      );
      expect(orgRow.actor).toEqual({ userId: null, displayName: 'Platform team' });
    }
    const asAnalyst = await analyst.client.get(`/api/v1/campaigns/${c.id}/activity`).expect(200);
    expect(asAnalyst.body.data.every((a: { before: unknown }) => a.before === null)).toBe(true);

    const fan = await creator(h, { handle: tok() });
    await h.db.user.update({
      where: { id: fan.userId },
      data: { displayName: 'Private Legal Name' },
    });
    await h.db.creatorProfile.update({
      where: { userId: fan.userId },
      data: { displayName: 'Public Clipper' },
    });
    await connect(h, fan.userId);
    await fan.client.post(`/api/v1/campaigns/${c.id}/join`, {}).expect(201);
    const list = await owner.client.get(`/api/v1/campaigns/${c.id}/creators`).expect(200);
    expect(JSON.stringify(list.body)).not.toContain('Private Legal Name');
    expect(JSON.stringify(list.body)).toContain('Public Clipper');
    const csv = await owner.client.get(`/api/v1/campaigns/${c.id}/export`).expect(200);
    expect(csv.text).not.toContain('Private Legal Name');
    expect(csv.text).toContain('Public Clipper');
  });
});

describe('F4 + F8: file scoping and upload robustness', () => {
  it('refuses cross-organization reuse and read-only uploads; tolerates bad filenames', async () => {
    const other = await brand(h, 'Second Brand');
    // The owner of brand A is also an admin of brand B (e.g. a shared employee).
    const role = await h.db.role.findUniqueOrThrow({ where: { key: 'brand_admin' } });
    await h.db.organizationMember.create({
      data: { organizationId: other.orgId, userId: owner.userId, roleId: role.id },
    });
    const fileA = await upload(owner.client, owner.orgId);
    expect(fileA.status, JSON.stringify(fileA.body)).toBe(201);
    const bCampaign = await makeCampaign(h, other, { status: 'DRAFT' });
    const attach = await owner.client.post(`/api/v1/campaigns/${bCampaign.id}/assets`, {
      fileId: fileA.body.data.id,
      kind: 'SOURCE_MATERIAL',
      access: 'PUBLIC',
    });
    expect(attach.status).toBe(400);
    expect(attach.body.error.code).toBe('VALIDATION_FAILED');

    const analyst = await orgMember(h, owner.orgId, 'brand_analyst');
    const denied = await upload(analyst.client, owner.orgId);
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('PERMISSION_DENIED');

    const before = await h.db.file.count();
    const odd = await upload(owner.client, undefined, '%E0%A4');
    expect(odd.status, JSON.stringify(odd.body)).toBe(201);
    expect(odd.body.data.name).toBe('file');
    expect(await h.db.file.count()).toBe(before + 1);
  });
});

describe('F6: invitations never bypass the application step', () => {
  it('revokes pending invitations when a draft leaves PRIVATE and refuses stale links', async () => {
    const draft = await makeCampaign(h, owner, { status: 'DRAFT', visibility: 'PRIVATE' });
    await owner.client
      .post(`/api/v1/campaigns/${draft.id}/invitations`, { type: 'LINK', expiresInDays: 7 })
      .expect(201);
    const { version } = await h.db.campaign.findUniqueOrThrow({ where: { id: draft.id } });
    await owner.client
      .patch(
        `/api/v1/campaigns/${draft.id}`,
        { visibility: 'APPLICATION_ONLY' },
        { 'If-Match': String(version) },
      )
      .expect(200);
    const inv = await h.db.campaignInvitation.findFirstOrThrow({ where: { campaignId: draft.id } });
    expect(inv.status).toBe('REVOKED');

    // Defence in depth: a pending link on a campaign that is no longer private is refused.
    const live = await makeCampaign(h, owner, { visibility: 'PRIVATE' });
    const created = await owner.client
      .post(`/api/v1/campaigns/${live.id}/invitations`, { type: 'LINK', expiresInDays: 7 })
      .expect(201);
    await h.db.campaign.update({
      where: { id: live.id },
      data: { visibility: 'APPLICATION_ONLY' },
    });
    const fan = await creator(h);
    await connect(h, fan.userId);
    const accept = await fan.client.post(
      `/api/v1/campaign-invitations/${created.body.data.token}/accept`,
      {},
    );
    expect(accept.status).toBe(409);
    expect(await h.db.campaignMember.count({ where: { campaignId: live.id } })).toBe(0);
  });
});

describe('F7 + F9: input bounds never become 500s', () => {
  it('rejects out-of-range money and version numbers with VALIDATION_FAILED (400)', async () => {
    const anon = await h.client();
    const money = await anon.get('/api/v1/campaigns?minBudgetMinor=99999999999999999999');
    expect(money.status).toBe(400);
    expect(money.body.error.code).toBe('VALIDATION_FAILED');
    const fan = await creator(h);
    const v = await fan.client.post(
      '/api/v1/applications/00000000-0000-4000-8000-000000000000/withdraw',
      { expectedVersion: 3_000_000_000 },
    );
    expect(v.status).toBe(400);
    expect(v.body.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('F10 + F11: agency ties', () => {
  it('blocks featuring by staff tied through an agency; picks the delegating agency role', async () => {
    const t = tok();
    const c = await makeCampaign(h, owner, { title: `${t} featured` });
    const adminEmail = `agency-admin-${t}@example.com`;
    const adminClient = await h.registerVerifiedUser(adminEmail, {
      intent: 'agency',
      organizationName: 'Staff Side Agency',
    });
    const agencyId = (await adminClient.get('/api/v1/organizations').expect(200)).body.data[0].id;
    await h.db.agencyClient.create({
      data: { agencyOrgId: agencyId, clientOrgId: owner.orgId, status: 'active' },
    });
    await h.grantPlatformRole(adminEmail, 'platform_admin');
    await adminClient.post('/api/v1/auth/reauthenticate', { password: PASSWORD }).expect(200);
    const feature = await adminClient.post('/api/v1/admin/featured-placements', {
      campaignId: c.id,
    });
    expect(feature.status).toBe(403);
    expect(feature.body.error.code).toBe('PERMISSION_DENIED');

    // U is brand_analyst in agency A and agency_owner in agency B; both serve the client.
    const uEmail = `multi-agency-${t}@example.com`;
    const u = await h.registerVerifiedUser(uEmail, {
      intent: 'agency',
      organizationName: 'Agency B',
    });
    const agencyB = (await u.get('/api/v1/organizations').expect(200)).body.data[0].id;
    const aOwner = await h.registerVerifiedUser(`agency-a-${t}@example.com`, {
      intent: 'agency',
      organizationName: 'Agency A',
    });
    const agencyA = (await aOwner.get('/api/v1/organizations').expect(200)).body.data[0].id;
    const analystRole = await h.db.role.findUniqueOrThrow({ where: { key: 'brand_analyst' } });
    await h.db.organizationMember.create({
      data: { organizationId: agencyA, userId: await h.userId(uEmail), roleId: analystRole.id },
    });
    const client = await brand(h, 'Shared Client');
    await h.db.agencyClient.createMany({
      data: [
        { agencyOrgId: agencyA, clientOrgId: client.orgId, status: 'active' },
        { agencyOrgId: agencyB, clientOrgId: client.orgId, status: 'active' },
      ],
    });
    await u.get(`/api/v1/organizations/${client.orgId}/campaigns`).expect(200);
  });
});

describe('F14: refresh grace issues one sibling only', () => {
  it('treats a second replay inside the window as reuse and revokes the session', async () => {
    const email = `grace-${tok()}@example.com`;
    await h.registerVerifiedUser(email);
    const csrfRes = await request(h.app).get('/api/v1/auth/csrf');
    const csrf = csrfRes.body.data.csrfToken as string;
    const csrfCookie = ([] as string[])
      .concat(csrfRes.headers['set-cookie'] ?? [])
      .find((x) => x.startsWith('clipx_csrf='))!
      .split(';')[0]!;
    const login = await request(h.app)
      .post('/api/v1/auth/login')
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrf)
      .send({ email, password: PASSWORD })
      .expect(200);
    const rt = ([] as string[])
      .concat(login.headers['set-cookie'] ?? [])
      .find((x) => x.startsWith('clipx_rt='))!
      .split(';')[0]!;
    const send = () =>
      request(h.app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', [rt, csrfCookie])
        .set('X-CSRF-Token', csrf);
    expect((await send()).status).toBe(200); // rotation
    expect((await send()).status).toBe(200); // concurrent duplicate: one grace sibling
    expect((await send()).status).toBe(401); // any further replay is reuse
    const session = await h.db.authSession.findUniqueOrThrow({
      where: { id: login.body.data.sessionId },
    });
    expect(session.revokedReason).toBe('refresh_reuse');
  });
});
