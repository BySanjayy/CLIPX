/**
 * Phase 2 acceptance criterion 31: every gated money-adjacent feature answers FEATURE_DISABLED
 * (referral rewards, paid placements and SMS are covered in their module tests; agency fee
 * tiers here). Real PostgreSQL via the shared harness.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupApi, type ApiHarness } from './test-helpers';

let h: ApiHarness;
beforeAll(async () => {
  h = await setupApi();
}, 180_000);
afterAll(async () => h?.close());

describe('agency fee tiers (REQ-44.02, FEATURE_GATED)', () => {
  it('answers FEATURE_DISABLED to agency members and 404 to outsiders', async () => {
    const agency = await h.registerVerifiedUser('fee-tiers-agency@example.com', {
      intent: 'agency',
      organizationName: 'Fee Tier Agency',
    });
    const id = (await agency.get('/api/v1/organizations').expect(200)).body.data[0].id as string;
    const res = await agency.get(`/api/v1/agencies/${id}/fee-tiers`).expect(403);
    expect(res.body.error.code).toBe('FEATURE_DISABLED');
    expect(res.body.error.details).toEqual({ flag: 'agency.fee_tiers' });
    const outsider = await h.registerVerifiedUser('fee-tiers-outsider@example.com');
    await outsider.get(`/api/v1/agencies/${id}/fee-tiers`).expect(404);
  });
});
