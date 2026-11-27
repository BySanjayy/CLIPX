import { randomBytes } from 'node:crypto';
import { pino } from 'pino';
import { hashPassword } from '@clipx/auth';
import type { ServerEnv } from '@clipx/config';
import { FEATURE_FLAGS } from '@clipx/config/flags';
import { campaignDraftPatchSchema, type CampaignDraftPatch } from '@clipx/contracts';
import type { PrismaClient } from '@clipx/database';
import type { AppContext } from '../../context';
import { parse } from '../../lib/http';
import { effectiveOrgAccess } from '../../lib/org-access';
import * as svc from './service';

/**
 * Local/test dev seed (PHASE2_SCOPE_PROPOSAL §2 item 4, D-022). Creates role test accounts,
 * a "[TEST]" brand and agency, and "[TEST]" campaigns moved through the real campaign service
 * (draft -> complete -> submit -> admin approve -> simulated funding -> publish), so they carry
 * real transitions, audit rows and rule versions. No member counts, views or other metrics
 * are created. Refuses production/staging and refuses unless simulated funding is enabled.
 */
export class DevSeedRefused extends Error {}

export function assertSeedAllowed(env: { APP_ENV: string; SANDBOX_FUNDING_ENABLED: boolean }) {
  if (env.APP_ENV === 'production' || env.APP_ENV === 'staging') {
    throw new DevSeedRefused(`The dev seed refuses to run when APP_ENV=${env.APP_ENV}.`);
  }
  if (!env.SANDBOX_FUNDING_ENABLED) {
    throw new DevSeedRefused(
      'The dev seed needs SANDBOX_FUNDING_ENABLED=true (simulated funding, never real money).',
    );
  }
}

export const DEV_SEED_ACCOUNTS = [
  { key: 'creator', email: 'dev-creator@clipx.test', name: '[TEST] Creator' },
  { key: 'brand_owner', email: 'dev-brand-owner@clipx.test', name: '[TEST] Brand Owner' },
  { key: 'brand_analyst', email: 'dev-brand-analyst@clipx.test', name: '[TEST] Brand Analyst' },
  {
    key: 'brand_moderator',
    email: 'dev-brand-moderator@clipx.test',
    name: '[TEST] Brand Moderator',
  },
  { key: 'agency_owner', email: 'dev-agency-owner@clipx.test', name: '[TEST] Agency Owner' },
  { key: 'platform_admin', email: 'dev-platform-admin@clipx.test', name: '[TEST] Platform Admin' },
] as const;

const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const TEST_NOTE =
  'Test campaign created by the local dev seed. Not a real brand offer; any funding shown is simulated.';

/** Builder inputs for the seeded campaigns (labelled test values, validated like the API). */
function campaignSpecs(brandId: string, categoryId: string | null) {
  return [
    {
      title: '[TEST] Podcast Highlight Clips',
      patch: {
        brandId,
        categoryId,
        shortDescription: 'Test: clip short highlights from a podcast episode.',
        description: TEST_NOTE,
        contentType: 'CLIPPING',
        rewardModel: 'CPM',
        rewardRules: { ratePerThousandViewsMinor: '5000', maximumPerSubmissionMinor: '200000' },
        platforms: ['YOUTUBE', 'INSTAGRAM'],
        requirements: { requiredHashtags: ['#ad'], minDurationSeconds: 15, maxDurationSeconds: 90 },
        requestedRewardBudgetMinor: '500000',
        endsAt: days(30),
        visibility: 'PUBLIC',
      },
    },
    {
      title: '[TEST] Snack Review UGC',
      patch: {
        brandId,
        categoryId,
        shortDescription: 'Test: record an honest review of a snack.',
        description: TEST_NOTE,
        contentType: 'UGC',
        rewardModel: 'FIXED_PER_POST',
        rewardRules: { amountPerPostMinor: '150000', maxPaidPostsPerCreator: 2 },
        platforms: ['INSTAGRAM'],
        requirements: { disclosureRequirements: 'Mark the post as a paid partnership.' },
        requestedRewardBudgetMinor: '1500000',
        endsAt: days(21),
        visibility: 'APPLICATION_ONLY',
        applicationQuestions: ['Share a link to one of your recent review videos.'],
      },
    },
    {
      title: '[TEST] Launch Sound Challenge',
      patch: {
        brandId,
        categoryId,
        shortDescription: 'Test: use the launch sound in a short video.',
        description: TEST_NOTE,
        contentType: 'SOUND_PROMOTION',
        rewardModel: 'REWARD_POOL',
        rewardRules: { winnerCount: 3, rankingBasis: 'Highest verified views after tracking ends' },
        platforms: ['YOUTUBE'],
        requestedRewardBudgetMinor: '900000',
        endsAt: days(14),
        visibility: 'PUBLIC',
      },
    },
  ];
}

export interface DevSeedResult {
  accounts: { role: string; email: string; password: string }[];
  organizationId: string;
  agencyOrganizationId: string;
  campaigns: { id: string; slug: string; status: string }[];
}

/** Returns null (and changes nothing) when the seed was already applied. */
export async function runDevSeed(env: ServerEnv, db: PrismaClient): Promise<DevSeedResult | null> {
  assertSeedAllowed(env);
  const ctx: AppContext = { env, db, logger: pino({ level: 'warn' }) };
  if (await db.user.findUnique({ where: { email: 'dev-brand-owner@clipx.test' } })) return null;

  // Simulated funding needs the runtime flag as well as the env gate (D-029).
  await db.featureFlag.upsert({
    where: { key: 'sandbox.funding' },
    create: {
      key: 'sandbox.funding',
      description: FEATURE_FLAGS['sandbox.funding'],
      enabled: true,
    },
    update: { enabled: true },
  });
  if (env.SANDBOX_PLATFORM_CONNECTIONS_ENABLED) {
    await db.featureFlag.upsert({
      where: { key: 'sandbox.platform_connections' },
      create: {
        key: 'sandbox.platform_connections',
        description: FEATURE_FLAGS['sandbox.platform_connections'],
        enabled: true,
      },
      update: { enabled: true },
    });
  }

  const roles = new Map(
    (await db.role.findMany({ select: { id: true, key: true } })).map((r) => [r.key, r.id]),
  );
  const roleId = (k: string) => {
    const id = roles.get(k);
    if (!id) throw new Error(`Role ${k} missing: run the database seed first.`);
    return id;
  };

  const accounts: DevSeedResult['accounts'] = [];
  const ids: Record<string, string> = {};
  for (const a of DEV_SEED_ACCOUNTS) {
    const password = randomBytes(18).toString('base64url');
    const user = await db.user.create({
      data: {
        email: a.email,
        displayName: a.name,
        passwordHash: await hashPassword(password),
        emailVerifiedAt: new Date(),
        profile: { create: {} },
        ...(a.key === 'creator' ? { creatorProfile: { create: {} } } : {}),
      },
    });
    if (a.key === 'creator' || a.key === 'platform_admin') {
      await db.userRole.create({ data: { userId: user.id, roleId: roleId(a.key) } });
    }
    ids[a.key] = user.id;
    accounts.push({ role: a.key, email: a.email, password });
  }

  const org = await db.organization.create({
    data: {
      type: 'brand',
      name: '[TEST] CLIPX Test Brand',
      slug: `test-clipx-brand-${randomBytes(3).toString('hex')}`,
      createdById: ids.brand_owner!,
      members: {
        create: [
          { userId: ids.brand_owner!, roleId: roleId('brand_owner') },
          { userId: ids.brand_analyst!, roleId: roleId('brand_analyst') },
          { userId: ids.brand_moderator!, roleId: roleId('brand_moderator') },
        ],
      },
    },
  });
  const agency = await db.organization.create({
    data: {
      type: 'agency',
      name: '[TEST] CLIPX Test Agency',
      slug: `test-clipx-agency-${randomBytes(3).toString('hex')}`,
      createdById: ids.agency_owner!,
      members: { create: [{ userId: ids.agency_owner!, roleId: roleId('agency_owner') }] },
    },
  });
  await db.agencyClient.create({
    data: {
      agencyOrgId: agency.id,
      clientOrgId: org.id,
      status: 'active',
      invitedById: ids.agency_owner!,
      acceptedById: ids.brand_owner!,
      acceptedAt: new Date(),
    },
  });
  for (const [userId, orgId] of [
    [ids.brand_owner!, org.id],
    [ids.brand_analyst!, org.id],
    [ids.brand_moderator!, org.id],
    [ids.agency_owner!, agency.id],
  ] as const) {
    await db.user.update({ where: { id: userId }, data: { activeOrganizationId: orgId } });
  }
  const brand = await db.organizationBrand.create({
    data: { organizationId: org.id, name: '[TEST] Snack Line', slug: 'test-snack-line' },
  });
  const category = await db.campaignCategory.findFirst({
    where: { slug: 'entertainment', isActive: true },
    select: { id: true },
  });

  // D-023: a simulated connection carries no account name, follower or view data.
  await db.sandboxPlatformConnection.create({
    data: { creatorId: ids.creator!, platform: 'YOUTUBE', appEnv: env.APP_ENV },
  });

  const owner: svc.Actor = { userId: ids.brand_owner!, req: null };
  const admin: svc.Actor = { userId: ids.platform_admin!, req: null };
  const access = await effectiveOrgAccess(ctx, owner.userId, org.id);
  if (!access) throw new Error('Owner access missing');
  const fresh = (id: string) => db.campaign.findUniqueOrThrow({ where: { id } });

  const campaigns: DevSeedResult['campaigns'] = [];
  for (const spec of campaignSpecs(brand.id, category?.id ?? null)) {
    const patch: CampaignDraftPatch = parse(campaignDraftPatchSchema, spec.patch);
    const draft = await db.$transaction((tx) => svc.createDraft(tx, owner, org.id, spec.title));
    const saved = await db.$transaction((tx) =>
      svc.saveDraft(tx, owner, access, draft, draft.version, patch),
    );
    await db.$transaction((tx) => svc.submitForReview(tx, owner, saved, saved.version));
    let c = await fresh(draft.id);
    await db.$transaction((tx) =>
      svc.adminDecision(ctx, tx, admin, c, 'approve', {
        expectedVersion: c.version,
        reason: 'Approved by the local dev seed',
      }),
    );
    c = await fresh(draft.id);
    await db.$transaction((tx) => svc.recordSandboxFunding(ctx, tx, owner, c));
    c = await fresh(draft.id);
    await db.$transaction((tx) =>
      svc.publishCampaign(ctx, tx, owner, c, { expectedVersion: c.version, mode: 'publish' }),
    );
    c = await fresh(draft.id);
    campaigns.push({ id: c.id, slug: c.slug, status: c.status });
  }

  await db.auditLog.create({
    data: {
      action: 'dev_seed.applied',
      entityType: 'system',
      actorType: 'system',
      organizationId: org.id,
      metadata: {
        appEnv: env.APP_ENV,
        users: Object.values(ids),
        campaigns: campaigns.map((x) => x.id),
        simulated: true,
      },
    },
  });
  return { accounts, organizationId: org.id, agencyOrganizationId: agency.id, campaigns };
}
