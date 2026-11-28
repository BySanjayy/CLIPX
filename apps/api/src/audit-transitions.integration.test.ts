/**
 * Audit trail (Phase 2 acceptance criterion 20): every lifecycle transition and admin action
 * reachable in Phase 2 writes an audit_logs row with the actor, the actor type, from/to
 * (before/after and/or metadata, as the service records it), the reason where the endpoint
 * takes one, and the request id the response carried in X-Request-Id.
 *
 * Campaign states are reached through the API; only C7 activation (the scheduling job,
 * tested in apps/worker) is stood in for with a direct UPDATE.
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
const ADMIN = `${API}/admin/campaigns`;

type Res = Awaited<ReturnType<TestClient['get']>>;

let h: ApiHarness;
let owner: BrandActor;
let reviewer: Actor;
/** Support staff for /admin/support (support_agent; platform_admin may not change tickets). */
let supportAgent: Actor;
let fan: Actor;
let agencyOwner: Actor;
let agencyOrgId: string;
let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(++seq).toString(36)}`;
const idem = () => ({ 'Idempotency-Key': `audit-${uniq()}` });
const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const ACCEPT = {
  acceptContentRights: true,
  acceptCampaignPolicy: true,
  acceptCommercialTerms: true,
};

/**
 * The audit rows written for `action` on `entityId` by the request behind `res`, matched by
 * its X-Request-Id. Each must match `expected`.
 */
async function audited(
  res: Res,
  action: string,
  entityId: string,
  expected: Record<string, unknown>,
  rows = 1,
): Promise<AuditLogModel[]> {
  const requestId = res.headers['x-request-id'] as string | undefined;
  expect(requestId, `${action}: response X-Request-Id`).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  const all = await h.db.auditLog.findMany({
    where: { action, entityId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const mine = all.filter((r) => r.requestId === requestId);
  expect(mine, `${action} rows with requestId ${requestId}`).toHaveLength(rows);
  for (const r of mine) expect(r, action).toMatchObject(expected);
  return mine;
}

const completePatch = (extra: object = {}) => ({
  shortDescription: 'Clip the best moments of our weekly podcast',
  description: 'Short vertical clips from the episodes linked in the brief.',
  contentType: 'CLIPPING',
  rewardModel: 'CPM',
  rewardRules: { ratePerThousandViewsMinor: '10000' },
  platforms: ['YOUTUBE'],
  requestedRewardBudgetMinor: '500000',
  endsAt: days(30),
  visibility: 'PUBLIC',
  ...extra,
});

async function draftViaApi(title: string, extra: object = {}) {
  const created = await owner.client.post(
    CAMPAIGNS,
    { organizationId: owner.orgId, title },
    idem(),
  );
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const id = created.body.data.id as string;
  const saved = await owner.client.patch(`${CAMPAIGNS}/${id}`, completePatch(extra), {
    'If-Match': '1',
  });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  return { id, created, saved, version: saved.body.data.version as number };
}

const ok = async (p: PromiseLike<Res>, status = 200) => {
  const res = await p;
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return res;
};
const versionOf = (res: Res) => res.body.data.version as number;
const transition = (c: TestClient, url: string, version: number, reason?: string) =>
  ok(c.post(url, { expectedVersion: version, ...(reason !== undefined ? { reason } : {}) }));
const brandAction = (id: string, action: string, version: number, reason?: string) =>
  transition(owner.client, `${CAMPAIGNS}/${id}/${action}`, version, reason);
const adminAction = (id: string, action: string, version: number, reason?: string) =>
  transition(reviewer.client, `${ADMIN}/${id}/${action}`, version, reason);

beforeAll(async () => {
  h = await setupApi({
    SANDBOX_FUNDING_ENABLED: 'true',
    ADMIN_APPROVALS_ENABLED: 'true',
    SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'true',
  });
  await h.setFlag('sandbox.funding', true);
  await h.setFlag('sandbox.platform_connections', true);
  owner = await brand(h, 'Audit Brand');
  const email = `reviewer-${uniq()}@example.com`;
  const rc = await h.registerVerifiedUser(email);
  await h.grantPlatformRole(email, 'platform_admin');
  await rc.post(`${API}/auth/reauthenticate`, { password: PASSWORD }).expect(200);
  reviewer = { client: rc, userId: await h.userId(email), email };
  const sEmail = `support-${uniq()}@example.com`;
  const sc = await h.registerVerifiedUser(sEmail);
  await h.grantPlatformRole(sEmail, 'support_agent');
  await sc.post(`${API}/auth/reauthenticate`, { password: PASSWORD }).expect(200);
  supportAgent = { client: sc, userId: await h.userId(sEmail), email: sEmail };
  fan = await creator(h, { handle: `fan_${uniq()}` });
  await connect(h, fan.userId, 'YOUTUBE');
  const aEmail = `agency-${uniq()}@example.com`;
  const ac = await h.registerVerifiedUser(aEmail, {
    intent: 'agency',
    organizationName: `Audit Agency ${uniq()}`,
  });
  agencyOwner = { client: ac, userId: await h.userId(aEmail), email: aEmail };
  agencyOrgId = (
    await h.db.organizationMember.findFirstOrThrow({ where: { userId: agencyOwner.userId } })
  ).organizationId;
}, 240_000);
afterAll(async () => h?.close());
beforeEach(() => h.rebuild());

describe('campaign lifecycle and admin decisions (STATE_MACHINES §1)', () => {
  // C7 is a direct UPDATE stand-in here (the job is tested in apps/worker); C5, C11-C15 and C19
  // are not exercised by this test (C15 and C21 from REJECTED are in the next one).
  it('records C1-C4, C6, C8-C10, C16-C18, C20, C21, review decisions and simulated funding with actor, from/to, reason and request id', async () => {
    const user = { actorUserId: owner.userId, actorType: 'user', organizationId: owner.orgId };
    const admin = { actorUserId: reviewer.userId, actorType: 'admin', organizationId: owner.orgId };
    const d = await draftViaApi('Audit Lifecycle Campaign');
    await audited(d.created, 'campaign.created', d.id, {
      ...user,
      after: { status: 'DRAFT', version: 1, title: 'Audit Lifecycle Campaign' },
    });
    await audited(d.saved, 'campaign.draft_saved', d.id, {
      ...user,
      before: { version: 1, requestedRewardBudgetMinor: null },
      after: { version: 2, requestedRewardBudgetMinor: '500000' },
    });

    // C1 submit-for-review (no reason parameter; the acceptances are recorded).
    let res = await ok(
      owner.client.post(`${CAMPAIGNS}/${d.id}/submit-for-review`, {
        expectedVersion: d.version,
        ...ACCEPT,
      }),
    );
    await audited(res, 'campaign.submitted_for_review', d.id, {
      ...user,
      before: { status: 'DRAFT', version: d.version },
      after: { status: 'PENDING_REVIEW', version: d.version + 1 },
      metadata: {
        from: 'DRAFT',
        to: 'PENDING_REVIEW',
        reason: null,
        acceptances: ['content_rights', 'campaign_policy', 'commercial_terms'],
      },
    });

    // C3 reject (reason required) and C20 edit-after-rejection back to DRAFT.
    res = await adminAction(d.id, 'reject', versionOf(res), 'Add the #ad disclosure');
    await audited(res, 'campaign.rejected', d.id, {
      ...admin,
      before: { status: 'PENDING_REVIEW' },
      after: { status: 'REJECTED' },
      metadata: { from: 'PENDING_REVIEW', to: 'REJECTED', reason: 'Add the #ad disclosure' },
    });
    res = await ok(
      owner.client.patch(
        `${CAMPAIGNS}/${d.id}`,
        { requirements: { disclosureRequirements: 'Use #ad in the caption' } },
        { 'If-Match': String(versionOf(res)) },
      ),
    );
    await audited(res, 'campaign.returned_to_draft', d.id, {
      ...user,
      before: { status: 'REJECTED' },
      after: { status: 'DRAFT', version: versionOf(res) },
      metadata: { from: 'REJECTED', to: 'DRAFT', reason: 'edited after rejection' },
    });
    res = await ok(
      owner.client.post(`${CAMPAIGNS}/${d.id}/submit-for-review`, {
        expectedVersion: versionOf(res),
        ...ACCEPT,
      }),
    );

    // C2 approve (optional reason) + C4 automatic FUNDING_REQUIRED in the same request.
    const pendingVersion = versionOf(res);
    res = await adminAction(d.id, 'approve', pendingVersion, 'Disclosure added');
    await audited(res, 'campaign.approved', d.id, {
      ...admin,
      before: { status: 'PENDING_REVIEW', version: pendingVersion },
      after: { status: 'APPROVED', version: pendingVersion + 1 },
      metadata: { from: 'PENDING_REVIEW', to: 'APPROVED', reason: 'Disclosure added' },
    });
    // P-6 (deliberate change): the automatic step is the system's, not the reviewer's; the
    // reviewer and the action that caused it are named in metadata.
    await audited(res, 'campaign.funding_required', d.id, {
      actorUserId: null,
      actorType: 'system',
      organizationId: owner.orgId,
      before: { status: 'APPROVED', version: pendingVersion + 1 },
      after: { status: 'FUNDING_REQUIRED', version: pendingVersion + 2 },
      metadata: {
        from: 'APPROVED',
        to: 'FUNDING_REQUIRED',
        reason: 'funding not confirmed',
        initiatedByUserId: reviewer.userId,
        causedByAction: 'campaign.approved',
      },
    });
    expect(versionOf(res)).toBe(pendingVersion + 2);

    // Simulated funding (D-022): not a state change; actor + simulated amount are recorded.
    const fund = await ok(
      owner.client.post(`${CAMPAIGNS}/${d.id}/sandbox-funding`, {}, idem()),
      201,
    );
    await audited(fund, 'campaign.sandbox_funding_recorded', d.id, {
      ...user,
      before: { fundingStatus: 'not_funded' },
      after: { fundingStatus: 'simulated_funded' },
      metadata: {
        simulated: true,
        from: 'not_funded',
        to: 'simulated_funded',
        sandboxFundingRecordId: fund.body.data.id,
        simulatedRewardBudgetMinor: '500000',
        appEnv: 'test',
      },
    });

    // C6 publish from FUNDING_REQUIRED (optional reason; freezes rule version 1).
    res = await brandAction(d.id, 'publish', versionOf(res), 'Launch now');
    await audited(res, 'campaign.published', d.id, {
      ...user,
      before: { status: 'FUNDING_REQUIRED' },
      after: { status: 'SCHEDULED', version: versionOf(res) },
      metadata: {
        from: 'FUNDING_REQUIRED',
        to: 'SCHEDULED',
        reason: 'Launch now',
        ruleVersionNumber: 1,
        funding: { status: 'simulated_funded', simulated: true },
      },
    });

    // C7 (job) stand-in.
    let v = (
      await h.db.campaign.update({
        where: { id: d.id },
        data: { status: 'ACTIVE', version: { increment: 1 } },
      })
    ).version;

    const steps: [string, string, string, string, 'user' | 'admin'][] = [
      ['pause', 'campaign.paused', 'ACTIVE', 'PAUSED', 'user'],
      ['resume', 'campaign.resumed', 'PAUSED', 'ACTIVE', 'user'],
      ['suspend', 'campaign.suspended', 'ACTIVE', 'SUSPENDED', 'admin'],
      ['reinstate', 'campaign.reinstated', 'SUSPENDED', 'ACTIVE', 'admin'],
      ['close-submissions', 'campaign.submissions_closed', 'ACTIVE', 'SUBMISSIONS_CLOSED', 'user'],
      ['cancel', 'campaign.cancelled', 'SUBMISSIONS_CLOSED', 'CANCELLED', 'user'],
      ['archive', 'campaign.archived', 'CANCELLED', 'ARCHIVED', 'user'],
    ];
    for (const [path, action, from, to, who] of steps) {
      const reason = `Reason for ${path}`;
      res =
        who === 'admin'
          ? await adminAction(d.id, path, v, reason)
          : await brandAction(d.id, path, v, reason);
      await audited(res, action, d.id, {
        ...(who === 'admin' ? admin : user),
        before: { status: from, version: v },
        after: { status: to, version: v + 1 },
        metadata: { from, to, reason },
      });
      v = versionOf(res);
    }

    // Every audit row of this campaign carries a request id and names an actor: a user, or for
    // a system row (P-6) the user whose action caused it.
    const rows = await h.db.auditLog.findMany({ where: { entityId: d.id } });
    expect(rows.length).toBeGreaterThanOrEqual(17);
    for (const r of rows) {
      expect(r.requestId, r.action).toBeTruthy();
      if (r.actorType === 'system') {
        expect(r.actorUserId, r.action).toBeNull();
        expect((r.metadata as { initiatedByUserId?: string }).initiatedByUserId, r.action).toBe(
          reviewer.userId,
        );
      } else {
        expect(r.actorUserId, r.action).toBeTruthy();
      }
    }
  });

  it('records C6 schedule, C21 archive from REJECTED, cancel from DRAFT, draft deletion and duplication', async () => {
    const user = { actorUserId: owner.userId, actorType: 'user', organizationId: owner.orgId };
    const s = await draftViaApi('Audit Schedule Campaign', { startsAt: days(2) });
    let res = await ok(
      owner.client.post(`${CAMPAIGNS}/${s.id}/submit-for-review`, {
        expectedVersion: s.version,
        ...ACCEPT,
      }),
    );
    // D-035: approval needs a reason; it is recorded trimmed.
    res = await adminAction(s.id, 'approve', versionOf(res), '  Meets the campaign policy  ');
    await audited(res, 'campaign.approved', s.id, {
      actorType: 'admin',
      metadata: { from: 'PENDING_REVIEW', to: 'APPROVED', reason: 'Meets the campaign policy' },
    });
    await ok(owner.client.post(`${CAMPAIGNS}/${s.id}/sandbox-funding`, {}, idem()), 201);
    res = await brandAction(s.id, 'schedule', versionOf(res));
    await audited(res, 'campaign.scheduled', s.id, {
      ...user,
      before: { status: 'FUNDING_REQUIRED' },
      after: { status: 'SCHEDULED' },
      metadata: { from: 'FUNDING_REQUIRED', to: 'SCHEDULED', reason: null, ruleVersionNumber: 1 },
    });

    const dup = await ok(owner.client.post(`${CAMPAIGNS}/${s.id}/duplicate`, {}, idem()), 201);
    await audited(dup, 'campaign.duplicated', dup.body.data.id, {
      ...user,
      after: { status: 'DRAFT', version: 1 },
      metadata: { sourceCampaignId: s.id, budgetCopied: true },
    });

    const r = await draftViaApi('Audit Rejected Campaign');
    res = await ok(
      owner.client.post(`${CAMPAIGNS}/${r.id}/submit-for-review`, {
        expectedVersion: r.version,
        ...ACCEPT,
      }),
    );
    res = await adminAction(r.id, 'reject', versionOf(res), 'Not allowed content');
    res = await brandAction(r.id, 'archive', versionOf(res), 'Will not resubmit');
    await audited(res, 'campaign.archived', r.id, {
      ...user,
      metadata: { from: 'REJECTED', to: 'ARCHIVED', reason: 'Will not resubmit' },
    });

    const c = await draftViaApi('Audit Cancelled Draft');
    res = await brandAction(c.id, 'cancel', c.version, 'Plans changed');
    await audited(res, 'campaign.cancelled', c.id, {
      ...user,
      before: { status: 'DRAFT', version: c.version },
      after: { status: 'CANCELLED', version: c.version + 1 },
      metadata: { from: 'DRAFT', to: 'CANCELLED', reason: 'Plans changed' },
    });

    const del = await draftViaApi('Audit Deleted Draft');
    const gone = await ok(owner.client.del(`${CAMPAIGNS}/${del.id}`), 204);
    await audited(gone, 'campaign.deleted', del.id, {
      ...user,
      before: { status: 'DRAFT', version: del.version },
      metadata: { softDelete: true },
    });
  });

  it('records suspension from PENDING_REVIEW and reinstatement to it (C17/C18)', async () => {
    const d = await draftViaApi('Audit Suspended Review');
    let res = await ok(
      owner.client.post(`${CAMPAIGNS}/${d.id}/submit-for-review`, {
        expectedVersion: d.version,
        ...ACCEPT,
      }),
    );
    res = await adminAction(d.id, 'suspend', versionOf(res), 'Reported by a creator');
    await audited(res, 'campaign.suspended', d.id, {
      actorUserId: reviewer.userId,
      actorType: 'admin',
      metadata: { from: 'PENDING_REVIEW', to: 'SUSPENDED', reason: 'Reported by a creator' },
    });
    res = await adminAction(d.id, 'reinstate', versionOf(res), 'Report was unfounded'); // D-035
    await audited(res, 'campaign.reinstated', d.id, {
      actorUserId: reviewer.userId,
      actorType: 'admin',
      before: { status: 'SUSPENDED' },
      after: { status: 'PENDING_REVIEW' },
      metadata: { from: 'SUSPENDED', to: 'PENDING_REVIEW', reason: 'Report was unfounded' },
    });
  });
});

describe('applications and memberships (STATE_MACHINES §2, §7)', () => {
  const QUESTIONS = ['Which languages do you create in?'];
  const appCampaign = () =>
    makeCampaign(h, owner, { visibility: 'APPLICATION_ONLY', applicationQuestions: QUESTIONS });
  const apply = (campaignId: string) =>
    ok(
      fan.client.post(
        `${CAMPAIGNS}/${campaignId}/applications`,
        {
          message: 'I clip podcasts every single week.',
          portfolioUrls: ['https://example.com/me'],
          relevantPlatform: 'YOUTUBE',
          answers: ['Hindi and English'],
        },
        idem(),
      ),
      201,
    );

  it('records A1 apply, A2 accept (+ membership), A3 decline and A4 withdraw', async () => {
    const org = { organizationId: owner.orgId, actorType: 'user' };
    const c1 = await appCampaign();
    let res = await apply(c1.id);
    const appId = res.body.data.id as string;
    await audited(res, 'campaign.application_created', appId, {
      ...org,
      actorUserId: fan.userId,
      after: { status: 'PENDING', campaignId: c1.id, creatorId: fan.userId },
    });
    res = await ok(
      owner.client.post(`${API}/applications/${appId}/accept`, {
        expectedVersion: 1,
        reason: 'Great portfolio',
      }),
    );
    await audited(res, 'campaign.application_accepted', appId, {
      ...org,
      actorUserId: owner.userId,
      before: { status: 'PENDING' },
      after: { status: 'ACCEPTED' },
      metadata: { reason: 'Great portfolio' },
    });
    const member = await h.db.campaignMember.findUniqueOrThrow({
      where: { campaignId_creatorId: { campaignId: c1.id, creatorId: fan.userId } },
    });
    await audited(res, 'campaign.member_joined', member.id, {
      ...org,
      actorUserId: owner.userId,
      after: { status: 'ACTIVE', joinedVia: 'APPLICATION', creatorId: fan.userId },
    });

    const c2 = await appCampaign();
    const declined = (await apply(c2.id)).body.data.id as string;
    res = await ok(
      owner.client.post(`${API}/applications/${declined}/decline`, {
        expectedVersion: 1,
        reason: 'Looking for Tamil creators',
      }),
    );
    await audited(res, 'campaign.application_declined', declined, {
      ...org,
      actorUserId: owner.userId,
      before: { status: 'PENDING' },
      after: { status: 'DECLINED' },
      metadata: { reason: 'Looking for Tamil creators' },
    });

    const c3 = await appCampaign();
    const withdrawn = (await apply(c3.id)).body.data.id as string;
    res = await ok(fan.client.post(`${API}/applications/${withdrawn}/withdraw`, {}));
    await audited(res, 'campaign.application_withdrawn', withdrawn, {
      ...org,
      actorUserId: fan.userId,
      before: { status: 'PENDING' },
      after: { status: 'WITHDRAWN' },
    });
  });

  it('records open join and leave (with reason)', async () => {
    const open = await makeCampaign(h, owner, { status: 'ACTIVE' });
    const joined = await ok(fan.client.post(`${CAMPAIGNS}/${open.id}/join`, {}), 201);
    const memberId = joined.body.data.id as string;
    await audited(joined, 'campaign.member_joined', memberId, {
      actorUserId: fan.userId,
      actorType: 'user',
      organizationId: owner.orgId,
      after: { status: 'ACTIVE', joinedVia: 'OPEN_JOIN' },
    });
    const left = await ok(
      fan.client.post(`${CAMPAIGNS}/${open.id}/leave`, { reason: 'Too busy this month' }),
    );
    await audited(left, 'campaign.member_left', memberId, {
      actorUserId: fan.userId,
      before: { status: 'ACTIVE' },
      after: { status: 'LEFT' },
      metadata: { reason: 'Too busy this month' },
    });
  });
});

describe('private-campaign invitations (MS §17)', () => {
  const privateCampaign = () => makeCampaign(h, owner, { status: 'ACTIVE', visibility: 'PRIVATE' });

  it('records invitation create (LINK and ASSIGNED), revoke and use', async () => {
    const org = { organizationId: owner.orgId, actorType: 'user' };
    const p1 = await privateCampaign();
    const link = await ok(
      owner.client.post(`${CAMPAIGNS}/${p1.id}/invitations`, {
        type: 'LINK',
        maxUses: 5,
        expiresInDays: 7,
      }),
      201,
    );
    await audited(link, 'campaign.invitation_created', link.body.data.id, {
      ...org,
      actorUserId: owner.userId,
      after: { type: 'LINK', creatorId: null, maxUses: 5 },
    });
    const fanHandle = (
      await h.db.creatorProfile.findUniqueOrThrow({ where: { userId: fan.userId } })
    ).handle!;
    const assigned = await ok(
      owner.client.post(`${CAMPAIGNS}/${p1.id}/invitations`, {
        type: 'ASSIGNED',
        creatorHandle: fanHandle,
        expiresInDays: 3,
      }),
      201,
    );
    await audited(assigned, 'campaign.invitation_created', assigned.body.data.id, {
      ...org,
      actorUserId: owner.userId,
      after: { type: 'ASSIGNED', creatorId: fan.userId, maxUses: 1 },
    });
    const revoked = await ok(
      owner.client.del(`${CAMPAIGNS}/${p1.id}/invitations/${link.body.data.id}`),
    );
    await audited(revoked, 'campaign.invitation_revoked', link.body.data.id, {
      ...org,
      actorUserId: owner.userId,
      before: { status: 'PENDING' },
      after: { status: 'REVOKED' },
    });

    // Use of a LINK invitation: membership + invitation_used in one request.
    const p2 = await privateCampaign();
    const link2 = await ok(
      owner.client.post(`${CAMPAIGNS}/${p2.id}/invitations`, { type: 'LINK', expiresInDays: 7 }),
      201,
    );
    const used = await ok(
      fan.client.post(`${API}/campaign-invitations/${link2.body.data.token}/accept`, {}),
      201,
    );
    await audited(used, 'campaign.invitation_used', link2.body.data.id, {
      ...org,
      actorUserId: fan.userId,
      // A shared LINK stays PENDING for others; only its use count moves.
      before: { status: 'PENDING', useCount: 0 },
      after: { status: 'PENDING', useCount: 1 },
      metadata: { type: 'LINK', from: 'PENDING', to: 'PENDING' },
    });
    await audited(used, 'campaign.member_joined', used.body.data.membership.id, {
      ...org,
      actorUserId: fan.userId,
      after: { status: 'ACTIVE', joinedVia: 'INVITATION' },
    });

    // Decline of the ASSIGNED invitation (addressed by id; its token is never revealed).
    const declined = await ok(
      fan.client.post(`${API}/campaign-invitations/${assigned.body.data.id}/decline`, {}),
    );
    await audited(declined, 'campaign.invitation_declined', assigned.body.data.id, {
      ...org,
      actorUserId: fan.userId,
      before: { status: 'PENDING' },
      after: { status: 'DECLINED' },
      metadata: { type: 'ASSIGNED', from: 'PENDING', to: 'DECLINED' },
    });
    expect(
      (await h.db.campaignInvitation.findUniqueOrThrow({ where: { id: assigned.body.data.id } }))
        .status,
    ).toBe('DECLINED');
  });
});

describe('agency client relationships (agency_clients lifecycle)', () => {
  it('records invite, accept, end (client side), re-invite, decline and end (agency side) on both organizations', async () => {
    const slug = (await h.db.organization.findUniqueOrThrow({ where: { id: owner.orgId } })).slug;
    const meta = { agencyOrganizationId: agencyOrgId, clientOrganizationId: owner.orgId };
    const bothSides = (rows: AuditLogModel[]) =>
      expect(rows.map((r) => r.organizationId).sort()).toEqual([agencyOrgId, owner.orgId].sort());
    const invite = () =>
      ok(
        agencyOwner.client.post(
          `${API}/agencies/${agencyOrgId}/client-invitations`,
          { clientOrganizationSlug: slug },
          idem(),
        ),
        201,
      );
    const rel = (id: string, action: string, c: TestClient) =>
      ok(c.post(`${API}/agency-relationships/${id}/${action}`, {}));

    let res = await invite();
    const id = res.body.data.id as string;
    bothSides(
      await audited(
        res,
        'agency_client.invited',
        id,
        {
          actorUserId: agencyOwner.userId,
          actorType: 'user',
          before: { status: null },
          after: { status: 'invited' },
          metadata: meta,
        },
        2,
      ),
    );
    res = await rel(id, 'accept', owner.client);
    bothSides(
      await audited(
        res,
        'agency_client.accepted',
        id,
        {
          actorUserId: owner.userId,
          before: { status: 'invited' },
          after: { status: 'active' },
          metadata: meta,
        },
        2,
      ),
    );
    res = await rel(id, 'end', owner.client);
    bothSides(
      await audited(
        res,
        'agency_client.ended',
        id,
        {
          actorUserId: owner.userId,
          before: { status: 'active' },
          after: { status: 'ended', endedBy: 'client' },
          metadata: meta,
        },
        2,
      ),
    );

    res = await invite();
    expect(res.body.data.id).toBe(id);
    bothSides(
      await audited(
        res,
        'agency_client.invited',
        id,
        {
          actorUserId: agencyOwner.userId,
          before: { status: 'ended' },
          after: { status: 'invited' },
        },
        2,
      ),
    );
    res = await rel(id, 'decline', owner.client);
    bothSides(
      await audited(
        res,
        'agency_client.declined',
        id,
        { actorUserId: owner.userId, before: { status: 'invited' }, after: { status: 'declined' } },
        2,
      ),
    );

    await invite();
    await rel(id, 'accept', owner.client);
    res = await rel(id, 'end', agencyOwner.client);
    bothSides(
      await audited(
        res,
        'agency_client.ended',
        id,
        {
          actorUserId: agencyOwner.userId,
          before: { status: 'active' },
          after: { status: 'ended', endedBy: 'agency' },
        },
        2,
      ),
    );
  });
});

describe('other admin actions and ticket transitions', () => {
  it('records featured placement create/remove and category create/update as admin actions', async () => {
    const live = await makeCampaign(h, owner, { status: 'ACTIVE' });
    const created = await ok(
      reviewer.client.post(`${API}/admin/featured-placements`, {
        campaignId: live.id,
        reason: 'Strong launch week',
      }),
      201,
    );
    const placementId = created.body.data.id as string;
    await audited(created, 'featured_placement.created', placementId, {
      actorUserId: reviewer.userId,
      actorType: 'admin',
      organizationId: owner.orgId,
      after: { campaignId: live.id, isPaid: false },
      metadata: { reason: 'Strong launch week' },
    });
    const removed = await ok(
      reviewer.client.del(`${API}/admin/featured-placements/${placementId}`, {
        reason: 'Rotation ended',
      }),
    );
    await audited(removed, 'featured_placement.removed', placementId, {
      actorUserId: reviewer.userId,
      actorType: 'admin',
      before: { campaignId: live.id, removedAt: null },
      after: { campaignId: live.id, removed: true },
      metadata: { reason: 'Rotation ended' },
    });

    const slug = `audit-cat-${uniq()}`;
    const cat = await ok(
      reviewer.client.post(`${API}/admin/categories`, {
        slug,
        name: 'Audit Category',
        reason: 'Requested by brands',
      }),
      201,
    );
    await audited(cat, 'campaign_category.created', cat.body.data.id, {
      actorUserId: reviewer.userId,
      actorType: 'admin',
      after: { slug, name: 'Audit Category', isActive: true },
      metadata: { reason: 'Requested by brands' },
    });
    const upd = await ok(
      reviewer.client.patch(`${API}/admin/categories/${cat.body.data.id}`, {
        isActive: false,
        reason: 'Merged into Gaming',
      }),
    );
    await audited(upd, 'campaign_category.updated', cat.body.data.id, {
      actorUserId: reviewer.userId,
      actorType: 'admin',
      before: { isActive: true },
      after: { isActive: false },
      metadata: { reason: 'Merged into Gaming' },
    });
  });

  it('records ticket status changes by staff and by the requester with from/to', async () => {
    const created = await ok(
      fan.client.post(
        `${API}/support/tickets`,
        { category: 'ACCOUNT', subject: 'Cannot change my handle', body: 'It says taken.' },
        idem(),
      ),
      201,
    );
    const id = created.body.data.id as string;
    await audited(created, 'support_ticket.created', id, {
      actorUserId: fan.userId,
      actorType: 'user',
      metadata: { category: 'ACCOUNT' },
    });
    const staff = await ok(
      supportAgent.client.post(`${API}/admin/support/tickets/${id}/status`, {
        status: 'PENDING_USER',
        expectedVersion: 1,
        reason: 'Asked for the old handle',
      }),
    );
    await audited(staff, 'support_ticket.status_changed', id, {
      actorUserId: supportAgent.userId,
      actorType: 'admin',
      before: { status: 'OPEN', version: 1 },
      after: { status: 'PENDING_USER', version: 2 },
      metadata: { from: 'OPEN', to: 'PENDING_USER', reason: 'Asked for the old handle' },
    });
    const reply = await ok(
      fan.client.post(`${API}/support/tickets/${id}/messages`, { body: 'Here is more detail.' }),
      201,
    );
    await audited(reply, 'support_ticket.requester_replied', id, {
      actorUserId: fan.userId,
      metadata: { from: 'PENDING_USER', to: 'OPEN' },
    });
    const closed = await ok(fan.client.post(`${API}/support/tickets/${id}/close`, {}));
    await audited(closed, 'support_ticket.closed_by_requester', id, {
      actorUserId: fan.userId,
      metadata: { from: 'OPEN', to: 'CLOSED' },
    });
  });
});
