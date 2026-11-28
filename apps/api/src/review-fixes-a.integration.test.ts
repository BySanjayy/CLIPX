/**
 * Regression tests for the Phase 2 final-review corrective batch, part A (D-036):
 * R-2 + P-4 (brand feed identities), R-5 (stored inactive categories), R-6 (support ticket
 * reply races), R-9 (money strings never 500), P-1 (support permissions and masked email),
 * P-2 (no self-review of applications), P-3 (local/test-only simulation gates).
 * Real PostgreSQL via the shared harness.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Request, Response } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadServerEnv, type ServerEnv } from '@clipx/config';
import { devAutocleanScanner, noScanner } from '@clipx/integrations';
import type { AppContext } from './context';
import { requireCapability, scanner, storage } from './lib/capabilities';
import { AppError } from './lib/http';
import { setupApi, type ApiHarness, type TestClient } from './test-helpers';
import {
  brand,
  category,
  connect,
  creator,
  makeCampaign,
  orgMember,
  type Actor,
  type BrandActor,
} from './modules/marketplace/testing';

const API = '/api/v1';
let h: ApiHarness;
let n = 0;
const tok = () => `rf${Date.now().toString(36)}${++n}`;
const idem = () => ({ 'Idempotency-Key': `rfa-${tok()}-key` });

beforeAll(async () => {
  process.env.CLIPX_UPLOAD_DIR = mkdtempSync(join(tmpdir(), 'clipx-review-fixes-a-'));
  h = await setupApi({ SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'true' });
  await h.setFlag('sandbox.platform_connections', true);
}, 240_000);
afterAll(async () => h?.close());

/** A verified user holding one platform role (registered first, so the role is not 'creator' only). */
async function staffUser(role: string): Promise<Actor> {
  const email = `${role.replace('_', '-')}-${tok()}@example.com`;
  const client = await h.registerVerifiedUser(email);
  await h.grantPlatformRole(email, role);
  return { client, userId: await h.userId(email), email };
}

async function agencyFor(clientOrgId: string): Promise<BrandActor> {
  const email = `agency-${tok()}@example.com`;
  const client = await h.registerVerifiedUser(email, {
    intent: 'agency',
    organizationName: `Feed Agency ${tok()}`,
  });
  const userId = await h.userId(email);
  const m = await h.db.organizationMember.findFirstOrThrow({ where: { userId } });
  await h.db.agencyClient.create({
    data: {
      agencyOrgId: m.organizationId,
      clientOrgId,
      status: 'active',
      acceptedAt: new Date(),
    },
  });
  return { client, userId, email, orgId: m.organizationId };
}

/** A creator whose private account name and public profile differ. */
async function namedCreator(
  accountName: string,
  profile: { handle?: string | null; displayName?: string | null },
): Promise<Actor> {
  const c = await creator(h);
  await h.db.user.update({ where: { id: c.userId }, data: { displayName: accountName } });
  await h.db.creatorProfile.update({
    where: { userId: c.userId },
    data: { handle: profile.handle ?? null, displayName: profile.displayName ?? null },
  });
  await connect(h, c.userId);
  return c;
}

type FeedRow = {
  id: string;
  action: string;
  actor: { userId: string | null; displayName: string | null; type?: string } | null;
};

async function orgFeed(viewer: TestClient, orgId: string): Promise<FeedRow[]> {
  const res = await viewer.get(`${API}/organizations/${orgId}/activity?limit=100`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data;
}

async function campaignFeed(viewer: TestClient, campaignId: string): Promise<FeedRow[]> {
  const res = await viewer.get(`${API}/campaigns/${campaignId}/activity?limit=100`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data;
}

// ───────────── R-2 + P-4: brand-facing feed identities ─────────────

describe('R-2 + P-4: brand feeds never show a creator account name', () => {
  let owner: BrandActor;
  let analyst: Actor;
  let agency: BrandActor;

  beforeAll(async () => {
    owner = await brand(h, 'Feed Brand');
    analyst = await orgMember(h, owner.orgId, 'brand_analyst');
    agency = await agencyFor(owner.orgId);
  });

  it('names creators by profile name, else handle, else "Creator"; members by account name', async () => {
    const pub = await makeCampaign(h, owner, {});
    const appOnly = await makeCampaign(h, owner, { visibility: 'APPLICATION_ONLY' });
    const priv = await makeCampaign(h, owner, { visibility: 'PRIVATE' });

    const alpha = await namedCreator('Secret Legal Alpha', {
      handle: `alpha${tok()}`,
      displayName: 'Public Alpha',
    });
    const bravoHandle = `bravo${tok()}`;
    const bravo = await namedCreator('Secret Legal Bravo', { handle: bravoHandle });
    const charlie = await namedCreator('Secret Legal Charlie', {
      handle: `charlie${tok()}`,
      displayName: 'Public Charlie',
    });
    const delta = await namedCreator('Secret Legal Delta', {});

    // Joins and leaves.
    await alpha.client.post(`${API}/campaigns/${pub.id}/join`, {}).expect(201);
    await alpha.client.post(`${API}/campaigns/${pub.id}/leave`, {}).expect(200);
    await delta.client.post(`${API}/campaigns/${pub.id}/join`, {}).expect(201);
    // Applies; the brand declines.
    const app = await bravo.client
      .post(
        `${API}/campaigns/${appOnly.id}/applications`,
        { message: 'I would love to make clips for this.' },
        idem(),
      )
      .expect(201);
    await owner.client
      .post(`${API}/applications/${app.body.data.id}/decline`, { expectedVersion: 1 })
      .expect(200);
    // The delegated agency invites; the creator declines.
    const charlieProfile = await h.db.creatorProfile.findUniqueOrThrow({
      where: { userId: charlie.userId },
    });
    const inv = await agency.client
      .post(`${API}/campaigns/${priv.id}/invitations`, {
        type: 'ASSIGNED',
        creatorHandle: charlieProfile.handle,
        expiresInDays: 7,
      })
      .expect(201);
    await charlie.client
      .post(`${API}/campaign-invitations/${inv.body.data.id}/decline`)
      .expect(200);

    const accountName = async (userId: string) =>
      (await h.db.user.findUniqueOrThrow({ where: { id: userId } })).displayName;
    const ownerName = await accountName(owner.userId);
    const agencyName = await accountName(agency.userId);

    for (const [who, viewer] of [
      ['owner', owner.client],
      ['analyst', analyst.client],
      ['agency', agency.client],
    ] as const) {
      const rows = await orgFeed(viewer, owner.orgId);
      expect(JSON.stringify(rows), who).not.toMatch(/Secret Legal/);
      const byAction = (action: string, userId: string) =>
        rows.find((r) => r.action === action && r.actor?.userId === userId);
      expect(byAction('campaign.member_joined', alpha.userId)?.actor, who).toEqual({
        userId: alpha.userId,
        displayName: 'Public Alpha',
      });
      expect(byAction('campaign.member_left', alpha.userId)?.actor?.displayName, who).toBe(
        'Public Alpha',
      );
      expect(byAction('campaign.member_joined', delta.userId)?.actor?.displayName, who).toBe(
        'Creator',
      );
      expect(byAction('campaign.application_created', bravo.userId)?.actor?.displayName, who).toBe(
        bravoHandle,
      );
      expect(
        byAction('campaign.invitation_declined', charlie.userId)?.actor?.displayName,
        who,
      ).toBe('Public Charlie');
      // Organization members and the delegated agency act under their account names.
      expect(byAction('campaign.application_declined', owner.userId)?.actor?.displayName, who).toBe(
        ownerName,
      );
      expect(byAction('campaign.invitation_created', agency.userId)?.actor?.displayName, who).toBe(
        agencyName,
      );
    }
    // The restricted audit trail keeps the raw actor.
    const raw = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'campaign.member_joined', actorUserId: alpha.userId },
    });
    expect(raw.organizationId).toBe(owner.orgId);
  });

  it('a former member who is a creator appears in the campaign feed by public name only', async () => {
    const draft = await makeCampaign(h, owner, { status: 'DRAFT' });
    const ex = await orgMember(h, owner.orgId, 'brand_admin');
    await h.db.user.update({
      where: { id: ex.userId },
      data: { displayName: 'Secret Legal Echo' },
    });
    await h.db.creatorProfile.create({
      data: { userId: ex.userId, handle: `echo${tok()}`, displayName: 'Public Echo' },
    });
    await ex.client
      .patch(`${API}/campaigns/${draft.id}`, { title: 'Echo edit' }, { 'If-Match': '1' })
      .expect(200);
    // While a member, the account name is shown.
    const before = await campaignFeed(owner.client, draft.id);
    expect(before.find((r) => r.actor?.userId === ex.userId)?.actor?.displayName).toBe(
      'Secret Legal Echo',
    );
    await h.db.organizationMember.deleteMany({
      where: { organizationId: owner.orgId, userId: ex.userId },
    });
    for (const viewer of [owner.client, analyst.client, agency.client]) {
      const rows = await campaignFeed(viewer, draft.id);
      expect(JSON.stringify(rows)).not.toMatch(/Secret Legal/);
      expect(rows.find((r) => r.actor?.userId === ex.userId)?.actor).toEqual({
        userId: ex.userId,
        displayName: 'Public Echo',
        type: 'user',
      });
      const org = await orgFeed(viewer, owner.orgId);
      expect(JSON.stringify(org)).not.toMatch(/Secret Legal/);
    }
  });

  it('former platform staff stay "Platform team" on their admin rows (role revoked, or now a member)', async () => {
    const c = await makeCampaign(h, owner, { status: 'PENDING_REVIEW', ruleVersion: false });
    const revoked = await staffUser('platform_admin');
    const joined = await staffUser('risk_reviewer');
    await h.db.user.update({
      where: { id: revoked.userId },
      data: { displayName: 'Secret Legal Reviewer One' },
    });
    await h.db.user.update({
      where: { id: joined.userId },
      data: { displayName: 'Secret Legal Reviewer Two' },
    });
    for (const [actor, action] of [
      [revoked, 'campaign.rejected'],
      [joined, 'campaign.suspended'],
    ] as const) {
      await h.db.auditLog.create({
        data: {
          action,
          entityType: 'campaign',
          entityId: c.id,
          organizationId: owner.orgId,
          actorUserId: actor.userId,
          actorType: 'admin',
          metadata: { reason: 'Reviewed' },
        },
      });
    }
    // Later: one loses the staff role; the other joins the brand (still holding the role).
    await h.db.userRole.updateMany({
      where: { userId: revoked.userId },
      data: { revokedAt: new Date() },
    });
    const role = await h.db.role.findUniqueOrThrow({ where: { key: 'brand_member' } });
    await h.db.organizationMember.create({
      data: { organizationId: owner.orgId, userId: joined.userId, roleId: role.id },
    });

    for (const viewer of [owner.client, analyst.client, agency.client]) {
      const rows = await campaignFeed(viewer, c.id);
      expect(JSON.stringify(rows)).not.toMatch(/Secret Legal|Reviewer/);
      for (const action of ['campaign.rejected', 'campaign.suspended']) {
        expect(rows.find((r) => r.action === action)?.actor).toEqual({
          userId: null,
          displayName: 'Platform team',
          type: 'staff',
        });
      }
      const org = await orgFeed(viewer, owner.orgId);
      expect(JSON.stringify(org)).not.toMatch(/Secret Legal|Reviewer/);
      for (const action of ['campaign.rejected', 'campaign.suspended']) {
        expect(org.find((r) => r.action === action && r.id)?.actor).toEqual({
          userId: null,
          displayName: 'Platform team',
        });
      }
    }
    // The raw actor stays in the restricted audit trail.
    expect(
      await h.db.auditLog.count({
        where: { entityId: c.id, actorUserId: { in: [revoked.userId, joined.userId] } },
      }),
    ).toBe(2);
  });

  it('outsiders get 404 on both feeds', async () => {
    const c = await makeCampaign(h, owner, {});
    const rival = await brand(h, 'Rival Feed Brand');
    const plain = await creator(h);
    for (const viewer of [rival.client, plain.client]) {
      await viewer.get(`${API}/organizations/${owner.orgId}/activity`).expect(404);
      await viewer.get(`${API}/campaigns/${c.id}/activity`).expect(404);
    }
  });
});

// ───────────── R-5: stored inactive categories ─────────────

describe('R-5: preferences keep stored categories that were deactivated later', () => {
  it('accepts stored inactive slugs, refuses new inactive or unknown ones, never drops silently', async () => {
    const kept = `r5kept${tok()}`;
    const live = `r5live${tok()}`;
    const dormant = `r5dormant${tok()}`;
    await category(h, kept);
    await category(h, live);
    await category(h, dormant, false);
    const c = await creator(h);
    const url = `${API}/creators/me/preferences`;
    await c.client.patch(url, { categories: [kept] }).expect(200);
    await category(h, kept, false); // an administrator deactivates it later

    const saved = await c.client
      .patch(url, { categories: [kept, live], platforms: ['YOUTUBE'], languages: ['hi'] })
      .expect(200);
    expect(saved.body.data).toMatchObject({
      categories: [kept, live],
      platforms: ['YOUTUBE'],
      languages: ['hi'],
    });

    for (const bad of [dormant, `r5nope${tok()}`]) {
      const res = await c.client.patch(url, { categories: [kept, bad], platforms: [] });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      expect(res.body.error.details.fields.categories).toBe(`Unknown category: ${bad}`);
    }
    const row = await h.db.creatorPreference.findUniqueOrThrow({ where: { userId: c.userId } });
    expect(row).toMatchObject({ categories: [kept, live], platforms: ['YOUTUBE'] });

    // Removing the inactive slug is the creator's explicit choice; re-adding it is refused.
    await c.client.patch(url, { categories: [live] }).expect(200);
    const again = await c.client.patch(url, { categories: [live, kept] });
    expect(again.status).toBe(400);
    expect(again.body.error.details.fields.categories).toBe(`Unknown category: ${kept}`);
    expect(
      (await h.db.creatorPreference.findUniqueOrThrow({ where: { userId: c.userId } })).categories,
    ).toEqual([live]);
  });
});

// ───────────── R-6: support ticket reply races ─────────────

describe('R-6: replies never reopen a CLOSED ticket or undo an ESCALATED one', () => {
  let requester: Actor;
  let agent: Actor;

  beforeAll(async () => {
    requester = await creator(h);
    agent = await staffUser('support_agent');
  });

  async function openTicket(subject: string) {
    const res = await requester.client
      .post(
        `${API}/support/tickets`,
        { category: 'TECHNICAL', subject, body: 'Something is broken.' },
        idem(),
      )
      .expect(201);
    return res.body.data.id as string;
  }

  /** Waits until another backend is blocked on a row lock of support_tickets. */
  async function waitForLockWait() {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const [row] = await h.db.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND pid <> pg_backend_pid()
          AND wait_event_type = 'Lock' AND query ILIKE '%support_tickets%'`;
      if (row && row.n > 0) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('the reply never waited on the ticket row lock');
  }

  /** Changes the ticket in an open transaction, fires `fire`, commits once it is blocked. */
  async function raceAgainst(
    ticketId: string,
    status: 'CLOSED' | 'ESCALATED',
    fire: () => Promise<{ status: number; body: { error?: { code: string; details?: unknown } } }>,
  ) {
    let pending!: ReturnType<typeof fire>;
    await h.db.$transaction(
      async (tx) => {
        await tx.supportTicket.update({
          where: { id: ticketId },
          data: {
            status,
            version: { increment: 1 },
            ...(status === 'CLOSED' ? { resolvedAt: new Date() } : {}),
          },
        });
        pending = fire();
        await waitForLockWait();
      },
      { timeout: 30_000, maxWait: 10_000 },
    );
    return pending;
  }

  it('a requester reply racing a close gets 409 and writes nothing', async () => {
    const id = await openTicket('Race close requester');
    const res = await raceAgainst(id, 'CLOSED', () =>
      requester.client
        .post(`${API}/support/tickets/${id}/messages`, { body: 'Are you there?' })
        .then((r) => r),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'CONFLICT', details: { status: 'CLOSED' } });
    expect(await h.db.supportMessage.count({ where: { ticketId: id } })).toBe(1);
    const row = await h.db.supportTicket.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'CLOSED', version: 2 });
    expect(
      await h.db.auditLog.count({
        where: { entityId: id, action: 'support_ticket.requester_replied' },
      }),
    ).toBe(0);
  });

  it('a staff public reply racing a close gets 409 and writes nothing', async () => {
    const id = await openTicket('Race close staff');
    const res = await raceAgainst(id, 'CLOSED', () =>
      agent.client
        .post(`${API}/admin/support/tickets/${id}/messages`, { body: 'We are on it.' })
        .then((r) => r),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'CONFLICT', details: { status: 'CLOSED' } });
    expect(await h.db.supportMessage.count({ where: { ticketId: id } })).toBe(1);
    expect(
      await h.db.notification.count({
        where: { userId: requester.userId, data: { path: ['ticketId'], equals: id } },
      }),
    ).toBe(0);
    expect((await h.db.supportTicket.findUniqueOrThrow({ where: { id } })).status).toBe('CLOSED');
  });

  it('a requester reply racing an escalation keeps the ticket ESCALATED', async () => {
    const id = await openTicket('Race escalate');
    const res = await raceAgainst(id, 'ESCALATED', () =>
      requester.client
        .post(`${API}/support/tickets/${id}/messages`, { body: 'Any news?' })
        .then((r) => r),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const row = await h.db.supportTicket.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'ESCALATED', version: 3 });
    const log = await h.db.auditLog.findFirstOrThrow({
      where: { entityId: id, action: 'support_ticket.requester_replied' },
    });
    expect(log.metadata).toMatchObject({ from: 'ESCALATED', to: 'ESCALATED' });
  });
});

// ───────────── R-9: malformed money strings ─────────────

describe('R-9: malformed money strings are a 400, never a 500', () => {
  it('PATCH /campaigns/:id refuses non-integer budgets and CPM rates', async () => {
    const owner = await brand(h, 'Money Brand');
    const c = await makeCampaign(h, owner, { status: 'DRAFT', rewardModel: 'CPM' });
    const patch = (body: object) =>
      owner.client.patch(`${API}/campaigns/${c.id}`, body, { 'If-Match': String(c.version) });
    for (const value of ['abc', '1.5', '-1', '0', '', '9223372036854775808']) {
      const res = await patch({ requestedRewardBudgetMinor: value });
      expect(res.status, `${value}: ${JSON.stringify(res.body)}`).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    }
    for (const value of ['1.5', 'abc', '0']) {
      const res = await patch({ rewardRules: { ratePerThousandViewsMinor: value } });
      expect(res.status, `${value}: ${JSON.stringify(res.body)}`).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      expect(res.body.error.details.fields['rewardRules.ratePerThousandViewsMinor']).toBeTruthy();
    }
    const row = await h.db.campaign.findUniqueOrThrow({ where: { id: c.id } });
    expect(row.version).toBe(c.version);
    await patch({ requestedRewardBudgetMinor: '250000' }).expect(200);
  });
});

// ───────────── P-1: support queue permissions and masked email ─────────────

describe('P-1: support queue permissions (PERMISSIONS_MATRIX §4.2) and masked requester email', () => {
  let requester: Actor;
  let ticketId: string;
  let messageId: string;
  const staff: Record<string, Actor> = {};

  beforeAll(async () => {
    requester = await creator(h);
    const bytes = Buffer.from('%PDF-1.4 support attachment');
    const stored = await storage().put(bytes, 'support_attachment');
    const file = await h.db.file.create({
      data: {
        ownerUserId: requester.userId,
        purpose: 'support_attachment',
        storageKey: stored.storageKey,
        originalName: 'evidence.pdf',
        contentType: 'application/pdf',
        sizeBytes: stored.sizeBytes,
        sha256: stored.sha256,
        scanStatus: 'clean',
      },
    });
    const t = await requester.client
      .post(
        `${API}/support/tickets`,
        {
          category: 'ACCOUNT',
          subject: 'Masking check',
          body: 'Please look at the attached file.',
          attachmentFileId: file.id,
        },
        idem(),
      )
      .expect(201);
    ticketId = t.body.data.id;
    messageId = (
      await h.db.supportMessage.findFirstOrThrow({ where: { ticketId, attachmentFileId: file.id } })
    ).id;
    for (const role of [
      'support_agent',
      'risk_reviewer',
      'super_admin',
      'platform_admin',
      'finance_admin',
    ]) {
      staff[role] = await staffUser(role);
    }
  });

  const masked = (email: string) => `${email[0]}***${email.slice(email.indexOf('@'))}`;

  it('reads (queue, detail, attachment): support agent, risk reviewer, super admin only', async () => {
    const reads = [
      `${API}/admin/support/tickets?limit=100`,
      `${API}/admin/support/tickets/${ticketId}`,
      `${API}/admin/support/tickets/${ticketId}/messages/${messageId}/attachment`,
    ];
    for (const role of ['support_agent', 'risk_reviewer', 'super_admin']) {
      for (const url of reads) {
        const res = await staff[role]!.client.get(url);
        expect(res.status, `${role} ${url}: ${JSON.stringify(res.body)}`).toBe(200);
      }
    }
    for (const role of ['platform_admin', 'finance_admin']) {
      for (const url of reads) {
        const res = await staff[role]!.client.get(url);
        expect(res.status, `${role} ${url}`).toBe(403);
        expect(res.body.error.code).toBe('PERMISSION_DENIED');
      }
    }
    const plain = await creator(h);
    const anon = await h.client();
    for (const url of reads) {
      expect((await plain.client.get(url)).status, url).toBe(403);
      expect((await anon.get(url)).status, url).toBe(401);
    }
  });

  it('masks the requester email in the queue and the detail for every staff caller', async () => {
    for (const role of ['support_agent', 'risk_reviewer', 'super_admin']) {
      const c = staff[role]!.client;
      const queue = await c.get(`${API}/admin/support/tickets?limit=100`).expect(200);
      const detail = await c.get(`${API}/admin/support/tickets/${ticketId}`).expect(200);
      const row = queue.body.data.find((x: { id: string }) => x.id === ticketId);
      for (const dto of [row, detail.body.data]) {
        expect(dto.requester, role).toMatchObject({
          id: requester.userId,
          email: masked(requester.email),
          emailMasked: true,
        });
      }
      expect(JSON.stringify(queue.body), role).not.toContain(requester.email);
      expect(JSON.stringify(detail.body), role).not.toContain(requester.email);
      for (const t of queue.body.data) expect(t.requester.email).toMatch(/^.\*\*\*@/);
    }
    // Mutation responses carry the same masked DTO.
    const note = await staff
      .support_agent!.client.post(`${API}/admin/support/tickets/${ticketId}/messages`, {
        body: 'internal',
        isInternal: true,
      })
      .expect(201);
    expect(JSON.stringify(note.body)).not.toContain(requester.email);
    expect(note.body.data.requester.emailMasked).toBe(true);
  });

  it('mutations (replies, notes, status, assignment): support agent and super admin only', async () => {
    const t = await requester.client
      .post(
        `${API}/support/tickets`,
        { category: 'OTHER', subject: 'Mutation guard', body: 'Who can change this?' },
        idem(),
      )
      .expect(201);
    const id = t.body.data.id as string;
    const mutations = (version: number) =>
      [
        [`${API}/admin/support/tickets/${id}/messages`, { body: 'Public reply' }],
        [`${API}/admin/support/tickets/${id}/messages`, { body: 'A note', isInternal: true }],
        [
          `${API}/admin/support/tickets/${id}/status`,
          { status: 'PENDING_USER', expectedVersion: version, reason: 'Need details' },
        ],
        [
          `${API}/admin/support/tickets/${id}/assign`,
          { assigneeUserId: staff.support_agent!.userId, reason: 'Triage' },
        ],
      ] as const;
    const anon = await h.client();
    for (const [url, body] of mutations(1)) {
      for (const role of ['risk_reviewer', 'platform_admin', 'finance_admin']) {
        const res = await staff[role]!.client.post(url, body);
        expect(res.status, `${role} ${url}`).toBe(403);
        expect(res.body.error.code).toBe('PERMISSION_DENIED');
      }
      expect((await anon.post(url, body)).status, url).toBe(401);
    }
    expect(await h.db.supportMessage.count({ where: { ticketId: id } })).toBe(1);
    expect(await h.db.supportTicket.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: 'OPEN',
      version: 1,
      assigneeId: null,
    });
    for (const [url, body] of mutations(1)) {
      const res = await staff.support_agent!.client.post(url, body);
      expect(res.status, `support_agent ${url}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
    }
    const v = (await h.db.supportTicket.findUniqueOrThrow({ where: { id } })).version;
    await staff
      .super_admin!.client.post(`${API}/admin/support/tickets/${id}/status`, {
        status: 'RESOLVED',
        expectedVersion: v,
        reason: 'Answered',
      })
      .expect(200);
    await staff
      .super_admin!.client.post(`${API}/admin/support/tickets/${id}/messages`, { body: 'Done' })
      .expect(201);
    // Only holders of admin:support:tickets can be assignees.
    for (const role of ['risk_reviewer', 'platform_admin']) {
      const res = await staff.support_agent!.client.post(
        `${API}/admin/support/tickets/${id}/assign`,
        {
          assigneeUserId: staff[role]!.userId,
          reason: 'Escalate',
        },
      );
      expect(res.status, role).toBe(400);
    }
  });
});

// ───────────── P-2: no self-review of applications ─────────────

describe('P-2: a reviewer cannot decide their own application', () => {
  it('refuses with reviewer_is_applicant before any write; another reviewer can decide', async () => {
    const owner = await brand(h, 'Self Review Brand');
    const appOnly = await makeCampaign(h, owner, { visibility: 'APPLICATION_ONLY' });
    const mod = await creator(h);
    const role = await h.db.role.findUniqueOrThrow({ where: { key: 'brand_moderator' } });
    await h.db.organizationMember.create({
      data: { organizationId: owner.orgId, userId: mod.userId, roleId: role.id },
    });
    await connect(h, mod.userId);
    const app = await mod.client
      .post(
        `${API}/campaigns/${appOnly.id}/applications`,
        { message: 'Applying to my own brand campaign.' },
        idem(),
      )
      .expect(201);
    const id = app.body.data.id as string;
    for (const decision of ['accept', 'decline']) {
      const res = await mod.client.post(`${API}/applications/${id}/${decision}`, {
        expectedVersion: 1,
      });
      expect(res.status, decision).toBe(403);
      expect(res.body.error).toMatchObject({
        code: 'PERMISSION_DENIED',
        details: { reason: 'reviewer_is_applicant' },
      });
    }
    expect(await h.db.campaignApplication.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: 'PENDING',
      version: 1,
      decidedById: null,
    });
    expect(await h.db.campaignMember.count({ where: { campaignId: appOnly.id } })).toBe(0);
    expect(
      await h.db.auditLog.count({
        where: {
          entityId: id,
          action: { in: ['campaign.application_accepted', 'campaign.application_declined'] },
        },
      }),
    ).toBe(0);
    const ok = await owner.client
      .post(`${API}/applications/${id}/accept`, { expectedVersion: 1 })
      .expect(200);
    expect(ok.body.data.status).toBe('ACCEPTED');
    expect(
      await h.db.campaignMember.count({ where: { campaignId: appOnly.id, creatorId: mod.userId } }),
    ).toBe(1);
  });
});

// ───────────── P-3: defence in depth for local/test-only gates ─────────────

describe('P-3: simulation gates work in local and test only, even past config validation', () => {
  const base = loadServerEnv({
    DATABASE_URL: 'postgresql://x@localhost/db',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
  });
  const ctxIn = (APP_ENV: ServerEnv['APP_ENV']) =>
    ({
      env: {
        ...base,
        APP_ENV,
        UPLOADS_DEV_SCAN_AUTOCLEAN: true,
        SANDBOX_PLATFORM_CONNECTIONS_ENABLED: true,
      },
    }) as unknown as AppContext;
  const guard = async (ctx: AppContext) => {
    let passed: unknown = 'not called';
    await requireCapability(ctx, 'SANDBOX_PLATFORM_CONNECTIONS_ENABLED', null)(
      {} as Request,
      {} as Response,
      (e?: unknown) => {
        passed = e;
      },
    );
    return passed;
  };

  it('the dev auto-clean scanner and the sandbox connection routes stay off outside local/test', async () => {
    for (const appEnv of ['local', 'test'] as const) {
      expect(scanner(ctxIn(appEnv)), appEnv).toBe(devAutocleanScanner);
      expect(await guard(ctxIn(appEnv)), appEnv).toBeUndefined();
    }
    for (const appEnv of ['dev', 'staging', 'production'] as const) {
      expect(scanner(ctxIn(appEnv)), appEnv).toBe(noScanner);
      const err = await guard(ctxIn(appEnv));
      expect(err, appEnv).toBeInstanceOf(AppError);
      expect((err as AppError).code, appEnv).toBe('NOT_FOUND');
    }
  });
});
