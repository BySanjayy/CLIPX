/**
 * Campaign assets, budget/pricing reads, gated money endpoints, creators, activity and
 * export (MS §35; D-022, D-025, D-028; BR-218). Real PostgreSQL via the shared harness.
 * Campaign states here are moved directly in the database, along valid transitions only
 * (walkCampaignTo; the status trigger refuses jumps): lifecycle paths are covered in
 * campaigns.integration.test.ts.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CampaignStatus } from '@clipx/contracts';
import { walkCampaignTo } from './modules/marketplace/testing';
import { setupApi, type ApiHarness, type TestClient } from './test-helpers';

const BASE = '/api/v1/campaigns';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7, 7]);

let h: ApiHarness;
let orgA: string;
let owner: TestClient;
let analyst: TestClient;
let ownerB: TestClient;
let member: TestClient;
let outsider: TestClient;
let anon: TestClient;
let keyN = 0;
const key = () => `asset-test-key-${++keyN}`;

async function upload(c: TestClient, organizationId?: string) {
  const csrf = (await c.get('/api/v1/auth/csrf')).body.data.csrfToken as string;
  const q = organizationId ? `&organizationId=${organizationId}` : '';
  const res = await c.agent
    .post(`/api/v1/files?purpose=campaign_asset${q}`)
    .set('X-CSRF-Token', csrf)
    .set('Content-Type', 'image/png')
    .set('X-Filename', 'brief.png')
    .send(PNG);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.id as string;
}

async function campaign(
  title: string,
  visibility: 'PUBLIC' | 'PRIVATE',
  status: CampaignStatus = 'ACTIVE',
) {
  const res = await owner.post(BASE, { organizationId: orgA, title }, { 'Idempotency-Key': key() });
  expect(res.status).toBe(201);
  const id = res.body.data.id as string;
  await owner
    .patch(
      `${BASE}/${id}`,
      {
        visibility,
        rewardModel: 'FIXED_PER_POST',
        rewardRules: { amountPerPostMinor: '25000' },
        requestedRewardBudgetMinor: '750000',
      },
      { 'If-Match': '1' },
    )
    .expect(200);
  await walkCampaignTo(h, id, status);
  return id;
}

const addAsset = (id: string, fileId: string, access: 'PUBLIC' | 'MEMBERS_ONLY') =>
  owner.post(`${BASE}/${id}/assets`, { fileId, kind: 'SOURCE_MATERIAL', access });

beforeAll(async () => {
  process.env.CLIPX_UPLOAD_DIR = mkdtempSync(join(tmpdir(), 'clipx-campaign-assets-'));
  h = await setupApi({
    SANDBOX_FUNDING_ENABLED: 'true',
    UPLOADS_ENABLED: 'true',
    UPLOADS_DEV_SCAN_AUTOCLEAN: 'true',
  });
  await h.setFlag('uploads.enabled', true);
  await h.setFlag('sandbox.funding', true);
  owner = await h.registerVerifiedUser('assets-owner@example.com', {
    intent: 'brand',
    organizationName: 'Asset Brand',
  });
  ownerB = await h.registerVerifiedUser('assets-owner-b@example.com', {
    intent: 'brand',
    organizationName: 'Asset Brand B',
  });
  orgA = (await owner.get('/api/v1/organizations').expect(200)).body.data[0].id;
  analyst = await h.registerVerifiedUser('assets-analyst@example.com');
  const role = await h.db.role.findUniqueOrThrow({ where: { key: 'brand_analyst' } });
  await h.db.organizationMember.create({
    data: {
      organizationId: orgA,
      userId: await h.userId('assets-analyst@example.com'),
      roleId: role.id,
    },
  });
  member = await h.registerVerifiedUser('assets-member@example.com');
  outsider = await h.registerVerifiedUser('assets-outsider@example.com');
  anon = await h.client();
}, 240_000);

afterAll(async () => h?.close());

describe('campaign assets (D-025, BR-218)', () => {
  let publicId: string;
  let privateId: string;
  let publicAsset: string;
  let membersAsset: string;
  let privateAsset: string;

  beforeAll(async () => {
    // Files are attached before approval (F5); the first test then makes both campaigns live.
    publicId = await campaign('Public Asset Campaign', 'PUBLIC', 'DRAFT');
    privateId = await campaign('Private Asset Campaign', 'PRIVATE', 'DRAFT');
    for (const id of [publicId, privateId]) {
      await h.db.campaignMember.create({
        data: {
          campaignId: id,
          creatorId: await h.userId('assets-member@example.com'),
          joinedVia: 'OPEN_JOIN',
        },
      });
    }
  });

  it('attaches clean org or own files only (owner/admin), never pending or foreign ones', async () => {
    const f1 = await upload(owner, orgA);
    const f2 = await upload(owner);
    const f3 = await upload(owner, orgA);
    const res = await addAsset(publicId, f1, 'PUBLIC');
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.data).toMatchObject({ kind: 'SOURCE_MATERIAL', access: 'PUBLIC' });
    publicAsset = res.body.data.id;
    membersAsset = (await addAsset(publicId, f2, 'MEMBERS_ONLY').expect(201)).body.data.id;
    privateAsset = (await addAsset(privateId, f3, 'PUBLIC').expect(201)).body.data.id;
    expect((await addAsset(publicId, f1, 'PUBLIC')).status).toBe(409);

    const foreign = await upload(outsider);
    const r2 = await addAsset(publicId, foreign, 'PUBLIC');
    expect(r2.status).toBe(400);
    const pending = await h.db.file.create({
      data: {
        ownerUserId: await h.userId('assets-owner@example.com'),
        organizationId: orgA,
        purpose: 'campaign_asset',
        storageKey: 'campaign_asset/not-scanned-test',
        originalName: 'pending.png',
        contentType: 'image/png',
        sizeBytes: 12,
        sha256: 'a'.repeat(64),
        scanStatus: 'pending',
      },
    });
    const r3 = await addAsset(publicId, pending.id, 'PUBLIC');
    expect(r3.status).toBe(422);
    expect(r3.body.error.code).toBe('UPLOAD_REJECTED');
    const body = { fileId: f1, kind: 'SOURCE_MATERIAL', access: 'PUBLIC' };
    expect((await analyst.post(`${BASE}/${publicId}/assets`, body)).status).toBe(403);
    expect((await ownerB.post(`${BASE}/${publicId}/assets`, body)).status).toBe(404);
    expect(
      await h.db.auditLog.count({ where: { entityId: publicId, action: 'campaign.asset_added' } }),
    ).toBe(2);
    for (const id of [publicId, privateId]) await walkCampaignTo(h, id, 'ACTIVE');
  });

  it('shows PUBLIC assets to everyone and MEMBERS_ONLY to the org and active members', async () => {
    const ids = (r: { body: { data: { id: string }[] } }) => r.body.data.map((a) => a.id).sort();
    expect(ids(await anon.get(`${BASE}/${publicId}/assets`).expect(200))).toEqual([publicAsset]);
    expect(ids(await outsider.get(`${BASE}/${publicId}/assets`).expect(200))).toEqual([
      publicAsset,
    ]);
    expect(ids(await member.get(`${BASE}/${publicId}/assets`).expect(200))).toEqual(
      [publicAsset, membersAsset].sort(),
    );
    expect(ids(await owner.get(`${BASE}/${publicId}/assets`).expect(200))).toEqual(
      [publicAsset, membersAsset].sort(),
    );
    const content = await anon.get(`${BASE}/${publicId}/assets/${publicAsset}/content`).expect(200);
    expect(Buffer.from(content.body as Buffer).equals(PNG)).toBe(true);
    expect(content.headers['cache-control']).toBe('private, no-store');
    await anon.get(`${BASE}/${publicId}/assets/${membersAsset}/content`).expect(404);
    await member.get(`${BASE}/${publicId}/assets/${membersAsset}/content`).expect(200);
    // Asset ids are scoped to their campaign.
    await owner.get(`${BASE}/${privateId}/assets/${publicAsset}/content`).expect(404);
  });

  it('never exposes a private campaign or its assets to outsiders (BR-218)', async () => {
    for (const c of [anon, outsider, ownerB]) {
      await c.get(`${BASE}/${privateId}`).expect(404);
      await c.get(`${BASE}/${privateId}/assets`).expect(404);
      await c.get(`${BASE}/${privateId}/assets/${privateAsset}/content`).expect(404);
    }
    const seen = await member.get(`${BASE}/${privateId}/assets`).expect(200);
    expect(seen.body.data.map((a: { id: string }) => a.id)).toEqual([privateAsset]);
    await member.get(`${BASE}/${privateId}/assets/${privateAsset}/content`).expect(200);
    // A member who left loses access.
    await h.db.campaignMember.updateMany({
      where: { campaignId: privateId },
      data: { status: 'LEFT', leftAt: new Date() },
    });
    await member.get(`${BASE}/${privateId}/assets`).expect(404);
  });

  it('removes assets (soft delete) for org editors only', async () => {
    await analyst.del(`${BASE}/${publicId}/assets/${membersAsset}`).expect(403);
    await ownerB.del(`${BASE}/${publicId}/assets/${membersAsset}`).expect(404);
    // Live campaigns keep their files (F5); editors remove them before approval.
    const locked = await owner.del(`${BASE}/${publicId}/assets/${membersAsset}`).expect(409);
    expect(locked.body.error.code).toBe('ASSETS_LOCKED');
    // A live campaign never returns to DRAFT (STATE_MACHINES §1, enforced by the status trigger),
    // so removal is shown on a draft carrying the same two kinds of file.
    const draftId = await campaign('Draft Asset Campaign', 'PUBLIC', 'DRAFT');
    const kept = (await addAsset(draftId, await upload(owner, orgA), 'PUBLIC').expect(201)).body
      .data.id as string;
    const removed = (await addAsset(draftId, await upload(owner), 'MEMBERS_ONLY').expect(201)).body
      .data.id as string;
    await analyst.del(`${BASE}/${draftId}/assets/${removed}`).expect(403);
    await ownerB.del(`${BASE}/${draftId}/assets/${removed}`).expect(404);
    await owner.del(`${BASE}/${draftId}/assets/${removed}`).expect(204);
    await owner.del(`${BASE}/${draftId}/assets/${removed}`).expect(404);
    const list = await owner.get(`${BASE}/${draftId}/assets`).expect(200);
    expect(list.body.data.map((a: { id: string }) => a.id)).toEqual([kept]);
    const row = await h.db.campaignAsset.findUniqueOrThrow({ where: { id: removed } });
    expect(row.deletedAt).not.toBeNull();
    // The live campaign's files are untouched.
    const live = await owner.get(`${BASE}/${publicId}/assets`).expect(200);
    expect(live.body.data.map((a: { id: string }) => a.id).sort()).toEqual(
      [publicAsset, membersAsset].sort(),
    );
  });
});

describe('budget, pricing and gated money endpoints (D-022, D-028)', () => {
  let id: string;
  beforeAll(async () => {
    id = await campaign('Budget Campaign', 'PUBLIC', 'FUNDING_REQUIRED');
  });

  it('returns the requested budget with Phase 3 values as null, never zeros', async () => {
    const res = await analyst.get(`${BASE}/${id}/budget`).expect(200);
    expect(res.body.data).toEqual({
      campaignId: id,
      currency: 'INR',
      requestedRewardBudgetMinor: '750000',
      funding: { status: 'not_funded', simulated: false },
      committedMinor: null,
      rewardedMinor: null,
      remainingMinor: null,
      availability: 'available_with_tracking_phase_3',
    });
    await owner.post(`${BASE}/${id}/sandbox-funding`, {}, { 'Idempotency-Key': key() }).expect(201);
    const funded = await owner.get(`${BASE}/${id}/budget`).expect(200);
    expect(funded.body.data.funding).toEqual({
      status: 'simulated_funded',
      simulated: true,
      simulatedAmountMinor: '750000',
      currency: 'INR',
      recordedAt: expect.any(String),
      label: 'Simulated — test only, no money moved',
    });
    await ownerB.get(`${BASE}/${id}/budget`).expect(404);
    await outsider.get(`${BASE}/${id}/budget`).expect(404);
  });

  it('reports fees, taxes and processing charges as unconfigured (D-028)', async () => {
    const res = await owner.get(`${BASE}/${id}/pricing-estimate`).expect(200);
    const unconfigured = { status: 'unconfigured', amountMinor: null };
    expect(res.body.data).toMatchObject({
      requestedRewardBudgetMinor: '750000',
      currency: 'INR',
      rewardModel: 'FIXED_PER_POST',
      platformFee: unconfigured,
      taxes: unconfigured,
      processingCharges: unconfigured,
      totalPayable: unconfigured,
    });
  });

  it('answers FEATURE_DISABLED for Phase 3/4 money endpoints (after the access check)', async () => {
    for (const p of ['budget-history', 'analytics']) {
      const res = await owner.get(`${BASE}/${id}/${p}`);
      expect(res.status, p).toBe(403);
      expect(res.body.error.code).toBe('FEATURE_DISABLED');
      expect((await ownerB.get(`${BASE}/${id}/${p}`)).status).toBe(404);
    }
    for (const p of ['funding/quote', 'funding/order', 'topups/quote', 'topups/order']) {
      const res = await owner.post(`${BASE}/${id}/${p}`, {}, { 'Idempotency-Key': key() });
      expect(res.status, p).toBe(403);
      expect(res.body.error.code).toBe('FEATURE_DISABLED');
      expect((await ownerB.post(`${BASE}/${id}/${p}`, {})).status).toBe(404);
    }
  });
});

describe('creators, activity and export', () => {
  let id: string;
  beforeAll(async () => {
    id = await campaign('Roster Campaign', 'PUBLIC');
    const tricky = await h.db.user.create({
      data: {
        email: 'tricky@example.com',
        displayName: 'Account name (never exported)',
        passwordHash: 'x',
        // Brand-facing outputs use the public profile name (security review F3).
        creatorProfile: {
          create: { displayName: '=HYPERLINK("http://x")', niches: [], languages: [] },
        },
      },
    });
    await h.db.campaignMember.create({
      data: { campaignId: id, creatorId: tricky.id, joinedVia: 'OPEN_JOIN' },
    });
    await h.db.campaignMember.create({
      data: {
        campaignId: id,
        creatorId: await h.userId('assets-member@example.com'),
        joinedVia: 'APPLICATION',
      },
    });
  });

  it('lists members for org viewers with cursor paging', async () => {
    const page1 = await analyst.get(`${BASE}/${id}/creators?limit=1`).expect(200);
    expect(page1.body.data).toHaveLength(1);
    expect(page1.body.data[0]).toMatchObject({ status: 'ACTIVE', joinedVia: 'OPEN_JOIN' });
    expect(page1.body.data[0]).not.toHaveProperty('email');
    const cursor = page1.body.meta.pagination.nextCursor as string;
    const page2 = await analyst.get(`${BASE}/${id}/creators?limit=1&cursor=${cursor}`).expect(200);
    expect(page2.body.data[0]).toMatchObject({ joinedVia: 'APPLICATION' });
    expect(page2.body.meta.pagination.nextCursor).toBeNull();
    await member.get(`${BASE}/${id}/creators`).expect(404);
    await ownerB.get(`${BASE}/${id}/creators`).expect(404);
    await owner.get(`${BASE}/${id}/creators?bogus=1`).expect(400);
  });

  it('shows the audit trail without network details', async () => {
    const res = await owner.get(`${BASE}/${id}/activity`).expect(200);
    const actions = res.body.data.map((a: { action: string }) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['campaign.created', 'campaign.draft_saved']));
    for (const a of res.body.data) {
      expect(Object.keys(a).sort()).toEqual(
        ['action', 'actor', 'after', 'before', 'createdAt', 'id', 'metadata'].sort(),
      );
    }
    expect(
      res.body.data.find((a: { action: string }) => a.action === 'campaign.created').actor,
    ).toMatchObject({ displayName: 'assets-owner', type: 'user' });
    await outsider.get(`${BASE}/${id}/activity`).expect(404);
  });

  it('exports members as CSV with formula cells neutralised, and audits the export', async () => {
    const res = await analyst.get(`${BASE}/${id}/export`).expect(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toMatch(
      /attachment; filename="campaign-roster-campaign/,
    );
    const lines = (res.text as string).trim().split('\r\n');
    expect(lines[0]).toBe(
      'member_id,creator_id,display_name,handle,status,joined_via,joined_at,left_at,accepted_rule_version',
    );
    expect(lines).toHaveLength(3);
    expect(res.text).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(res.text).not.toContain('tricky@example.com');
    expect(
      await h.db.auditLog.count({ where: { entityId: id, action: 'campaign.creators_exported' } }),
    ).toBe(1);
    await ownerB.get(`${BASE}/${id}/export`).expect(404);
  });
});
