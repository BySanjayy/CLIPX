import { expect, test } from '@playwright/test';
import pg from 'pg';
import { PASSWORD, uniqueEmail, useSession, verifiedUser } from './helpers';

/**
 * Phase 2 acceptance criteria 31 (gated features are hidden or clearly labelled unavailable in
 * the UI, and the API answers FEATURE_DISABLED) and 21 (gated notification types are shown
 * disabled and labelled "Not available yet"). Covers referral rewards, paid placements,
 * agency fee tiers, the SMS channel, 2FA / Google / phone sign-in.
 */
async function grantPlatformRole(email: string, role: string) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO user_roles (id, user_id, role_id)
       SELECT gen_random_uuid(), u.id, r.id FROM users u, roles r WHERE u.email = $1 AND r.key = $2`,
      [email, role],
    );
  } finally {
    await client.end();
  }
}

test('sign-in pages offer no 2FA, Google or phone sign-in', async ({ page }) => {
  for (const path of ['/login', '/register/creator', '/register/brand']) {
    await page.goto(path);
    await expect(page.getByRole('button', { name: /google/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /google/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /phone|sms|one-time code/i })).toHaveCount(0);
    await expect(page.getByLabel(/phone/i)).toHaveCount(0);
  }
});

test('creator: 2FA/Google/phone, referral rewards, SMS and gated notification types are labelled unavailable', async ({
  page,
}) => {
  const email = uniqueEmail('gated-creator');
  const c = await verifiedUser(email);

  // API: gated answers (criterion 31) for referral rewards, SMS and the gated notification type.
  const rewards = await c.get('/referrals/me/rewards');
  expect(rewards.status()).toBe(403);
  expect((await rewards.json()).error.code).toBe('FEATURE_DISABLED');
  const csrf = (await (await c.get('/auth/csrf')).json()).data.csrfToken as string;
  const sms = await c.ctx.patch('/api/v1/notification-preferences', {
    data: { preferences: [{ type: 'welcome', sms: true }] },
    headers: { 'X-CSRF-Token': csrf },
  });
  expect(sms.status()).toBe(403);
  expect((await sms.json()).error.code).toBe('FEATURE_DISABLED');
  const gatedType = await c.ctx.patch('/api/v1/notification-preferences', {
    data: { preferences: [{ type: 'campaign_recommendation', email: false }] },
    headers: { 'X-CSRF-Token': csrf },
  });
  expect(gatedType.status()).toBe(403);
  expect((await gatedType.json()).error).toMatchObject({
    code: 'FEATURE_DISABLED',
    details: { type: 'campaign_recommendation' },
  });

  // Security settings: 2FA, phone verification and Google sign-in are labelled unavailable.
  await useSession(page, c);
  await page.goto('/creator/settings/security');
  await expect(
    page.getByText(
      'Two-factor authentication, phone verification and Google sign-in are not available yet.',
    ),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /two-factor|2fa|authenticator/i })).toHaveCount(0);

  // Referral rewards: labelled, no reward action.
  await page.goto('/creator/referrals');
  await expect(page.getByRole('textbox', { name: 'Your referral link' })).toBeVisible();
  await expect(page.getByText(/Referral rewards are not available yet\./)).toBeVisible();
  await expect(page.getByRole('button', { name: /claim|redeem|reward/i })).toHaveCount(0);

  // Notifications: SMS is labelled and has no column or control.
  await page.goto('/creator/notifications');
  const prefs = page.getByRole('table', { name: 'Notification preferences' });
  await expect(prefs).toBeVisible();
  await expect(page.getByText('SMS is not available yet.', { exact: false })).toBeVisible();
  await expect(prefs.getByRole('columnheader')).toHaveText(['Type', 'In app', 'Email']);
  await expect(page.getByRole('switch', { name: /sms/i })).toHaveCount(0);

  // Gated notification type (criterion 21): shown disabled with "Not available yet".
  const gatedRow = prefs.getByRole('row').filter({ hasText: 'Campaign recommendation' });
  await expect(gatedRow.getByText('Not available yet')).toBeVisible();
  await expect(gatedRow.getByRole('switch')).toHaveCount(2);
  for (const s of await gatedRow.getByRole('switch').all()) {
    await expect(s).toBeDisabled();
    await expect(s).toHaveAttribute('aria-checked', 'false');
  }
  // Types with a producer stay available (campaign_ending: close-submissions).
  const ending = prefs.getByRole('row').filter({ hasText: 'Campaign ending' });
  await expect(ending.getByText('Not available yet')).toHaveCount(0);
  await expect(ending.getByRole('switch', { name: 'Campaign ending by email' })).toBeEnabled();
  await ending.getByRole('switch', { name: 'Campaign ending by email' }).click();
  await expect(ending.getByRole('switch', { name: 'Campaign ending by email' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await expect(prefs.getByText('Not available yet')).toHaveCount(1);
});

test('admin featured placements are never paid: no paid option, and the API refuses one', async ({
  page,
}) => {
  const email = uniqueEmail('gated-admin');
  const admin = await verifiedUser(email);
  await grantPlatformRole(email, 'platform_admin');
  await useSession(page, admin);
  await page.goto('/admin/featured');
  await expect(page.getByRole('heading', { level: 1, name: 'Featured placements' })).toBeVisible();
  await expect(
    page.getByText('Placements are chosen by the CLIPX team and are never paid.'),
  ).toBeVisible();
  for (const role of ['checkbox', 'switch', 'radio', 'spinbutton'] as const) {
    await expect(page.getByRole(role, { name: /paid|price|fee/i })).toHaveCount(0);
  }
  await expect(page.getByLabel(/paid|price|fee/i)).toHaveCount(0);

  // The API gate (criterion 31): after re-authentication, a paid placement is FEATURE_DISABLED
  // before the campaign is even looked up.
  expect((await admin.post('/auth/reauthenticate', { password: PASSWORD })).status()).toBe(200);
  const paid = await admin.post('/admin/featured-placements', {
    campaignId: '00000000-0000-4000-8000-000000000000',
    isPaid: true,
    // Required on every admin change (MS §38, D-035), so the body itself is valid.
    reason: 'E2E: a paid placement must be refused.',
  });
  expect(paid.status()).toBe(403);
  expect((await paid.json()).error.code).toBe('FEATURE_DISABLED');
});

test('agency fee tiers are labelled "Not available yet" and the API answers FEATURE_DISABLED', async ({
  page,
}) => {
  const email = uniqueEmail('gated-agency');
  const agency = await verifiedUser(email, {
    intent: 'agency',
    organizationName: 'E2E Gated Agency',
  });
  const agencyId = (await (await agency.get('/organizations')).json()).data[0].id as string;
  const tiers = await agency.get(`/agencies/${agencyId}/fee-tiers`);
  expect(tiers.status()).toBe(403);
  expect((await tiers.json()).error).toMatchObject({
    code: 'FEATURE_DISABLED',
    details: { flag: 'agency.fee_tiers' },
  });

  await useSession(page, agency);
  await page.goto('/agency/settings');
  const section = page.getByRole('region', { name: /Agency fee tiers/ });
  await expect(section).toBeVisible();
  await expect(section.getByText('Not available yet')).toBeVisible();
  await expect(section.getByRole('button')).toHaveCount(0);
  await expect(section.getByRole('textbox')).toHaveCount(0);
  // No fee-tier controls anywhere else in the agency workspace.
  for (const path of ['/agency/clients', '/agency/campaigns', '/agency/reports']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('button', { name: /fee tier/i })).toHaveCount(0);
    await expect(page.getByLabel(/fee tier/i)).toHaveCount(0);
  }
});
