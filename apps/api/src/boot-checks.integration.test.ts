/**
 * Phase 2 acceptance criterion 22: production boot fails when simulated rows exist.
 * Real PostgreSQL via the shared harness.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertNoSandboxDataInProduction } from './lib/boot-checks';
import { setupApi, type ApiHarness } from './test-helpers';
import { brand, creator, makeCampaign } from './modules/marketplace/testing';

let h: ApiHarness;
beforeAll(async () => {
  h = await setupApi();
}, 180_000);
afterAll(async () => h?.close());

describe('production boot check for simulated data (criterion 22)', () => {
  it('passes on a clean database and in non-production environments', async () => {
    await expect(
      assertNoSandboxDataInProduction(h.db, { APP_ENV: 'production' }),
    ).resolves.toBeUndefined();
    const fan = await creator(h);
    await h.db.sandboxPlatformConnection.create({
      data: { creatorId: fan.userId, platform: 'YOUTUBE', appEnv: 'test' },
    });
    for (const APP_ENV of ['local', 'test', 'staging'] as const) {
      await expect(assertNoSandboxDataInProduction(h.db, { APP_ENV })).resolves.toBeUndefined();
    }
  });

  it('refuses to start in production when any simulated row exists', async () => {
    await expect(assertNoSandboxDataInProduction(h.db, { APP_ENV: 'production' })).rejects.toThrow(
      /sandbox_platform_connections=1/,
    );
    await h.db.sandboxPlatformConnection.deleteMany({});
    const owner = await brand(h, 'Boot Check Brand');
    const c = await makeCampaign(h, owner, { status: 'APPROVED' });
    await h.db.sandboxFundingRecord.create({
      data: {
        campaignId: c.id,
        simulatedRewardBudgetMinor: 100000n,
        appEnv: 'staging',
        createdById: owner.userId,
      },
    });
    await expect(assertNoSandboxDataInProduction(h.db, { APP_ENV: 'production' })).rejects.toThrow(
      /sandbox_funding_records=1/,
    );
  });
});
