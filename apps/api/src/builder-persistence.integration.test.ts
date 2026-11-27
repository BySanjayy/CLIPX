/**
 * Persistence (Phase 2 acceptance criterion 4): every campaign-builder field of all eight
 * MS §15 steps is written through the API and read back from PostgreSQL and through GET,
 * value for value (money as decimal strings / BigInt, instants as ISO-8601). Applications,
 * memberships, bookmarks, support tickets and notification preferences are read back from
 * PostgreSQL after their API calls too (no client-only state).
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BUILDER_STEPS,
  campaignDraftPatchSchema,
  type BuilderStep,
  type CampaignDraftPatch,
} from '@clipx/contracts';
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
const CAMPAIGNS = `${API}/campaigns`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

let h: ApiHarness;
let owner: BrandActor;
let admin: Actor;
let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(++seq).toString(36)}`;
const idem = () => ({ 'Idempotency-Key': `persist-${uniq()}` });

/** A future instant with a millisecond part, so precision loss would show. */
const at = (days: number, ms: number) =>
  new Date(Math.floor(Date.now() / 60_000) * 60_000 + days * 86_400_000 + ms);
/** The same instant written with an IST offset: the API must store the instant, not the text. */
const ist = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().replace('Z', '+05:30');

const START = at(3, 250);
const SUBMISSION_DEADLINE = at(20, 500);
const REVIEW_DEADLINE = at(25, 750);
const END = at(30, 999);
/** int64 maximum: only exact if nothing on the way is a JS number or a float. */
const BUDGET = '9223372036854775807';
const QUESTIONS = ['Which languages do you create in?', 'Link one clip you are proud of'];

const RULES = {
  CPM: {
    ratePerThousandViewsMinor: '12345',
    maximumPerSubmissionMinor: '2500000',
    perCreatorCapMinor: '9007199254740993', // 2^53 + 1
    minimumEligibleViews: 1500,
  },
  FIXED_PER_POST: { amountPerPostMinor: '499999', maxPaidPostsPerCreator: 3 },
  RETAINER: { cycleAmountMinor: '1500000', deliverablesPerCycle: 4, cycleLengthDays: 30 },
  REWARD_POOL: { winnerCount: 10, rankingBasis: 'Highest verified views after 14 days' },
} as const;

const REQUIREMENTS = {
  minDurationSeconds: 15,
  maxDurationSeconds: 90,
  contentFormat: 'Vertical 9:16 with burned-in captions',
  requiredHashtags: ['#ad', '#masalabox'],
  requiredMentions: ['@masalabox'],
  disclosureRequirements: 'Say "paid partnership" in the first three seconds',
  languages: ['hi', 'en'],
  targetAudience: 'Home cooks aged 18-35',
  geoCountries: ['IN', 'AE'],
  accountEligibility: 'Accounts older than 90 days',
  minFollowers: 1000,
  submissionFrequency: 'At most one clip per day',
  maxSubmissionsPerCreator: 12,
  contentRights: 'Brand may repost with credit for 12 months',
  prohibitedContent: 'No competitor products on screen',
  sourceMaterialNote: 'Raw footage is in the shared brief folder',
  exampleVideoUrls: ['https://example.com/clip-1', 'https://example.com/clip-2'],
};

const CLEARED_REQUIREMENTS = {
  minDurationSeconds: null,
  maxDurationSeconds: null,
  contentFormat: null,
  requiredHashtags: [],
  requiredMentions: [],
  disclosureRequirements: null,
  languages: [],
  targetAudience: null,
  geoCountries: [],
  accountEligibility: null,
  minFollowers: null,
  submissionFrequency: null,
  maxSubmissionsPerCreator: null,
  contentRights: null,
  prohibitedContent: null,
  sourceMaterialNote: null,
  exampleVideoUrls: [],
};

/** Builder fields per MS §15 step (D-027). Step 8 has no fields: acceptances are given at submit. */
const STEP_FIELDS: Record<BuilderStep, (keyof CampaignDraftPatch)[]> = {
  basics: [
    'title',
    'brandId',
    'categoryId',
    'shortDescription',
    'description',
    'objective',
    'thumbnailFileId',
    'coverFileId',
  ],
  content_type: ['contentType', 'customFormatNote'],
  reward_model: ['rewardModel', 'rewardRules'],
  requirements: ['platforms', 'requirements'],
  budget: ['requestedRewardBudgetMinor'],
  schedule: [
    'startsAt',
    'endsAt',
    'submissionDeadlineAt',
    'reviewDeadlineAt',
    'trackingPeriodDays',
    'settlementIntervalDays',
    'holdDurationDays',
  ],
  visibility: ['visibility', 'applicationQuestions', 'maxCreators'],
  review: [],
};

interface Refs {
  brandId: string;
  categoryId: string;
  thumbnailFileId: string;
  coverFileId: string;
}

function stepPatches(r: Refs): Record<BuilderStep, CampaignDraftPatch> {
  return {
    basics: {
      title: 'Masala Box Monsoon Recipes',
      brandId: r.brandId,
      categoryId: r.categoryId,
      shortDescription: 'Turn our monsoon recipe episodes into 30-second reels',
      description: 'Clip the weekly cooking show into vertical reels; captions in Hindi welcome.',
      objective: 'Drive app installs in Tier 2 cities',
      thumbnailFileId: r.thumbnailFileId,
      coverFileId: r.coverFileId,
    },
    content_type: { contentType: 'CUSTOM', customFormatNote: 'Recipe reels with a voice-over' },
    reward_model: { rewardModel: 'CPM', rewardRules: RULES.CPM },
    requirements: { platforms: ['YOUTUBE', 'INSTAGRAM'], requirements: REQUIREMENTS },
    budget: { requestedRewardBudgetMinor: BUDGET },
    schedule: {
      startsAt: ist(START),
      endsAt: ist(END),
      submissionDeadlineAt: ist(SUBMISSION_DEADLINE),
      reviewDeadlineAt: ist(REVIEW_DEADLINE),
      trackingPeriodDays: 14,
      settlementIntervalDays: 7,
      holdDurationDays: 3,
    },
    visibility: {
      visibility: 'APPLICATION_ONLY',
      applicationQuestions: QUESTIONS,
      maxCreators: 250,
    },
    review: {},
  };
}

/** What every reader must get back after all steps were saved. */
function expectedValues(r: Refs) {
  const p = stepPatches(r);
  return {
    ...p.basics,
    ...p.content_type,
    ...p.reward_model,
    platforms: ['INSTAGRAM', 'YOUTUBE'],
    requirements: REQUIREMENTS,
    requestedRewardBudgetMinor: BUDGET,
    startsAt: START.toISOString(),
    endsAt: END.toISOString(),
    submissionDeadlineAt: SUBMISSION_DEADLINE.toISOString(),
    reviewDeadlineAt: REVIEW_DEADLINE.toISOString(),
    trackingPeriodDays: 14,
    settlementIntervalDays: 7,
    holdDurationDays: 3,
    ...p.visibility,
  };
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** The campaign as stored in PostgreSQL, in API value formats. */
async function fromDb(id: string) {
  const row = await h.db.campaign.findUniqueOrThrow({
    where: { id },
    include: { requirements: true, platforms: true },
  });
  const stripKeys = (r: NonNullable<typeof row.requirements>) => {
    const { campaignId: _c, updatedAt: _u, ...rest } = r;
    return rest;
  };
  return {
    row,
    values: {
      title: row.title,
      brandId: row.brandId,
      categoryId: row.categoryId,
      shortDescription: row.shortDescription,
      description: row.description,
      objective: row.objective,
      thumbnailFileId: row.thumbnailFileId,
      coverFileId: row.coverFileId,
      contentType: row.contentType,
      customFormatNote: row.customFormatNote,
      rewardModel: row.rewardModel,
      rewardRules: row.rewardRules,
      platforms: row.platforms.map((p) => p.platform).sort(),
      requirements: row.requirements ? stripKeys(row.requirements) : null,
      requestedRewardBudgetMinor: row.requestedRewardBudgetMinor?.toString() ?? null,
      startsAt: iso(row.startsAt),
      endsAt: iso(row.endsAt),
      submissionDeadlineAt: iso(row.submissionDeadlineAt),
      reviewDeadlineAt: iso(row.reviewDeadlineAt),
      trackingPeriodDays: row.trackingPeriodDays,
      settlementIntervalDays: row.settlementIntervalDays,
      holdDurationDays: row.holdDurationDays,
      visibility: row.visibility,
      applicationQuestions: row.applicationQuestions,
      maxCreators: row.maxCreators,
    },
  };
}

/** The campaign as GET /campaigns/:id returns it to an organization viewer. */
async function fromApi(c: TestClient, id: string) {
  const d = (await c.get(`${CAMPAIGNS}/${id}`).expect(200)).body.data;
  return {
    data: d,
    values: {
      title: d.title,
      brandId: d.brand?.id ?? null,
      categoryId: d.category?.id ?? null,
      shortDescription: d.shortDescription,
      description: d.description,
      objective: d.objective,
      thumbnailFileId: d.thumbnailFileId,
      coverFileId: d.coverFileId,
      contentType: d.contentType,
      customFormatNote: d.customFormatNote,
      rewardModel: d.rewardModel,
      rewardRules: d.rewardRules,
      platforms: d.platforms,
      requirements: d.requirements,
      requestedRewardBudgetMinor: d.budget.requestedRewardBudgetMinor,
      startsAt: d.schedule.startsAt,
      endsAt: d.schedule.endsAt,
      submissionDeadlineAt: d.schedule.submissionDeadlineAt,
      reviewDeadlineAt: d.schedule.reviewDeadlineAt,
      trackingPeriodDays: d.schedule.trackingPeriodDays,
      settlementIntervalDays: d.schedule.settlementIntervalDays,
      holdDurationDays: d.schedule.holdDurationDays,
      visibility: d.visibility,
      applicationQuestions: d.applicationQuestions,
      maxCreators: d.maxCreators,
    },
  };
}

async function upload(c: TestClient, organizationId: string) {
  const csrf = (await c.get(`${API}/auth/csrf`)).body.data.csrfToken as string;
  const res = await c.agent
    .post(`${API}/files?purpose=campaign_asset&organizationId=${organizationId}`)
    .set('X-CSRF-Token', csrf)
    .set('Content-Type', 'image/png')
    .set('X-Filename', 'cover.png')
    .send(PNG);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  expect(res.body.data.scanStatus).toBe('clean');
  return res.body.data.id as string;
}

async function refs(): Promise<Refs> {
  const b = await owner.client
    .post(
      `${API}/organizations/${owner.orgId}/brands`,
      { name: `Masala Box Kitchen ${uniq()}` },
      idem(),
    )
    .expect(201);
  return {
    brandId: b.body.data.id,
    categoryId: (await category(h, `food-${uniq()}`)).id,
    thumbnailFileId: await upload(owner.client, owner.orgId),
    coverFileId: await upload(owner.client, owner.orgId),
  };
}

async function createDraft(title: string) {
  const res = await owner.client.post(CAMPAIGNS, { organizationId: owner.orgId, title }, idem());
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as { id: string; version: number };
}

beforeAll(async () => {
  process.env.CLIPX_UPLOAD_DIR = mkdtempSync(join(tmpdir(), 'clipx-builder-persistence-'));
  h = await setupApi({
    UPLOADS_ENABLED: 'true',
    UPLOADS_DEV_SCAN_AUTOCLEAN: 'true',
    SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'true',
  });
  await h.setFlag('uploads.enabled', true);
  await h.setFlag('sandbox.platform_connections', true);
  owner = await brand(h, 'Masala Box');
  admin = await orgMember(h, owner.orgId, 'brand_admin');
}, 240_000);
afterAll(async () => h?.close());
beforeEach(() => h.rebuild());

describe('campaign builder: every field of all 8 steps round-trips (criterion 4)', () => {
  it('the step map covers exactly the contract fields and the eight builder steps', () => {
    expect(Object.keys(STEP_FIELDS)).toEqual([...BUILDER_STEPS]);
    expect(Object.values(STEP_FIELDS).flat().sort()).toEqual(
      Object.keys(campaignDraftPatchSchema.shape).sort(),
    );
    expect(Object.keys(REQUIREMENTS).sort()).toEqual(
      Object.keys(campaignDraftPatchSchema.shape.requirements.unwrap().shape).sort(),
    );
    const patches = stepPatches({
      brandId: 'b',
      categoryId: 'c',
      thumbnailFileId: 't',
      coverFileId: 'f',
    });
    for (const step of BUILDER_STEPS) {
      expect(Object.keys(patches[step]).sort(), step).toEqual([...STEP_FIELDS[step]].sort());
    }
  });

  it('saves each step with If-Match, then PostgreSQL and GET return every value exactly; step 8 records the acceptances', async () => {
    const r = await refs();
    const patches = stepPatches(r);
    const expected = expectedValues(r);
    const draft = await createDraft('Builder persistence draft');
    let version = draft.version;
    for (const step of BUILDER_STEPS) {
      if (step === 'review') continue;
      const res = await owner.client.patch(`${CAMPAIGNS}/${draft.id}`, patches[step], {
        'If-Match': String(version),
      });
      expect(res.status, `${step}: ${JSON.stringify(res.body)}`).toBe(200);
      version += 1;
      expect(res.headers.etag).toBe(`"${version}"`);
      expect(res.body.data.version).toBe(version);
      const status = (res.body.data.builder as { step: string; complete: boolean }[]).find(
        (s) => s.step === step,
      );
      expect(status?.complete, step).toBe(true);
    }

    // PostgreSQL (campaigns, campaign_requirements, campaign_platforms).
    const db = await fromDb(draft.id);
    expect(db.values).toEqual(expected);
    expect(db.row.requestedRewardBudgetMinor).toBe(9_223_372_036_854_775_807n);
    expect(db.row).toMatchObject({
      status: 'DRAFT',
      version,
      organizationId: owner.orgId,
      createdById: owner.userId,
      currency: 'INR',
    });
    const [raw] = await h.db.$queryRaw<{ budget: string; cap: string; rate: string }[]>`
      SELECT requested_reward_budget_minor::text AS budget,
             reward_rules->>'perCreatorCapMinor' AS cap,
             jsonb_typeof(reward_rules->'ratePerThousandViewsMinor') AS rate
        FROM campaigns WHERE id = ${draft.id}::uuid`;
    expect(raw).toEqual({ budget: BUDGET, cap: '9007199254740993', rate: 'string' });
    const [cat] = await h.db.$queryRaw<{ slug: string }[]>`
      SELECT c.slug FROM campaign_categories c JOIN campaigns k ON k.category_id = c.id
       WHERE k.id = ${draft.id}::uuid`;
    expect(cat?.slug).toMatch(/^food-/);

    // GET (the builder resumes from the server, not from client state).
    const api = await fromApi(owner.client, draft.id);
    expect(api.values).toEqual(expected);
    expect(api.data.version).toBe(version);
    expect(api.data.brand).toMatchObject({
      id: r.brandId,
      name: expect.stringMatching(/^Masala Box Kitchen/),
    });
    // Another member's session reads the identical draft.
    const other = await fromApi(admin.client, draft.id);
    expect(other.values).toEqual(expected);
    const { viewer: _v1, ...ownView } = api.data;
    const { viewer: _v2, ...adminView } = other.data;
    expect(adminView).toEqual(ownView);

    const steps = await owner.client.get(`${CAMPAIGNS}/${draft.id}/builder-status`).expect(200);
    expect(steps.body.data.complete).toBe(true);
    expect(steps.body.data.steps.map((s: { step: string }) => s.step)).toEqual([...BUILDER_STEPS]);

    // Step 8 (review): the three acceptances are recorded at submit.
    const sub = await owner.client.post(`${CAMPAIGNS}/${draft.id}/submit-for-review`, {
      expectedVersion: version,
      acceptContentRights: true,
      acceptCampaignPolicy: true,
      acceptCommercialTerms: true,
    });
    expect(sub.status, JSON.stringify(sub.body)).toBe(200);
    const acceptances = await h.db.legalAcceptance.findMany({
      where: { campaignId: draft.id },
      orderBy: { documentKey: 'asc' },
    });
    expect(acceptances.map((a) => a.documentKey)).toEqual([
      'campaign_policy',
      'commercial_terms',
      'content_rights',
    ]);
    for (const a of acceptances) {
      expect(a).toMatchObject({
        userId: owner.userId,
        organizationId: owner.orgId,
        context: 'campaign_submit',
      });
      expect(a.documentVersion).toBeTruthy();
    }
    const after = await fromDb(draft.id);
    expect(after.row.status).toBe('PENDING_REVIEW');
    expect(after.row.submittedForReviewAt).not.toBeNull();
    expect(after.values).toEqual(expected);
  });

  it('persists the settings of every reward model, and clearing every nullable field stores NULL', async () => {
    const r = await refs();
    const patches = stepPatches(r);
    const draft = await createDraft('Builder clearing draft');
    const all = Object.assign({}, ...BUILDER_STEPS.map((s) => patches[s])) as CampaignDraftPatch;
    let res = await owner.client.patch(`${CAMPAIGNS}/${draft.id}`, all, { 'If-Match': '1' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await fromDb(draft.id)).values).toEqual(expectedValues(r));
    let version = res.body.data.version as number;

    for (const model of ['FIXED_PER_POST', 'RETAINER', 'REWARD_POOL', 'CPM'] as const) {
      res = await owner.client.patch(
        `${CAMPAIGNS}/${draft.id}`,
        { rewardModel: model, rewardRules: RULES[model] },
        { 'If-Match': String(version) },
      );
      expect(res.status, `${model}: ${JSON.stringify(res.body)}`).toBe(200);
      version = res.body.data.version;
      const db = await fromDb(draft.id);
      expect(db.row.rewardModel, model).toBe(model);
      expect(db.row.rewardRules, model).toEqual(RULES[model]);
      const api = await fromApi(owner.client, draft.id);
      expect(api.values.rewardRules, model).toEqual(RULES[model]);
    }

    const cleared: CampaignDraftPatch = {
      brandId: null,
      categoryId: null,
      shortDescription: null,
      description: null,
      objective: null,
      thumbnailFileId: null,
      coverFileId: null,
      contentType: null,
      customFormatNote: null,
      rewardModel: null,
      platforms: [],
      requirements: CLEARED_REQUIREMENTS,
      requestedRewardBudgetMinor: null,
      startsAt: null,
      endsAt: null,
      submissionDeadlineAt: null,
      reviewDeadlineAt: null,
      trackingPeriodDays: null,
      settlementIntervalDays: null,
      holdDurationDays: null,
      visibility: 'PUBLIC',
      applicationQuestions: [],
      maxCreators: null,
    };
    res = await owner.client.patch(`${CAMPAIGNS}/${draft.id}`, cleared, {
      'If-Match': String(version),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const expectedCleared = {
      ...cleared,
      title: patches.basics.title,
      rewardRules: {}, // switching the model away drops its settings (BR-202)
    };
    const db = await fromDb(draft.id);
    expect(db.values).toEqual(expectedCleared);
    expect(db.row.requestedRewardBudgetMinor).toBeNull();
    expect(await h.db.campaignPlatform.count({ where: { campaignId: draft.id } })).toBe(0);
    expect((await fromApi(owner.client, draft.id)).values).toEqual(expectedCleared);
  });

  // Fixed: test clusters are created with initdb --encoding=UTF8 (they were WIN1252 on Windows,
  // where any non-Latin-1 builder text made PATCH /campaigns/:id fail with 500).
  it('round-trips Indian-language builder text exactly (UTF-8 database)', async () => {
    const enc = await h.db.$queryRaw<
      { enc: string }[]
    >`SELECT current_setting('server_encoding') AS enc`;
    expect(enc[0]?.enc).toBe('UTF8');
    const created = await owner.client
      .post(CAMPAIGNS, { organizationId: owner.orgId, title: 'दिवाली हाइलाइट्स' }, idem())
      .expect(201);
    const text = {
      title: 'दिवाली हाइलाइट्स — தமிழ் ক্লিপ',
      shortDescription: 'हिंदी, தமிழ், বাংলা और తెలుగు में छोटे क्लिप',
      description: 'ब्रांड का संदेश: “हर घर में रोशनी” ✨ ₹ चिह्न सहित।',
      objective: 'नए दर्शकों तक पहुँचना',
    };
    const res = await owner.client.patch(`${CAMPAIGNS}/${created.body.data.id}`, text, {
      'If-Match': String(created.body.data.version),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const row = await h.db.campaign.findUniqueOrThrow({ where: { id: created.body.data.id } });
    expect({
      title: row.title,
      shortDescription: row.shortDescription,
      description: row.description,
      objective: row.objective,
    }).toEqual(text);
    const read = await owner.client.get(`${CAMPAIGNS}/${created.body.data.id}`).expect(200);
    expect(read.body.data).toMatchObject(text);
    // The slug base keeps only ASCII letters and digits; a non-Latin title still gets a valid slug.
    expect(row.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});

describe('creator-side records are read back from PostgreSQL (criterion 4)', () => {
  let fan: Actor;
  beforeAll(async () => {
    fan = await creator(h);
    await connect(h, fan.userId, 'YOUTUBE');
  });

  const ANSWERS = ['Hindi and English', 'https://example.com/best-reel'];
  const application = (extra: object = {}) => ({
    message: 'I make recipe reels every week for a food audience.',
    portfolioUrls: ['https://example.com/reels', 'https://example.com/shorts'],
    relevantPlatform: 'YOUTUBE',
    experience: 'Three years of food content',
    answers: ANSWERS,
    ...extra,
  });
  const appCampaign = () =>
    makeCampaign(h, owner, { visibility: 'APPLICATION_ONLY', applicationQuestions: QUESTIONS });
  const apply = async (campaignId: string) => {
    const res = await fan.client.post(
      `${CAMPAIGNS}/${campaignId}/applications`,
      application(),
      idem(),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.data.id as string;
  };

  it('applications: create, accept (membership), decline and withdraw are stored', async () => {
    const c1 = await appCampaign();
    const id = await apply(c1.id);
    const row = await h.db.campaignApplication.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({
      campaignId: c1.id,
      creatorId: fan.userId,
      message: application().message,
      portfolioUrls: application().portfolioUrls,
      relevantPlatform: 'YOUTUBE',
      experience: 'Three years of food content',
      status: 'PENDING',
      version: 1,
      decidedById: null,
      declineReason: null,
    });
    expect(row.answers).toEqual([
      { question: QUESTIONS[0], answer: ANSWERS[0] },
      { question: QUESTIONS[1], answer: ANSWERS[1] },
    ]);

    await owner.client.post(`${API}/applications/${id}/accept`, { expectedVersion: 1 }).expect(200);
    const accepted = await h.db.campaignApplication.findUniqueOrThrow({ where: { id } });
    expect(accepted).toMatchObject({ status: 'ACCEPTED', decidedById: owner.userId, version: 2 });
    expect(accepted.decidedAt).not.toBeNull();
    const member = await h.db.campaignMember.findUniqueOrThrow({
      where: { campaignId_creatorId: { campaignId: c1.id, creatorId: fan.userId } },
    });
    expect(member).toMatchObject({
      status: 'ACTIVE',
      joinedVia: 'APPLICATION',
      applicationId: id,
      acceptedRuleVersionId: c1.activeRuleVersionId,
      leftAt: null,
    });
    expect(member.joinCheck).toMatchObject({ platformConnection: { source: 'sandbox' } });

    const c2 = await appCampaign();
    const declinedId = await apply(c2.id);
    await owner.client
      .post(`${API}/applications/${declinedId}/decline`, {
        expectedVersion: 1,
        reason: 'Looking for Tamil creators this round',
      })
      .expect(200);
    expect(
      await h.db.campaignApplication.findUniqueOrThrow({ where: { id: declinedId } }),
    ).toMatchObject({
      status: 'DECLINED',
      declineReason: 'Looking for Tamil creators this round',
      decidedById: owner.userId,
    });
    expect(
      await h.db.campaignMember.count({ where: { campaignId: c2.id, creatorId: fan.userId } }),
    ).toBe(0);

    const c3 = await appCampaign();
    const withdrawnId = await apply(c3.id);
    await fan.client
      .post(`${API}/applications/${withdrawnId}/withdraw`, { expectedVersion: 1 })
      .expect(200);
    expect(
      await h.db.campaignApplication.findUniqueOrThrow({ where: { id: withdrawnId } }),
    ).toMatchObject({ status: 'WITHDRAWN', version: 2 });
  });

  it('memberships and bookmarks: join, leave, bookmark and unbookmark are stored', async () => {
    const open = await makeCampaign(h, owner, { status: 'ACTIVE', visibility: 'PUBLIC' });
    const joined = await fan.client.post(`${CAMPAIGNS}/${open.id}/join`, {});
    expect(joined.status, JSON.stringify(joined.body)).toBe(201);
    const key = { campaignId_creatorId: { campaignId: open.id, creatorId: fan.userId } };
    expect(await h.db.campaignMember.findUniqueOrThrow({ where: key })).toMatchObject({
      id: joined.body.data.id,
      status: 'ACTIVE',
      joinedVia: 'OPEN_JOIN',
      acceptedRuleVersionId: open.activeRuleVersionId,
    });
    await fan.client
      .post(`${CAMPAIGNS}/${open.id}/leave`, { reason: 'Too busy this month' })
      .expect(200);
    const left = await h.db.campaignMember.findUniqueOrThrow({ where: key });
    expect(left).toMatchObject({ status: 'LEFT', version: 2 });
    expect(left.leftAt).not.toBeNull();

    const bookmark = { creatorId_campaignId: { creatorId: fan.userId, campaignId: open.id } };
    await fan.client.post(`${API}/creators/me/bookmarks/${open.id}`, {}).expect(201);
    expect(await h.db.campaignBookmark.findUnique({ where: bookmark })).not.toBeNull();
    await fan.client.post(`${API}/creators/me/bookmarks/${open.id}`, {}).expect(200);
    expect(await h.db.campaignBookmark.count({ where: { creatorId: fan.userId } })).toBe(1);
    await fan.client.del(`${API}/creators/me/bookmarks/${open.id}`).expect(204);
    expect(await h.db.campaignBookmark.findUnique({ where: bookmark })).toBeNull();
  });

  it('support tickets: create, reply and close are stored with their messages', async () => {
    const open = await makeCampaign(h, owner, { status: 'ACTIVE' });
    const created = await fan.client.post(
      `${API}/support/tickets`,
      {
        category: 'CAMPAIGN',
        subject: 'When are rewards calculated?',
        body: 'I joined last week and want to know the timeline.',
        campaignId: open.id,
      },
      idem(),
    );
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const id = created.body.data.id as string;
    expect(await h.db.supportTicket.findUniqueOrThrow({ where: { id } })).toMatchObject({
      requesterId: fan.userId,
      category: 'CAMPAIGN',
      subject: 'When are rewards calculated?',
      campaignId: open.id,
      status: 'OPEN',
      version: 1,
    });
    await fan.client
      .post(`${API}/support/tickets/${id}/messages`, { body: 'Adding my channel link.' })
      .expect(201);
    const messages = await h.db.supportMessage.findMany({
      where: { ticketId: id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    expect(messages.map((m) => [m.authorId, m.body, m.isInternal])).toEqual([
      [fan.userId, 'I joined last week and want to know the timeline.', false],
      [fan.userId, 'Adding my channel link.', false],
    ]);
    await fan.client.post(`${API}/support/tickets/${id}/close`, {}).expect(200);
    const closed = await h.db.supportTicket.findUniqueOrThrow({ where: { id } });
    expect(closed).toMatchObject({ status: 'CLOSED', version: 3 });
    expect(closed.resolvedAt).not.toBeNull();
  });

  it('notification state and preferences are stored per user and type', async () => {
    const n = await h.db.notification.findFirstOrThrow({
      where: { userId: fan.userId, type: 'application_accepted' },
    });
    await fan.client.post(`${API}/notifications/${n.id}/read`, {}).expect(200);
    expect(
      (await h.db.notification.findUniqueOrThrow({ where: { id: n.id } })).readAt,
    ).not.toBeNull();
    await fan.client.del(`${API}/notifications/${n.id}`).expect(204);
    expect(
      (await h.db.notification.findUniqueOrThrow({ where: { id: n.id } })).deletedAt,
    ).not.toBeNull();

    await fan.client
      .patch(`${API}/notification-preferences`, {
        preferences: [
          { type: 'campaign_paused', inApp: false },
          { type: 'application_accepted', email: false },
        ],
      })
      .expect(200);
    const prefs = async () =>
      (
        await h.db.notificationPreference.findMany({
          where: { userId: fan.userId },
          orderBy: { type: 'asc' },
        })
      ).map((p) => [p.type, p.inApp, p.email]);
    expect(await prefs()).toEqual([
      ['application_accepted', true, false],
      ['campaign_paused', false, true],
    ]);
    // A later partial change merges into the stored row.
    await fan.client
      .patch(`${API}/notification-preferences`, {
        preferences: [{ type: 'campaign_paused', email: false }],
      })
      .expect(200);
    expect(await prefs()).toEqual([
      ['application_accepted', true, false],
      ['campaign_paused', false, false],
    ]);
    const res = await fan.client.get(`${API}/notification-preferences`).expect(200);
    expect(
      res.body.data.preferences.find((p: { type: string }) => p.type === 'campaign_paused'),
    ).toMatchObject({ type: 'campaign_paused', inApp: false, email: false });
  });
});
