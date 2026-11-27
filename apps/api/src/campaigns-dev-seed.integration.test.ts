/** Dev seed (local/test only): refusals, real lifecycle, no fabricated data. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadServerEnv } from '@clipx/config';
import { assertSeedAllowed, runDevSeed, DevSeedRefused } from './modules/campaigns/dev-seed';
import { setupApi, type ApiHarness } from './test-helpers';

let h: ApiHarness;

beforeAll(async () => {
  h = await setupApi({ SANDBOX_FUNDING_ENABLED: 'true' });
}, 240_000);
afterAll(async () => h?.close());

describe('dev seed', () => {
  it('refuses production, staging and environments without simulated funding', () => {
    for (const APP_ENV of ['production', 'staging']) {
      expect(() => assertSeedAllowed({ APP_ENV, SANDBOX_FUNDING_ENABLED: true })).toThrow(
        DevSeedRefused,
      );
    }
    expect(() => assertSeedAllowed({ APP_ENV: 'local', SANDBOX_FUNDING_ENABLED: false })).toThrow(
      /SANDBOX_FUNDING_ENABLED/,
    );
    expect(() =>
      assertSeedAllowed({ APP_ENV: 'local', SANDBOX_FUNDING_ENABLED: true }),
    ).not.toThrow();
  });

  it('moves [TEST] campaigns through the real lifecycle and creates no metrics', async () => {
    const result = await runDevSeed(loadServerEnv(h.envSource), h.db);
    expect(result).not.toBeNull();
    expect(result!.accounts.map((a) => a.role)).toEqual([
      'creator',
      'brand_owner',
      'brand_analyst',
      'brand_moderator',
      'agency_owner',
      'platform_admin',
    ]);
    expect(new Set(result!.accounts.map((a) => a.password)).size).toBe(6);
    expect(result!.campaigns).toHaveLength(3);
    for (const c of result!.campaigns) {
      const row = await h.db.campaign.findUniqueOrThrow({
        where: { id: c.id },
        include: { ruleVersions: true, sandboxFunding: true, members: true },
      });
      expect(row.title.startsWith('[TEST]')).toBe(true);
      expect(row.status).toBe('SCHEDULED');
      expect(row.ruleVersions).toHaveLength(1);
      expect(row.activeRuleVersionId).toBe(row.ruleVersions[0]!.id);
      expect(row.sandboxFunding).toHaveLength(1);
      expect(row.sandboxFunding[0]!.isSimulated).toBe(true);
      expect(row.members).toHaveLength(0);
      const actions = (
        await h.db.auditLog.findMany({ where: { entityId: c.id }, select: { action: true } })
      ).map((a) => a.action);
      expect(actions).toEqual(
        expect.arrayContaining([
          'campaign.created',
          'campaign.draft_saved',
          'campaign.submitted_for_review',
          'campaign.approved',
          'campaign.funding_required',
          'campaign.sandbox_funding_recorded',
          'campaign.published',
        ]),
      );
      expect(await h.db.legalAcceptance.count({ where: { campaignId: c.id } })).toBe(3);
    }
    const creatorId = await h.userId('dev-creator@clipx.test');
    const connection = await h.db.sandboxPlatformConnection.findFirstOrThrow({
      where: { creatorId },
    });
    expect(connection).toMatchObject({ status: 'simulated_connected', isSimulated: true });
    // The printed password really works (Argon2id hash stored, email verified).
    const owner = result!.accounts.find((a) => a.role === 'brand_owner')!;
    const c = await h.client();
    await c
      .post('/api/v1/auth/login', { email: owner.email, password: owner.password })
      .expect(200);
    const detail = await c.get(`/api/v1/campaigns/${result!.campaigns[0]!.id}`).expect(200);
    expect(detail.body.data.budget.funding.simulated).toBe(true);
    // Second run changes nothing.
    expect(await runDevSeed(loadServerEnv(h.envSource), h.db)).toBeNull();
    expect(await h.db.campaign.count({ where: { title: { startsWith: '[TEST]' } } })).toBe(3);
  });
});
