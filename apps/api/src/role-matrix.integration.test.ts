/**
 * Phase 2 role matrix and tenant isolation (acceptance criteria 5 and 6).
 *
 * Every expected outcome is written out per cell below; nothing is computed from the RBAC
 * functions the API uses. Sources: D-031 (X18 role grants, agency delegation), D-035 (the
 * user's Phase 2 permission decisions: docs/PERMISSIONS_MATRIX.md §4.1 governs campaign
 * budget/analytics/activity/export and organization dashboard/activity reads; §4.2 lets a risk
 * reviewer suspend campaigns; every admin decision needs a reason), the role catalogue in
 * packages/contracts/src/rbac.ts and AGENCY_DELEGATED_PERMISSIONS in
 * apps/api/src/lib/org-access.ts. Where docs/PERMISSIONS_MATRIX.md still differs (pause and
 * cancel, decided by D-031), the case name carries "PM:" with the document's value.
 *
 * Outcome tokens: 200/201/204 = allowed with that exact status; 401 AUTH_REQUIRED;
 * 403 PERMISSION_DENIED; 404 NOT_FOUND (non-members, no existence leak); FD = 403
 * FEATURE_DISABLED after the permission check passed; RA = 403 REAUTHENTICATION_REQUIRED;
 * COI = 403 PERMISSION_DENIED because the reviewer is tied to the campaign's organization.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { CampaignStatus } from '@clipx/contracts';
import { PASSWORD, setupApi, type ApiHarness, type TestClient } from './test-helpers';
import {
  brand,
  connect,
  creator,
  makeCampaign,
  orgMember,
  type Actor,
  type BrandActor,
  type CampaignOpts,
} from './modules/marketplace/testing';

const API = '/api/v1';
const CAMPAIGNS = `${API}/campaigns`;
const ADMIN = `${API}/admin/campaigns`;

type Res = Awaited<ReturnType<TestClient['get']>>;

const ACTORS = [
  'owner',
  'admin',
  'moderator',
  'analyst',
  'member',
  'agencyOwner',
  'agencyManager',
  'creator',
  'otherOrg',
  'anon',
] as const;
type ActorKey = (typeof ACTORS)[number];

const ADMIN_ACTORS = [...ACTORS, 'reviewer', 'insider', 'agencyInsider', 'stale', 'risk'] as const;
type AdminActorKey = (typeof ADMIN_ACTORS)[number];

type Outcome = number | 'FD' | 'RA' | 'COI';

interface State {
  id: string;
  version: number;
  sub: string;
}
const st = (id: string, version = 1, sub = ''): State => ({ id, version, sub });

interface Case<K extends string> {
  name: string;
  /** One outcome token per actor, in the order of the actor list. */
  expect: string;
  /** Fresh state for mutations (one per cell), or the shared fixture for reads. */
  prepare: (actor: K) => Promise<State>;
  call: (c: TestClient, s: State) => PromiseLike<Res>;
}

function parseRow<K extends string>(keys: readonly K[], spec: string): Record<K, Outcome> {
  const parts = spec.trim().split(/\s+/);
  if (parts.length !== keys.length) {
    throw new Error(`Row "${spec}" has ${parts.length} cells, expected ${keys.length}`);
  }
  const out = {} as Record<K, Outcome>;
  keys.forEach((k, i) => {
    const p = parts[i]!;
    if (/^\d{3}$/.test(p)) out[k] = Number(p);
    else if (p === 'FD' || p === 'RA' || p === 'COI') out[k] = p;
    else throw new Error(`Unknown outcome token "${p}" in row "${spec}"`);
  });
  return out;
}

function checkOutcome(res: Res, want: Outcome, label: string) {
  const body = res.body as { error?: { code?: string; details?: { reason?: string } } };
  const code = body?.error?.code;
  const detail = `${label}: got ${res.status} ${JSON.stringify(res.body ?? null).slice(0, 240)}`;
  const status = typeof want === 'number' ? want : 403;
  expect.soft(res.status, detail).toBe(status);
  if (want === 401) expect.soft(code, detail).toBe('AUTH_REQUIRED');
  if (want === 403 || want === 'COI') expect.soft(code, detail).toBe('PERMISSION_DENIED');
  if (want === 'COI')
    expect.soft(body.error?.details?.reason, detail).toBe('reviewer_is_org_member');
  if (want === 404) expect.soft(code, detail).toBe('NOT_FOUND');
  if (want === 'FD') expect.soft(code, detail).toBe('FEATURE_DISABLED');
  if (want === 'RA') expect.soft(code, detail).toBe('REAUTHENTICATION_REQUIRED');
}

async function runCase<K extends string>(
  keys: readonly K[],
  clients: Record<K, TestClient>,
  cs: Case<K>,
): Promise<void> {
  const want = parseRow(keys, cs.expect);
  for (const k of keys) {
    const s = await cs.prepare(k);
    const res = await cs.call(clients[k], s);
    checkOutcome(res, want[k], `${cs.name} as ${k}`);
  }
}

let h: ApiHarness;
let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(++seq).toString(36)}`;
const idem = () => ({ 'Idempotency-Key': `matrix-${uniq()}` });
const days = (n: number) => new Date(Date.now() + n * 86_400_000);
const ACCEPT = {
  acceptContentRights: true,
  acceptCampaignPolicy: true,
  acceptCommercialTerms: true,
};

let ownerA: BrandActor;
let ownerB: BrandActor;
let agencyOrgId: string;
let agencyOwner: Actor;
let applicant: Actor;
let C: Record<ActorKey, TestClient>;
let relGA: string;

async function dbOrg(type: 'brand' | 'agency') {
  const n = uniq();
  return h.db.organization.create({
    data: { type, name: `${type} ${n}`, slug: `${type}-${n}`, createdById: ownerA.userId },
  });
}

/** File metadata row (no bytes are read by the routes under test). */
async function fileRow(ownerUserId: string, organizationId: string | null) {
  return h.db.file.create({
    data: {
      ownerUserId,
      organizationId,
      purpose: 'campaign_asset',
      storageKey: `role-matrix/${randomUUID()}`,
      originalName: 'brief.png',
      contentType: 'image/png',
      sizeBytes: 12,
      sha256: '0'.repeat(64),
      scanStatus: 'clean',
    },
  });
}

const campaignA = (o: CampaignOpts = {}) => makeCampaign(h, ownerA, o);
const stateOf = (c: { id: string; version: number }, sub = '') => st(c.id, c.version, sub);
const inState =
  (status: CampaignStatus, o: CampaignOpts = {}) =>
  async () =>
    stateOf(await campaignA({ status, ...o }));

async function completeDraft() {
  const c = await campaignA({
    status: 'DRAFT',
    shortDescription: 'Clip our weekly show',
    endsAt: days(30),
  });
  return stateOf(
    await h.db.campaign.update({
      where: { id: c.id },
      data: { description: 'Short vertical clips from the linked episodes.' },
    }),
  );
}

async function funded(o: CampaignOpts = {}) {
  const c = await campaignA({ status: 'FUNDING_REQUIRED', ruleVersion: false, ...o });
  await h.db.sandboxFundingRecord.create({
    data: {
      campaignId: c.id,
      simulatedRewardBudgetMinor: 500_000n,
      appEnv: 'test',
      createdById: ownerA.userId,
    },
  });
  return stateOf(c);
}

async function invitationRow(campaignId: string, createdById: string) {
  return h.db.campaignInvitation.create({
    data: {
      campaignId,
      type: 'LINK',
      tokenHash: randomBytes(32).toString('hex'),
      expiresAt: days(7),
      createdById,
    },
  });
}

async function applicationRow(campaignId: string) {
  return h.db.campaignApplication.create({
    data: {
      campaignId,
      creatorId: applicant.userId,
      message: 'I clip podcasts every week.',
      portfolioUrls: [],
    },
  });
}

async function registerAgency(): Promise<{ actor: Actor; orgId: string }> {
  const email = `agency-${uniq()}@example.com`;
  const client = await h.registerVerifiedUser(email, {
    intent: 'agency',
    organizationName: `Matrix Agency ${uniq()}`,
  });
  const userId = await h.userId(email);
  const m = await h.db.organizationMember.findFirstOrThrow({ where: { userId } });
  return { actor: { client, userId, email }, orgId: m.organizationId };
}

async function platformUser(role: string, reauth: boolean): Promise<Actor> {
  const email = `${role}-${uniq()}@example.com`;
  const client = await h.registerVerifiedUser(email);
  await h.grantPlatformRole(email, role);
  if (reauth) {
    await client.post(`${API}/auth/reauthenticate`, { password: PASSWORD }).expect(200);
  }
  return { client, userId: await h.userId(email), email };
}

beforeAll(async () => {
  h = await setupApi({
    SANDBOX_FUNDING_ENABLED: 'true',
    ADMIN_APPROVALS_ENABLED: 'true',
    SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'true',
  });
  await h.setFlag('sandbox.funding', true);
  await h.setFlag('sandbox.platform_connections', true);
  ownerA = await brand(h, 'Matrix Brand');
  const admin = await orgMember(h, ownerA.orgId, 'brand_admin');
  const moderator = await orgMember(h, ownerA.orgId, 'brand_moderator');
  const analyst = await orgMember(h, ownerA.orgId, 'brand_analyst');
  const member = await orgMember(h, ownerA.orgId, 'brand_member');
  const agency = await registerAgency();
  agencyOwner = agency.actor;
  agencyOrgId = agency.orgId;
  const agencyManager = await orgMember(h, agencyOrgId, 'agency_manager');
  relGA = (
    await h.db.agencyClient.create({
      data: {
        agencyOrgId,
        clientOrgId: ownerA.orgId,
        status: 'active',
        acceptedAt: new Date(),
      },
    })
  ).id;
  const unrelated = await creator(h);
  ownerB = await brand(h, 'Other Brand');
  applicant = await creator(h, { handle: `applicant_${uniq()}` });
  await connect(h, applicant.userId, 'YOUTUBE');
  await h.db.creatorProfile.update({
    where: { userId: applicant.userId },
    data: { profilePublic: true },
  });
  C = {
    owner: ownerA.client,
    admin: admin.client,
    moderator: moderator.client,
    analyst: analyst.client,
    member: member.client,
    agencyOwner: agencyOwner.client,
    agencyManager: agencyManager.client,
    creator: unrelated.client,
    otherOrg: ownerB.client,
    anon: await h.client(),
  };
}, 300_000);
afterAll(async () => h?.close());
beforeEach(() => h.rebuild());

// ───────────── Campaign builder, lifecycle, assets and reads ─────────────

describe('campaign endpoints x roles (criterion 5)', () => {
  let fileA: string;
  let sharedDraft: { id: string; version: number; slug: string };

  beforeAll(async () => {
    fileA = (await fileRow(ownerA.userId, ownerA.orgId)).id;
    sharedDraft = await campaignA({ status: 'DRAFT' });
  });

  const draft = async () => stateOf(await campaignA({ status: 'DRAFT' }));
  const shared = async () => stateOf(sharedDraft);
  const lifecycle = (action: string) => (c: TestClient, s: State) =>
    c.post(`${CAMPAIGNS}/${s.id}/${action}`, { expectedVersion: s.version });

  //                                    own adm mod ana mem agO agM cre oth anon
  const ALLOW_WRITE = /*             */ '200 200 403 403 403 200 200 404 404 401';
  const ALLOW_READ = /*              */ '200 200 200 200 200 200 200 404 404 401';
  // D-035 / PERMISSIONS_MATRIX §4.1 campaign_budget:read and campaign_analytics:read:
  // owner, admin, analyst and delegated agencies; moderator and member are refused.
  const ANALYTICS_READ = /*          */ '200 200 403 200 403 200 200 404 404 401';

  const cases: Case<ActorKey>[] = [
    {
      name: 'POST /campaigns (campaign:create)',
      expect: '201 201 403 403 403 201 201 404 404 401',
      prepare: async () => st(ownerA.orgId),
      call: (c, s) =>
        c.post(CAMPAIGNS, { organizationId: s.id, title: `Matrix ${uniq()}` }, idem()),
    },
    {
      name: 'PATCH /campaigns/:id title (campaign:update)',
      expect: ALLOW_WRITE,
      prepare: draft,
      call: (c, s) =>
        c.patch(
          `${CAMPAIGNS}/${s.id}`,
          { title: `Edited ${uniq()}` },
          { 'If-Match': String(s.version) },
        ),
    },
    {
      // MS §11: an analyst cannot change budgets; D-031: neither can moderators or agency managers.
      name: 'PATCH /campaigns/:id requestedRewardBudgetMinor (campaign:budget:update)',
      expect: '200 200 403 403 403 200 403 404 404 401',
      prepare: draft,
      call: (c, s) =>
        c.patch(
          `${CAMPAIGNS}/${s.id}`,
          { requestedRewardBudgetMinor: '900000' },
          { 'If-Match': String(s.version) },
        ),
    },
    {
      name: 'PATCH /campaigns/:id title + budget together (both permissions)',
      expect: '200 200 403 403 403 200 403 404 404 401',
      prepare: draft,
      call: (c, s) =>
        c.patch(
          `${CAMPAIGNS}/${s.id}`,
          { title: `Both ${uniq()}`, requestedRewardBudgetMinor: '910000' },
          { 'If-Match': String(s.version) },
        ),
    },
    {
      name: 'DELETE /campaigns/:id draft (campaign:update)',
      expect: '204 204 403 403 403 204 204 404 404 401',
      prepare: draft,
      call: (c, s) => c.del(`${CAMPAIGNS}/${s.id}`),
    },
    {
      name: 'POST /campaigns/:id/duplicate (campaign:create)',
      expect: '201 201 403 403 403 201 201 404 404 401',
      prepare: draft,
      call: (c, s) => c.post(`${CAMPAIGNS}/${s.id}/duplicate`, {}, idem()),
    },
    {
      name: 'POST /campaigns/:id/submit-for-review (campaign:publish)',
      expect: ALLOW_WRITE,
      prepare: completeDraft,
      call: (c, s) =>
        c.post(`${CAMPAIGNS}/${s.id}/submit-for-review`, { expectedVersion: s.version, ...ACCEPT }),
    },
    {
      // MS §11 / brief: a moderator cannot publish.
      name: 'POST /campaigns/:id/publish (campaign:publish)',
      expect: ALLOW_WRITE,
      prepare: () => funded(),
      call: lifecycle('publish'),
    },
    {
      name: 'POST /campaigns/:id/schedule (campaign:publish)',
      expect: ALLOW_WRITE,
      prepare: () => funded({ startsAt: days(2) }),
      call: lifecycle('schedule'),
    },
    {
      name: 'POST /campaigns/:id/pause (campaign:publish; PM: moderator allowed)',
      expect: ALLOW_WRITE,
      prepare: inState('ACTIVE'),
      call: lifecycle('pause'),
    },
    {
      name: 'POST /campaigns/:id/resume (campaign:publish)',
      expect: ALLOW_WRITE,
      prepare: inState('PAUSED'),
      call: lifecycle('resume'),
    },
    {
      name: 'POST /campaigns/:id/close-submissions (campaign:publish)',
      expect: ALLOW_WRITE,
      prepare: inState('ACTIVE'),
      call: lifecycle('close-submissions'),
    },
    {
      name: 'POST /campaigns/:id/cancel (campaign:publish; PM: brand owner only)',
      expect: ALLOW_WRITE,
      prepare: inState('ACTIVE'),
      call: lifecycle('cancel'),
    },
    {
      name: 'POST /campaigns/:id/archive (campaign:publish)',
      expect: ALLOW_WRITE,
      prepare: inState('CANCELLED'),
      call: lifecycle('archive'),
    },
    {
      name: 'POST /campaigns/:id/end (campaign:publish, then Phase 3 FEATURE_DISABLED)',
      expect: 'FD FD 403 403 403 FD FD 404 404 401',
      prepare: inState('SUBMISSIONS_CLOSED'),
      call: lifecycle('end'),
    },
    {
      // D-022/D-031: brand owner/admin only; agencies never fund.
      name: 'POST /campaigns/:id/sandbox-funding (billing:fund)',
      expect: '201 201 403 403 403 403 403 404 404 401',
      prepare: inState('APPROVED', { ruleVersion: false }),
      call: (c, s) => c.post(`${CAMPAIGNS}/${s.id}/sandbox-funding`, {}, idem()),
    },
    {
      name: 'POST /campaigns/:id/assets on a DRAFT (campaign:update)',
      expect: '201 201 403 403 403 201 201 404 404 401',
      prepare: draft,
      call: (c, s) =>
        c.post(`${CAMPAIGNS}/${s.id}/assets`, {
          fileId: fileA,
          kind: 'SOURCE_MATERIAL',
          access: 'MEMBERS_ONLY',
        }),
    },
    {
      name: 'DELETE /campaigns/:id/assets/:assetId on a DRAFT (campaign:update)',
      expect: '204 204 403 403 403 204 204 404 404 401',
      prepare: async () => {
        const c = await campaignA({ status: 'DRAFT' });
        const a = await h.db.campaignAsset.create({
          data: { campaignId: c.id, fileId: fileA, kind: 'SOURCE_MATERIAL' },
        });
        return stateOf(c, a.id);
      },
      call: (c, s) => c.del(`${CAMPAIGNS}/${s.id}/assets/${s.sub}`),
    },
    {
      name: 'GET /campaigns/:id of a DRAFT (org members and delegated agencies only)',
      expect: '200 200 200 200 200 200 200 404 404 404',
      prepare: shared,
      call: (c, s) => c.get(`${CAMPAIGNS}/${s.id}`),
    },
    {
      name: 'GET /campaigns/by-slug/:slug of a DRAFT',
      expect: '200 200 200 200 200 200 200 404 404 404',
      prepare: async () => st(sharedDraft.slug),
      call: (c, s) => c.get(`${CAMPAIGNS}/by-slug/${s.id}`),
    },
    {
      name: 'GET /campaigns/:id/assets of a DRAFT',
      expect: '200 200 200 200 200 200 200 404 404 404',
      prepare: shared,
      call: (c, s) => c.get(`${CAMPAIGNS}/${s.id}/assets`),
    },
    {
      name: 'GET /campaigns/:id/rules of a DRAFT',
      expect: '200 200 200 200 200 200 200 404 404 404',
      prepare: shared,
      call: (c, s) => c.get(`${CAMPAIGNS}/${s.id}/rules`),
    },
    ...['builder-status', 'rule-versions', 'creators'].map((path): Case<ActorKey> => ({
      name: `GET /campaigns/:id/${path} (campaign:read)`,
      expect: ALLOW_READ,
      prepare: shared,
      call: (c, s) => c.get(`${CAMPAIGNS}/${s.id}/${path}`),
    })),
    ...(
      [
        ['budget', 'campaign_budget:read'],
        ['pricing-estimate', 'campaign_budget:read'],
        ['activity', 'campaign_analytics:read'],
        ['export', 'campaign_analytics:read'],
      ] as const
    ).map(([path, pm]): Case<ActorKey> => ({
      name: `GET /campaigns/:id/${path} (analytics:read; PM: ${pm}, D-035)`,
      expect: ANALYTICS_READ,
      prepare: shared,
      call: (c, s) => c.get(`${CAMPAIGNS}/${s.id}/${path}`),
    })),
    ...['analytics', 'budget-history'].map((path): Case<ActorKey> => ({
      name: `GET /campaigns/:id/${path} (analytics:read, then Phase 3 FEATURE_DISABLED; D-035)`,
      expect: 'FD FD 403 FD 403 FD FD 404 404 401',
      prepare: shared,
      call: (c, s) => c.get(`${CAMPAIGNS}/${s.id}/${path}`),
    })),
    {
      name: 'POST /campaigns/:id/funding/quote (campaign:read, then Phase 4 FEATURE_DISABLED)',
      expect: 'FD FD FD FD FD FD FD 404 404 401',
      prepare: shared,
      call: (c, s) => c.post(`${CAMPAIGNS}/${s.id}/funding/quote`, {}),
    },
  ];

  for (const cs of cases) {
    it(
      cs.name,
      async () => {
        await runCase(ACTORS, C, cs);
      },
      120_000,
    );
  }

  it('leaves budgets untouched when refused (analyst, moderator, agency manager)', async () => {
    const d = await campaignA({ status: 'DRAFT', budget: 500_000n });
    for (const k of ['analyst', 'moderator', 'agencyManager'] as const) {
      const res = await C[k].patch(
        `${CAMPAIGNS}/${d.id}`,
        { requestedRewardBudgetMinor: '1' },
        { 'If-Match': String(d.version) },
      );
      expect(res.status, k).toBe(403);
    }
    const row = await h.db.campaign.findUniqueOrThrow({ where: { id: d.id } });
    expect(row.requestedRewardBudgetMinor).toBe(500_000n);
    expect(row.version).toBe(d.version);
  });
});

// ───────────── Applications and private-campaign invitations ─────────────

describe('application and invitation endpoints x roles (criterion 5)', () => {
  let appCampaign: string;
  let sharedApplication: string;
  let privateCampaign: string;

  beforeAll(async () => {
    appCampaign = (await campaignA({ visibility: 'APPLICATION_ONLY' })).id;
    sharedApplication = (await applicationRow(appCampaign)).id;
    privateCampaign = (await campaignA({ status: 'DRAFT', visibility: 'PRIVATE' })).id;
  });

  const freshApplication = async () => {
    const c = await campaignA({ visibility: 'APPLICATION_ONLY' });
    const a = await applicationRow(c.id);
    return st(a.id, a.version, c.id);
  };

  //                                      own adm mod ana mem agO agM cre oth anon
  const REVIEW = /*                    */ '200 200 200 403 403 200 200 404 404 401';
  const INVITE = /*                    */ '200 200 403 403 403 200 200 404 404 401';

  const cases: Case<ActorKey>[] = [
    {
      name: 'GET /campaigns/:id/applications (campaign:applications:review)',
      expect: REVIEW,
      prepare: async () => st(appCampaign),
      call: (c, s) => c.get(`${CAMPAIGNS}/${s.id}/applications`),
    },
    {
      name: 'GET /applications/:id (applicant or reviewer)',
      expect: REVIEW,
      prepare: async () => st(sharedApplication),
      call: (c, s) => c.get(`${API}/applications/${s.id}`),
    },
    {
      name: 'POST /applications/:id/accept (campaign:applications:review)',
      expect: REVIEW,
      prepare: freshApplication,
      call: (c, s) => c.post(`${API}/applications/${s.id}/accept`, { expectedVersion: s.version }),
    },
    {
      name: 'POST /applications/:id/decline (campaign:applications:review)',
      expect: REVIEW,
      prepare: freshApplication,
      call: (c, s) =>
        c.post(`${API}/applications/${s.id}/decline`, {
          expectedVersion: s.version,
          reason: 'Not a fit this time',
        }),
    },
    {
      name: 'POST /campaigns/:id/invitations (campaign:invitations:manage)',
      expect: '201 201 403 403 403 201 201 404 404 401',
      prepare: async () => st(privateCampaign),
      call: (c, s) =>
        c.post(`${CAMPAIGNS}/${s.id}/invitations`, { type: 'LINK', expiresInDays: 7 }),
    },
    {
      name: 'GET /campaigns/:id/invitations (campaign:invitations:manage)',
      expect: INVITE,
      prepare: async () => st(privateCampaign),
      call: (c, s) => c.get(`${CAMPAIGNS}/${s.id}/invitations`),
    },
    {
      name: 'DELETE /campaigns/:id/invitations/:invitationId (campaign:invitations:manage)',
      expect: INVITE,
      prepare: async () => {
        const inv = await invitationRow(privateCampaign, ownerA.userId);
        return st(privateCampaign, 1, inv.id);
      },
      call: (c, s) => c.del(`${CAMPAIGNS}/${s.id}/invitations/${s.sub}`),
    },
  ];

  for (const cs of cases) {
    it(
      cs.name,
      async () => {
        await runCase(ACTORS, C, cs);
      },
      120_000,
    );
  }

  it('an accepted application created exactly one membership per allowed reviewer', async () => {
    const accepted = await h.db.campaignApplication.findMany({
      where: { creatorId: applicant.userId, status: 'ACCEPTED' },
      select: { id: true },
    });
    // owner, admin, moderator, agency owner, agency manager (REVIEW row above).
    expect(accepted).toHaveLength(5);
    expect(
      await h.db.campaignMember.count({
        where: { applicationId: { in: accepted.map((a) => a.id) }, joinedVia: 'APPLICATION' },
      }),
    ).toBe(5);
  });
});

// ───────────── Organization brands, lists, dashboard, analytics, activity ─────────────

describe('organization endpoints x roles (criterion 5)', () => {
  let brandA: string;
  let sharedList: string;

  beforeAll(async () => {
    brandA = (
      await h.db.organizationBrand.create({
        data: { organizationId: ownerA.orgId, name: 'Matrix Snacks', slug: `snacks-${uniq()}` },
      })
    ).id;
    sharedList = (
      await h.db.savedCreatorList.create({
        data: { organizationId: ownerA.orgId, name: 'Shared list', createdById: ownerA.userId },
      })
    ).id;
  });

  const org = async () => st(ownerA.orgId);
  const freshList = async (withItem: boolean) => {
    const l = await h.db.savedCreatorList.create({
      data: {
        organizationId: ownerA.orgId,
        name: `List ${uniq()}`,
        createdById: ownerA.userId,
        ...(withItem ? { items: { create: { creatorId: applicant.userId } } } : {}),
      },
    });
    return st(ownerA.orgId, 1, l.id);
  };
  const O = (s: State) => `${API}/organizations/${s.id}`;

  //                                       own adm mod ana mem agO agM cre oth anon
  const READ = /*                       */ '200 200 200 200 200 200 200 404 404 401';
  const BRANDS = /*                     */ '200 200 403 403 403 403 403 404 404 401';

  const cases: Case<ActorKey>[] = [
    {
      name: 'GET /organizations/:id/campaigns (campaign:read)',
      expect: READ,
      prepare: org,
      call: (c, s) => c.get(`${O(s)}/campaigns`),
    },
    {
      name: 'GET /organizations/:id/brands (org:read)',
      expect: READ,
      prepare: org,
      call: (c, s) => c.get(`${O(s)}/brands`),
    },
    {
      // Delegation never includes brand management (D-031); PM marks agencies "—".
      name: 'POST /organizations/:id/brands (org:brands:manage)',
      expect: '201 201 403 403 403 403 403 404 404 401',
      prepare: org,
      call: (c, s) => c.post(`${O(s)}/brands`, { name: `Brand ${uniq()}` }, idem()),
    },
    {
      name: 'PATCH /organizations/:id/brands/:brandId with If-Match (org:brands:manage)',
      expect: BRANDS,
      prepare: async () => {
        const b = await h.db.organizationBrand.findUniqueOrThrow({ where: { id: brandA } });
        return st(ownerA.orgId, b.version, b.id);
      },
      call: (c, s) =>
        c.patch(
          `${O(s)}/brands/${s.sub}`,
          { description: `Updated ${uniq()}` },
          { 'If-Match': String(s.version) },
        ),
    },
    {
      name: 'GET /organizations/:id/creator-lists (campaign:read)',
      expect: READ,
      prepare: org,
      call: (c, s) => c.get(`${O(s)}/creator-lists`),
    },
    {
      name: 'POST /organizations/:id/creator-lists (creators:lists:manage; not delegated)',
      expect: '201 201 403 403 403 403 403 404 404 401',
      prepare: org,
      call: (c, s) => c.post(`${O(s)}/creator-lists`, { name: `Shortlist ${uniq()}` }),
    },
    {
      name: 'GET /organizations/:id/creator-lists/:listId (campaign:read)',
      expect: READ,
      prepare: async () => st(ownerA.orgId, 1, sharedList),
      call: (c, s) => c.get(`${O(s)}/creator-lists/${s.sub}`),
    },
    {
      name: 'DELETE /organizations/:id/creator-lists/:listId (creators:lists:manage)',
      expect: '204 204 403 403 403 403 403 404 404 401',
      prepare: () => freshList(false),
      call: (c, s) => c.del(`${O(s)}/creator-lists/${s.sub}`),
    },
    {
      name: 'POST /organizations/:id/creator-lists/:listId/items (creators:lists:manage)',
      expect: '201 201 403 403 403 403 403 404 404 401',
      prepare: () => freshList(false),
      call: (c, s) =>
        c.post(`${O(s)}/creator-lists/${s.sub}/items`, { creatorId: applicant.userId }),
    },
    {
      name: 'DELETE /organizations/:id/creator-lists/:listId/items/:creatorId (creators:lists:manage)',
      expect: '204 204 403 403 403 403 403 404 404 401',
      prepare: () => freshList(true),
      call: (c, s) => c.del(`${O(s)}/creator-lists/${s.sub}/items/${applicant.userId}`),
    },
    {
      name: 'GET /organizations/:id/dashboard (analytics:read; PM: organization_analytics:read, D-035)',
      expect: '200 200 403 200 403 200 200 404 404 401',
      prepare: org,
      call: (c, s) => c.get(`${O(s)}/dashboard`),
    },
    {
      name: 'GET /organizations/:id/analytics (analytics:read)',
      expect: '200 200 403 200 403 200 200 404 404 401',
      prepare: org,
      call: (c, s) => c.get(`${O(s)}/analytics`),
    },
    {
      name: 'GET /organizations/:id/activity (analytics:read; PM: organization_analytics:read, D-035)',
      expect: '200 200 403 200 403 200 200 404 404 401',
      prepare: org,
      call: (c, s) => c.get(`${O(s)}/activity`),
    },
    {
      name: 'GET /organizations/:id/agency-relationships (direct members only)',
      expect: '200 200 200 200 200 404 404 404 404 401',
      prepare: org,
      call: (c, s) => c.get(`${O(s)}/agency-relationships`),
    },
  ];

  for (const cs of cases) {
    it(
      cs.name,
      async () => {
        await runCase(ACTORS, C, cs);
      },
      120_000,
    );
  }
});

// ───────────── Agency client endpoints ─────────────

describe('agency client endpoints x roles (criterion 5)', () => {
  const agency = async () => st(agencyOrgId);
  const G = (s: State) => `${API}/agencies/${s.id}`;
  const agencySide = (k: ActorKey) => k === 'agencyOwner' || k === 'agencyManager';

  //                                         own adm mod ana mem agO agM cre oth anon
  const AGENCY_ONLY = /*                  */ '404 404 404 404 404 200 200 404 404 401';
  const CLIENT_DECISION = /*              */ '200 200 403 403 403 403 403 404 404 401';

  const cases: Case<ActorKey>[] = [
    {
      name: 'GET /agencies/:id/clients (agency members, org:read)',
      expect: AGENCY_ONLY,
      prepare: agency,
      call: (c, s) => c.get(`${G(s)}/clients`),
    },
    {
      name: 'POST /agencies/:id/client-invitations (agency:clients:manage)',
      expect: '404 404 404 404 404 201 201 404 404 401',
      prepare: async () => st(agencyOrgId, 1, (await dbOrg('brand')).slug),
      call: (c, s) =>
        c.post(`${G(s)}/client-invitations`, { clientOrganizationSlug: s.sub }, idem()),
    },
    ...['campaigns', 'reports', 'analytics'].map((path): Case<ActorKey> => ({
      name: `GET /agencies/:id/${path} (agency owner/manager)`,
      expect: AGENCY_ONLY,
      prepare: agency,
      call: (c, s) => c.get(`${G(s)}/${path}`),
    })),
    {
      name: 'GET /agencies/:id/fee-tiers (members, then FEATURE_DISABLED)',
      expect: '404 404 404 404 404 FD FD 404 404 401',
      prepare: agency,
      call: (c, s) => c.get(`${G(s)}/fee-tiers`),
    },
    {
      name: 'GET /agency-relationships/:id (members of either side)',
      expect: '200 200 200 200 200 200 200 404 404 401',
      prepare: async () => st(relGA),
      call: (c, s) => c.get(`${API}/agency-relationships/${s.id}`),
    },
    ...(['accept', 'decline'] as const).map((action): Case<ActorKey> => ({
      // Agency members are never the client: they get the active G<->A row (no change).
      name: `POST /agency-relationships/:id/${action} (client org:update)`,
      expect: CLIENT_DECISION,
      prepare: async (k) => {
        if (agencySide(k)) return st(relGA);
        const x = await dbOrg('agency');
        const rel = await h.db.agencyClient.create({
          data: { agencyOrgId: x.id, clientOrgId: ownerA.orgId, status: 'invited' },
        });
        return st(rel.id);
      },
      call: (c, s) => c.post(`${API}/agency-relationships/${s.id}/${action}`, {}),
    })),
    {
      // Either side's org:update: the agency owner ends one of its own (fresh) client rows.
      name: 'POST /agency-relationships/:id/end (org:update on either side)',
      expect: '200 200 403 403 403 200 403 404 404 401',
      prepare: async (k) => {
        const data = agencySide(k)
          ? { agencyOrgId, clientOrgId: (await dbOrg('brand')).id }
          : { agencyOrgId: (await dbOrg('agency')).id, clientOrgId: ownerA.orgId };
        const rel = await h.db.agencyClient.create({
          data: { ...data, status: 'active', acceptedAt: new Date() },
        });
        return st(rel.id);
      },
      call: (c, s) => c.post(`${API}/agency-relationships/${s.id}/end`, {}),
    },
  ];

  for (const cs of cases) {
    it(
      cs.name,
      async () => {
        await runCase(ACTORS, C, cs);
      },
      120_000,
    );
  }

  it('the delegating G<->A relationship is still active after the refused calls', async () => {
    const rel = await h.db.agencyClient.findUniqueOrThrow({ where: { id: relGA } });
    expect(rel.status).toBe('active');
  });
});

// ───────────── Admin review (platform roles only) ─────────────

describe('admin campaign review x roles (criterion 5, C2 conflict of interest)', () => {
  let A: Record<AdminActorKey, TestClient>;

  beforeAll(async () => {
    const reviewer = await platformUser('platform_admin', true);
    const insider = await platformUser('platform_admin', true);
    const r = await h.db.role.findUniqueOrThrow({ where: { key: 'brand_member' } });
    await h.db.organizationMember.create({
      data: { organizationId: ownerA.orgId, userId: insider.userId, roleId: r.id },
    });
    // Tied through the agency that serves org A (any role in that agency counts).
    const agencyInsider = await platformUser('platform_admin', true);
    await h.db.organizationMember.create({
      data: { organizationId: agencyOrgId, userId: agencyInsider.userId, roleId: r.id },
    });
    const stale = await platformUser('platform_admin', false);
    const risk = await platformUser('risk_reviewer', true);
    A = {
      ...C,
      reviewer: reviewer.client,
      insider: insider.client,
      agencyInsider: agencyInsider.client,
      stale: stale.client,
      risk: risk.client,
    };
  }, 120_000);

  // D-035: every decision carries a reason (missing or blank is covered by
  // phase2-decisions.integration.test.ts).
  const review = (decision: string, reason: string) => (c: TestClient, s: State) =>
    c.post(`${ADMIN}/${s.id}/${decision}`, { expectedVersion: s.version, reason });

  // Columns: own adm mod ana mem agO agM cre oth anon | reviewer insider agencyInsider stale risk
  // D-035 (PM §4.2): a risk reviewer may suspend (admin:campaigns:suspend) but not approve,
  // reject or reinstate (admin:campaigns:review).
  const DECIDE = '403 403 403 403 403 403 403 403 403 401 200 COI COI RA 403';
  const SUSPEND = '403 403 403 403 403 403 403 403 403 401 200 COI COI RA 200';

  const cases: Case<AdminActorKey>[] = [
    {
      name: 'GET /admin/campaigns review queue (review, or suspend for suspendable states; D-035)',
      expect: '403 403 403 403 403 403 403 403 403 401 200 200 200 200 200',
      prepare: async () => st(''),
      call: (c) => c.get(`${ADMIN}?status=PENDING_REVIEW`),
    },
    {
      name: 'GET /admin/campaigns?status=REJECTED (review only; not a suspendable state)',
      expect: '403 403 403 403 403 403 403 403 403 401 200 200 200 200 403',
      prepare: async () => st(''),
      call: (c) => c.get(`${ADMIN}?status=REJECTED`),
    },
    {
      name: 'POST /admin/campaigns/:id/approve',
      expect: DECIDE,
      prepare: async () =>
        stateOf(await campaignA({ status: 'PENDING_REVIEW', ruleVersion: false })),
      call: review('approve', 'Meets the campaign policy'),
    },
    {
      name: 'POST /admin/campaigns/:id/reject',
      expect: DECIDE,
      prepare: async () =>
        stateOf(await campaignA({ status: 'PENDING_REVIEW', ruleVersion: false })),
      call: review('reject', 'Missing disclosure'),
    },
    {
      name: 'POST /admin/campaigns/:id/suspend (admin:campaigns:suspend; risk reviewer allowed, D-035)',
      expect: SUSPEND,
      prepare: async () => stateOf(await campaignA({ status: 'ACTIVE' })),
      call: review('suspend', 'Reported content'),
    },
    {
      name: 'POST /admin/campaigns/:id/reinstate',
      expect: DECIDE,
      prepare: async () => {
        const c = await campaignA({ status: 'SUSPENDED' });
        return stateOf(
          await h.db.campaign.update({
            where: { id: c.id },
            data: { statusBeforeSuspension: 'ACTIVE' },
          }),
        );
      },
      call: review('reinstate', 'Resolved'),
    },
  ];

  for (const cs of cases) {
    it(
      cs.name,
      async () => {
        await runCase(ADMIN_ACTORS, A, cs);
      },
      120_000,
    );
  }
});

// ───────────── Tenant isolation / IDOR sweep (criterion 6) ─────────────

describe('tenant isolation: org A users get 404 for every org B id (criterion 6)', () => {
  const B = {} as {
    draft: { id: string; slug: string; version: number; title: string };
    active: { id: string; version: number };
    priv: { id: string; slug: string; version: number };
    appOnly: { id: string };
    asset: string;
    privAsset: string;
    application: string;
    invitation: string;
    brand: { id: string; version: number };
    list: string;
    memberId: string;
    agency: string;
    rel: string;
    ticket: string;
    message: string;
    notification: string;
    file: string;
    orgVersion: number;
  };
  const A = {} as { draft: string; priv: string; ticket: string };

  beforeAll(async () => {
    const draft = await makeCampaign(h, ownerB, { status: 'DRAFT' });
    const active = await makeCampaign(h, ownerB, { status: 'ACTIVE' });
    const priv = await makeCampaign(h, ownerB, { status: 'ACTIVE', visibility: 'PRIVATE' });
    const appOnly = await makeCampaign(h, ownerB, { visibility: 'APPLICATION_ONLY' });
    const file = await fileRow(ownerB.userId, ownerB.orgId);
    const asset = await h.db.campaignAsset.create({
      data: { campaignId: draft.id, fileId: file.id, kind: 'SOURCE_MATERIAL' },
    });
    const privAsset = await h.db.campaignAsset.create({
      data: { campaignId: priv.id, fileId: file.id, kind: 'BRAND_KIT', access: 'MEMBERS_ONLY' },
    });
    const brandB = await h.db.organizationBrand.create({
      data: { organizationId: ownerB.orgId, name: 'Org B Brand', slug: `org-b-${uniq()}` },
    });
    const list = await h.db.savedCreatorList.create({
      data: {
        organizationId: ownerB.orgId,
        name: 'Org B shortlist',
        createdById: ownerB.userId,
        items: { create: { creatorId: applicant.userId } },
      },
    });
    const agencyB = await dbOrg('agency');
    const rel = await h.db.agencyClient.create({
      data: {
        agencyOrgId: agencyB.id,
        clientOrgId: ownerB.orgId,
        status: 'active',
        acceptedAt: new Date(),
      },
    });
    const ticket = await ownerB.client
      .post(
        `${API}/support/tickets`,
        { category: 'CAMPAIGN', subject: 'Org B ticket', body: 'Private conversation of org B' },
        idem(),
      )
      .expect(201);
    const message = await h.db.supportMessage.findFirstOrThrow({
      where: { ticketId: ticket.body.data.id },
    });
    const notification = await h.db.notification.create({
      data: {
        userId: ownerB.userId,
        type: 'welcome',
        title: 'Welcome',
        body: 'Welcome to the platform',
        dedupeKey: `isolation-${uniq()}`,
      },
    });
    Object.assign(B, {
      draft,
      active,
      priv,
      appOnly,
      asset: asset.id,
      privAsset: privAsset.id,
      application: (await applicationRow(appOnly.id)).id,
      invitation: (await invitationRow(priv.id, ownerB.userId)).id,
      brand: brandB,
      list: list.id,
      memberId: (
        await h.db.organizationMember.findFirstOrThrow({
          where: { organizationId: ownerB.orgId, userId: ownerB.userId },
        })
      ).id,
      agency: agencyB.id,
      rel: rel.id,
      ticket: ticket.body.data.id,
      message: message.id,
      notification: notification.id,
      file: file.id,
      orgVersion: (await h.db.organization.findUniqueOrThrow({ where: { id: ownerB.orgId } }))
        .version,
    });
    A.draft = (await campaignA({ status: 'DRAFT' })).id;
    A.priv = (await campaignA({ status: 'ACTIVE', visibility: 'PRIVATE' })).id;
    A.ticket = (
      await ownerA.client
        .post(
          `${API}/support/tickets`,
          { category: 'TECHNICAL', subject: 'Org A ticket', body: 'Question from org A' },
          idem(),
        )
        .expect(201)
    ).body.data.id;
  }, 120_000);

  type Probe = [string, (c: TestClient) => PromiseLike<Res>];

  /** Every org-scoped `:id` route (modules/<name>/routes.ts, campaigns/admin.ts excluded: platform). */
  function bIdProbes(): Probe[] {
    const p: Probe[] = [];
    const camp = (label: string, c: { id: string; version: number }) => {
      const u = `${CAMPAIGNS}/${c.id}`;
      for (const path of [
        'builder-status',
        'rule-versions',
        'budget',
        'budget-history',
        'analytics',
        'pricing-estimate',
        'creators',
        'activity',
        'export',
        'applications',
        'invitations',
      ]) {
        p.push([`GET ${label}/${path}`, (x) => x.get(`${u}/${path}`)]);
      }
      p.push([
        `PATCH ${label}`,
        (x) => x.patch(u, { title: 'Hijacked' }, { 'If-Match': String(c.version) }),
      ]);
      p.push([
        `PATCH ${label} budget`,
        (x) => x.patch(u, { requestedRewardBudgetMinor: '1' }, { 'If-Match': String(c.version) }),
      ]);
      p.push([`DELETE ${label}`, (x) => x.del(u)]);
      for (const action of [
        'publish',
        'schedule',
        'pause',
        'resume',
        'close-submissions',
        'cancel',
        'archive',
        'end',
      ]) {
        p.push([
          `POST ${label}/${action}`,
          (x) => x.post(`${u}/${action}`, { expectedVersion: c.version }, idem()),
        ]);
      }
      p.push([
        `POST ${label}/submit-for-review`,
        (x) => x.post(`${u}/submit-for-review`, { expectedVersion: c.version, ...ACCEPT }),
      ]);
      p.push([`POST ${label}/duplicate`, (x) => x.post(`${u}/duplicate`, {}, idem())]);
      p.push([`POST ${label}/sandbox-funding`, (x) => x.post(`${u}/sandbox-funding`, {}, idem())]);
      for (const path of ['funding/quote', 'funding/order', 'topups/quote', 'topups/order']) {
        p.push([`POST ${label}/${path}`, (x) => x.post(`${u}/${path}`, {})]);
      }
      p.push([
        `POST ${label}/assets`,
        (x) => x.post(`${u}/assets`, { fileId: B.file, kind: 'SOURCE_MATERIAL' }),
      ]);
      p.push([
        `POST ${label}/invitations`,
        (x) => x.post(`${u}/invitations`, { type: 'LINK', expiresInDays: 7 }),
      ]);
    };
    camp('draftB', B.draft);
    camp('activeB', B.active);
    camp('privateB', B.priv);

    // Non-public campaigns of org B are invisible even through the public readers.
    for (const [label, c] of [
      ['draftB', B.draft],
      ['privateB', B.priv],
    ] as const) {
      p.push([`GET ${label}`, (x) => x.get(`${CAMPAIGNS}/${c.id}`)]);
      p.push([`GET ${label} by slug`, (x) => x.get(`${CAMPAIGNS}/by-slug/${c.slug}`)]);
      p.push([`GET ${label}/assets`, (x) => x.get(`${CAMPAIGNS}/${c.id}/assets`)]);
      p.push([`GET ${label}/rules`, (x) => x.get(`${CAMPAIGNS}/${c.id}/rules`)]);
      p.push([`GET ${label}/membership`, (x) => x.get(`${CAMPAIGNS}/${c.id}/membership`)]);
    }
    p.push([
      'GET draftB asset content',
      (x) => x.get(`${CAMPAIGNS}/${B.draft.id}/assets/${B.asset}/content`),
    ]);
    p.push([
      'GET privateB asset content',
      (x) => x.get(`${CAMPAIGNS}/${B.priv.id}/assets/${B.privAsset}/content`),
    ]);
    p.push(['DELETE draftB asset', (x) => x.del(`${CAMPAIGNS}/${B.draft.id}/assets/${B.asset}`)]);
    p.push([
      'DELETE privateB invitation',
      (x) => x.del(`${CAMPAIGNS}/${B.priv.id}/invitations/${B.invitation}`),
    ]);

    // Applications of org B campaigns.
    const app = `${API}/applications/${B.application}`;
    p.push(['GET application B', (x) => x.get(app)]);
    p.push(['POST application B accept', (x) => x.post(`${app}/accept`, { expectedVersion: 1 })]);
    p.push([
      'POST application B decline',
      (x) => x.post(`${app}/decline`, { expectedVersion: 1, reason: 'x' }),
    ]);
    p.push(['POST application B withdraw', (x) => x.post(`${app}/withdraw`, {})]);

    // Organization B (Phase 1 routes and Phase 2 extras).
    const o = `${API}/organizations/${ownerB.orgId}`;
    p.push(['GET org B', (x) => x.get(o)]);
    p.push(['PATCH org B', (x) => x.patch(o, { name: 'Hijacked Org' }, { 'If-Match': '1' })]);
    p.push(['GET org B members', (x) => x.get(`${o}/members`)]);
    p.push([
      'POST org B invitations',
      (x) =>
        x.post(
          `${o}/invitations`,
          { email: `intruder-${uniq()}@example.com`, role: 'brand_admin' },
          idem(),
        ),
    ]);
    p.push([
      'PATCH org B member',
      (x) => x.patch(`${o}/members/${B.memberId}`, { role: 'brand_member' }),
    ]);
    p.push(['DELETE org B member', (x) => x.del(`${o}/members/${B.memberId}`)]);
    for (const path of [
      'campaigns',
      'brands',
      'dashboard',
      'analytics',
      'activity',
      'creator-lists',
      'agency-relationships',
    ]) {
      p.push([`GET org B ${path}`, (x) => x.get(`${o}/${path}`)]);
    }
    p.push(['POST org B brands', (x) => x.post(`${o}/brands`, { name: 'Intruder Brand' }, idem())]);
    p.push([
      'PATCH org B brand',
      (x) =>
        x.patch(
          `${o}/brands/${B.brand.id}`,
          { name: 'Hijacked' },
          { 'If-Match': String(B.brand.version) },
        ),
    ]);
    p.push(['POST org B creator-lists', (x) => x.post(`${o}/creator-lists`, { name: 'Intruder' })]);
    p.push(['GET org B list', (x) => x.get(`${o}/creator-lists/${B.list}`)]);
    p.push(['DELETE org B list', (x) => x.del(`${o}/creator-lists/${B.list}`)]);
    p.push([
      'POST org B list items',
      (x) => x.post(`${o}/creator-lists/${B.list}/items`, { creatorId: applicant.userId }),
    ]);
    p.push([
      'DELETE org B list item',
      (x) => x.del(`${o}/creator-lists/${B.list}/items/${applicant.userId}`),
    ]);

    // Org B's agency and its client relationship.
    const g = `${API}/agencies/${B.agency}`;
    for (const path of ['clients', 'campaigns', 'reports', 'analytics', 'fee-tiers']) {
      p.push([`GET agency B ${path}`, (x) => x.get(`${g}/${path}`)]);
    }
    p.push([
      'POST agency B client-invitations',
      (x) => x.post(`${g}/client-invitations`, { clientOrganizationSlug: 'anything-here' }, idem()),
    ]);
    const rel = `${API}/agency-relationships/${B.rel}`;
    p.push(['GET agency client B', (x) => x.get(rel)]);
    for (const action of ['accept', 'decline', 'end']) {
      p.push([`POST agency client B ${action}`, (x) => x.post(`${rel}/${action}`, {})]);
    }

    // Owner B's ticket, notification and file.
    const t = `${API}/support/tickets/${B.ticket}`;
    p.push(['GET ticket B', (x) => x.get(t)]);
    p.push(['POST ticket B message', (x) => x.post(`${t}/messages`, { body: 'Intrusion' })]);
    p.push(['POST ticket B close', (x) => x.post(`${t}/close`, {})]);
    p.push(['GET ticket B attachment', (x) => x.get(`${t}/messages/${B.message}/attachment`)]);
    p.push([
      'POST notification B read',
      (x) => x.post(`${API}/notifications/${B.notification}/read`, {}),
    ]);
    p.push(['DELETE notification B', (x) => x.del(`${API}/notifications/${B.notification}`)]);
    p.push(['GET file B', (x) => x.get(`${API}/files/${B.file}`)]);
    p.push(['GET file B content', (x) => x.get(`${API}/files/${B.file}/content`)]);
    return p;
  }

  /** Org B ids placed inside org A's own routes (the caller passes every permission check). */
  function crossProbes(): Probe[] {
    const oA = `${API}/organizations/${ownerA.orgId}`;
    return [
      ['DELETE A draft / B asset', (x) => x.del(`${CAMPAIGNS}/${A.draft}/assets/${B.asset}`)],
      [
        'GET A draft / B asset content',
        (x) => x.get(`${CAMPAIGNS}/${A.draft}/assets/${B.asset}/content`),
      ],
      [
        'DELETE A private / B invitation',
        (x) => x.del(`${CAMPAIGNS}/${A.priv}/invitations/${B.invitation}`),
      ],
      [
        'PATCH org A / B brand',
        (x) =>
          x.patch(
            `${oA}/brands/${B.brand.id}`,
            { name: 'Hijacked' },
            { 'If-Match': String(B.brand.version) },
          ),
      ],
      [
        'GET org A dashboard ?brandId=B brand',
        (x) => x.get(`${oA}/dashboard?brandId=${B.brand.id}`),
      ],
      ['GET org A / B list', (x) => x.get(`${oA}/creator-lists/${B.list}`)],
      ['DELETE org A / B list', (x) => x.del(`${oA}/creator-lists/${B.list}`)],
      [
        'POST org A / B list items',
        (x) => x.post(`${oA}/creator-lists/${B.list}/items`, { creatorId: applicant.userId }),
      ],
      [
        'DELETE org A / B list item',
        (x) => x.del(`${oA}/creator-lists/${B.list}/items/${applicant.userId}`),
      ],
      [
        'PATCH org A / B member',
        (x) => x.patch(`${oA}/members/${B.memberId}`, { role: 'brand_member' }),
      ],
      ['DELETE org A / B member', (x) => x.del(`${oA}/members/${B.memberId}`)],
      [
        'GET A ticket / B message attachment',
        (x) => x.get(`${API}/support/tickets/${A.ticket}/messages/${B.message}/attachment`),
      ],
      [
        'POST ticket referencing B draft campaign',
        (x) =>
          x.post(
            `${API}/support/tickets`,
            {
              category: 'REPORT_CAMPAIGN',
              subject: 'Report',
              body: 'Reporting a campaign',
              campaignId: B.draft.id,
            },
            idem(),
          ),
      ],
    ];
  }

  it('owner A and the agency delegated to A get 404 on every org B :id route', async () => {
    const probes = bIdProbes();
    expect(probes.length).toBeGreaterThan(100);
    for (const [who, client] of [
      ['owner A', C.owner],
      ['agency owner (delegated to A)', C.agencyOwner],
    ] as const) {
      for (const [label, run] of probes) {
        const res = await run(client);
        checkOutcome(res, 404, `${who}: ${label}`);
      }
    }
  }, 240_000);

  it('org B ids inside org A routes are 404 too', async () => {
    for (const [label, run] of crossProbes()) {
      checkOutcome(await run(C.owner), 404, `owner A: ${label}`);
    }
    // The delegated agency cannot reach org B's campaigns through its own client filter either.
    checkOutcome(
      await C.agencyOwner.get(
        `${API}/agencies/${agencyOrgId}/campaigns?clientOrganizationId=${ownerB.orgId}`,
      ),
      404,
      'agency owner: client filter = org B',
    );
  }, 120_000);

  it('org B references (brand, files) in org A writes are refused as unknown ids, nothing persists', async () => {
    const before = await h.db.campaign.findUniqueOrThrow({ where: { id: A.draft } });
    for (const [field, value] of [
      ['brandId', B.brand.id],
      ['thumbnailFileId', B.file],
      ['coverFileId', B.file],
    ] as const) {
      const res = await C.owner.patch(
        `${CAMPAIGNS}/${A.draft}`,
        { [field]: value },
        { 'If-Match': String(before.version) },
      );
      expect(res.status, field).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      expect(Object.keys(res.body.error.details.fields)).toEqual([field]);
    }
    const asset = await C.owner.post(`${CAMPAIGNS}/${A.draft}/assets`, {
      fileId: B.file,
      kind: 'SOURCE_MATERIAL',
    });
    expect(asset.status).toBe(400);
    expect(asset.body.error.details.fields).toHaveProperty('fileId');
    const logo = await C.owner.post(
      `${API}/organizations/${ownerA.orgId}/brands`,
      { name: `Logo ${uniq()}`, logoFileId: B.file },
      idem(),
    );
    expect(logo.status).toBe(400);
    expect(logo.body.error.details.fields).toHaveProperty('logoFileId');
    const attach = await C.owner.post(
      `${API}/support/tickets`,
      { category: 'OTHER', subject: 'Attachment', body: 'See file', attachmentFileId: B.file },
      idem(),
    );
    expect(attach.status).toBe(400);
    const after = await h.db.campaign.findUniqueOrThrow({ where: { id: A.draft } });
    expect(after).toMatchObject({
      version: before.version,
      brandId: null,
      thumbnailFileId: null,
      coverFileId: null,
    });
    expect(await h.db.campaignAsset.count({ where: { campaignId: A.draft } })).toBe(0);
  });

  it('a public org B campaign is readable only as the public subset', async () => {
    const res = await C.owner.get(`${CAMPAIGNS}/${B.active.id}`).expect(200);
    expect(res.body.data.viewer.access).toBe('public');
    for (const k of ['organizationId', 'version', 'builder', 'createdById', 'reviewNote']) {
      expect(res.body.data).not.toHaveProperty(k);
    }
  });

  it('leaves every org B row unchanged', async () => {
    const draft = await h.db.campaign.findUniqueOrThrow({ where: { id: B.draft.id } });
    expect(draft).toMatchObject({
      status: 'DRAFT',
      version: B.draft.version,
      title: B.draft.title,
      deletedAt: null,
    });
    for (const c of [B.active, B.priv]) {
      const row = await h.db.campaign.findUniqueOrThrow({ where: { id: c.id } });
      expect(row).toMatchObject({ status: 'ACTIVE', version: c.version });
    }
    expect(
      (await h.db.campaignAsset.findUniqueOrThrow({ where: { id: B.asset } })).deletedAt,
    ).toBeNull();
    expect(
      (await h.db.campaignApplication.findUniqueOrThrow({ where: { id: B.application } })).status,
    ).toBe('PENDING');
    expect(
      (await h.db.campaignInvitation.findUniqueOrThrow({ where: { id: B.invitation } })).status,
    ).toBe('PENDING');
    expect(await h.db.campaignInvitation.count({ where: { campaignId: B.priv.id } })).toBe(1);
    expect(
      (await h.db.organizationBrand.findUniqueOrThrow({ where: { id: B.brand.id } })).version,
    ).toBe(B.brand.version);
    expect(await h.db.organizationBrand.count({ where: { organizationId: ownerB.orgId } })).toBe(1);
    expect(await h.db.savedCreatorListItem.count({ where: { listId: B.list } })).toBe(1);
    expect(await h.db.savedCreatorList.count({ where: { organizationId: ownerB.orgId } })).toBe(1);
    const org = await h.db.organization.findUniqueOrThrow({ where: { id: ownerB.orgId } });
    expect(org.version).toBe(B.orgVersion);
    expect(await h.db.organizationMember.count({ where: { organizationId: ownerB.orgId } })).toBe(
      1,
    );
    expect(
      await h.db.organizationInvitation.count({ where: { organizationId: ownerB.orgId } }),
    ).toBe(0);
    expect((await h.db.agencyClient.findUniqueOrThrow({ where: { id: B.rel } })).status).toBe(
      'active',
    );
    const ticket = await h.db.supportTicket.findUniqueOrThrow({ where: { id: B.ticket } });
    expect(ticket.status).toBe('OPEN');
    expect(await h.db.supportMessage.count({ where: { ticketId: B.ticket } })).toBe(1);
    const n = await h.db.notification.findUniqueOrThrow({ where: { id: B.notification } });
    expect(n).toMatchObject({ readAt: null, deletedAt: null });
    expect(
      await h.db.campaign.count({ where: { organizationId: ownerB.orgId, deletedAt: null } }),
    ).toBe(4);
    expect(
      await h.db.sandboxFundingRecord.count({
        where: { campaign: { organizationId: ownerB.orgId } },
      }),
    ).toBe(0);
    // Not even a read (export) was recorded against org B on behalf of org A's users.
    expect(
      await h.db.auditLog.count({
        where: {
          organizationId: ownerB.orgId,
          actorUserId: { in: [ownerA.userId, agencyOwner.userId] },
        },
      }),
    ).toBe(0);
  });
});
