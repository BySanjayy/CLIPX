import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { PASSWORD, uniqueEmail, verifiedUser } from './helpers';

/**
 * Phase 2 acceptance criterion 2 (brand journey) and 5 (analyst cannot change budgets).
 * Needs the API started with ADMIN_APPROVALS_ENABLED=true and SANDBOX_FUNDING_ENABLED=true;
 * the `sandbox.funding` flag is switched on below. Runs without the worker, so a published
 * campaign stays SCHEDULED (the scheduling job would activate it).
 */

const SIMULATED_LABEL = 'Simulated — test only, no money moved';

async function sql(text: string, params: unknown[] = []) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return await client.query(text, params);
  } finally {
    await client.end();
  }
}

async function grantPlatformRole(email: string, role: string) {
  const r = await sql(
    `INSERT INTO user_roles (id, user_id, role_id)
     SELECT gen_random_uuid(), u.id, r.id FROM users u, roles r WHERE u.email = $1 AND r.key = $2`,
    [email, role],
  );
  if (r.rowCount !== 1) throw new Error(`could not grant ${role} to ${email}`);
}

async function addOrgMember(orgId: string, email: string, role: string) {
  const r = await sql(
    `INSERT INTO organization_members (id, organization_id, user_id, role_id, updated_at)
     SELECT gen_random_uuid(), $1, u.id, r.id, now() FROM users u, roles r
     WHERE u.email = $2 AND r.key = $3`,
    [orgId, email, role],
  );
  if (r.rowCount !== 1) throw new Error(`could not add ${email} as ${role}`);
}

async function enableFlag(key: string) {
  await sql(
    `INSERT INTO feature_flags (key, description, enabled, updated_at) VALUES ($1, $1, true, now())
     ON CONFLICT (key) DO UPDATE SET enabled = true, updated_at = now()`,
    [key],
  );
}

async function login(page: Page, email: string, next: string) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL((u) => u.pathname === next.split('?')[0]);
}

/** datetime-local value in IST, `days` from now (whole hour). */
function istInput(days: number): string {
  const t = new Date(Date.now() + days * 86_400_000 + 330 * 60_000);
  t.setUTCMinutes(0, 0, 0);
  return t.toISOString().slice(0, 16);
}

test('brand builds a campaign in eight steps, admin approves, brand funds (simulated) and publishes', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const ownerEmail = uniqueEmail('cb-owner');
  const adminEmail = uniqueEmail('cb-admin');
  await verifiedUser(ownerEmail, { intent: 'brand', organizationName: 'E2E Builder Co' });
  await verifiedUser(adminEmail);
  await grantPlatformRole(adminEmail, 'platform_admin');
  await enableFlag('sandbox.funding');

  const brandContext = await browser.newContext();
  const page = await brandContext.newPage();
  const autosave = page.locator('#autosave-status');
  const saved = () => expect(autosave).toHaveText('All changes saved', { timeout: 15_000 });
  let campaignId = '';
  /** Make edits, then wait for the debounced PATCH (If-Match) and the "saved" live region. */
  const edit = async (fill: () => Promise<void>) => {
    const patch = page.waitForResponse(
      (r) =>
        r.request().method() === 'PATCH' && r.url().endsWith(`/api/v1/campaigns/${campaignId}`),
    );
    await fill();
    expect((await patch).status()).toBe(200);
    await saved();
  };
  const nextStep = async () => {
    await page.getByRole('button', { name: 'Next step' }).click();
    await saved();
  };

  // ── Create the draft ──
  await login(page, ownerEmail, '/brand/campaigns/new');
  await page.getByLabel('Campaign title').fill('E2E Monsoon Clips');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/brand\/campaigns\/[0-9a-f-]{36}\/edit/);
  campaignId = /campaigns\/([0-9a-f-]{36})\/edit/.exec(page.url())![1]!;
  await expect(page.getByRole('heading', { name: /Basic information/ })).toBeVisible();

  // ── Step 1: basic information ──
  await edit(async () => {
    await page
      .getByLabel('Short description')
      .fill('Cut 30-second clips from our monsoon recipes.');
    await page
      .getByLabel('Full description')
      .fill('Use the long-form recipe videos in the files section. Keep our logo visible.');
    await page.getByLabel('Campaign objective').fill('Awareness for the monsoon menu.');
  });
  await nextStep();

  // ── Step 2: content type ──
  await edit(() => page.getByRole('radio', { name: 'Clipping' }).check());
  await nextStep();

  // ── Step 3: reward model (model-specific fields only) ──
  await edit(async () => {
    await page.getByRole('radio', { name: 'CPM (per 1,000 views)' }).check();
    await expect(page.getByLabel('Amount per approved post (₹)', { exact: true })).toHaveCount(0);
    await page.getByLabel('Rate per 1,000 views (₹)', { exact: true }).fill('250');
    await page.getByLabel('Maximum per submission (₹)', { exact: true }).fill('5000');
    await page.getByLabel('Per-creator cap (₹)', { exact: true }).fill('20000');
    await page.getByLabel('Minimum eligible views', { exact: true }).fill('1000');
  });
  await nextStep();

  // ── Step 4: requirements (only YouTube and Instagram are available) ──
  await expect(page.getByRole('checkbox', { name: /TikTok/ })).toBeDisabled();
  await edit(async () => {
    await page.getByRole('checkbox', { name: 'YouTube' }).check();
    await page.getByRole('checkbox', { name: 'Instagram' }).check();
    await page.getByLabel('Minimum video duration (seconds)').fill('15');
    await page.getByLabel('Maximum video duration (seconds)').fill('60');
    await page.getByLabel('Required hashtags').fill('monsoonmenu, ad');
    await page.getByLabel('Languages').fill('Hindi, English');
    await page.getByLabel('Eligible countries').fill('IN');
    await page.getByLabel('Content rights').fill('The brand may repost clips on its own channels.');
  });
  await nextStep();

  // ── Step 5: budget; fees and taxes are never invented (D-028) ──
  await edit(() => page.getByLabel('Reward budget (₹)').fill('50000'));
  const pricing = page.getByRole('region', { name: 'Pricing estimate' });
  await expect(pricing.getByText('₹50,000.00')).toBeVisible();
  await expect(pricing.getByText('Not configured yet', { exact: true })).toHaveCount(4);
  await nextStep();

  // ── Step 6: schedule (IST) ──
  const startsAt = istInput(1);
  await edit(async () => {
    await page.getByLabel('Start date and time (IST)').fill(startsAt);
    await page.getByLabel('End date and time (IST)').fill(istInput(30));
    await page.getByLabel('Submission deadline (IST)').fill(istInput(20));
  });
  await nextStep();

  // ── Step 7: visibility with an application question ──
  await edit(async () => {
    await page.getByRole('radio', { name: 'Application only' }).check();
    await page.getByRole('button', { name: 'Add question' }).click();
    await page.getByLabel('Question 1').fill('Share a link to a recent clip you made.');
  });

  // ── Autosave persisted: reload and read the draft back ──
  await page.reload();
  await expect(page.getByLabel('Question 1')).toHaveValue(
    'Share a link to a recent clip you made.',
  );
  await page.goto(`/brand/campaigns/${campaignId}/edit?step=reward_model`);
  await expect(page.getByRole('radio', { name: 'CPM (per 1,000 views)' })).toBeChecked();
  await expect(page.getByLabel('Rate per 1,000 views')).toHaveValue('250');
  await page.goto(`/brand/campaigns/${campaignId}/edit?step=schedule`);
  await expect(page.getByLabel('Start date and time (IST)')).toHaveValue(startsAt);
  await page.goto(`/brand/campaigns/${campaignId}/edit?step=basics`);
  await expect(page.getByLabel('Short description')).toHaveValue(
    'Cut 30-second clips from our monsoon recipes.',
  );

  // ── Step 8: review, acceptances, submit ──
  await page.goto(`/brand/campaigns/${campaignId}/edit?step=review`);
  await expect(page.getByText('8 of 8 steps complete')).toBeVisible();
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await expect(page.getByText('Tick all three confirmations')).toBeVisible();
  await page.getByRole('checkbox', { name: /hold the rights/ }).check();
  await page.getByRole('checkbox', { name: /campaign policy/ }).check();
  await page.getByRole('checkbox', { name: /commercial terms/ }).check();
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await expect(page).toHaveURL(new RegExp(`/brand/campaigns/${campaignId}$`));
  await expect(page.getByText(/Status:\s*In review/).first()).toBeVisible();

  // ── Admin: re-authenticates and approves ──
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await login(admin, adminEmail, '/admin/campaigns');
  await expect(admin.getByRole('heading', { name: 'Campaign review' })).toBeVisible();
  // The queue is oldest first, so on a reused database this draft may be on a later page.
  await admin.goto(`/admin/campaigns/${campaignId}`);
  await expect(admin.getByRole('heading', { name: 'E2E Monsoon Clips' })).toBeVisible();
  await admin.getByRole('button', { name: 'Approve' }).click();
  // Every admin decision needs a reason (MS §38, D-035); for approve it is the brand's review note.
  const approveDialog = admin.getByRole('dialog', { name: 'Approve this campaign?' });
  await approveDialog.getByLabel(/Review note/).fill('Brief, rights and reward rules checked.');
  await approveDialog.getByRole('button', { name: 'Approve' }).click();
  const reauth = admin.getByRole('dialog', { name: 'Confirm your password' });
  await expect(reauth).toBeVisible();
  await reauth.getByLabel('Password').fill(PASSWORD);
  await reauth.getByRole('button', { name: 'Confirm and continue' }).click();
  // Not funded yet, so approval moves straight on to "funding required" (C4).
  await expect(admin.getByText(/Status:\s*Funding required/).first()).toBeVisible();
  await adminContext.close();

  // ── Brand: simulated funding (always labelled), then publish ──
  await page.reload();
  await expect(page.getByText(/Status:\s*Funding required/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled();
  await page.getByRole('button', { name: 'Record simulated funding (test environment)' }).click();
  await expect(page.getByText(SIMULATED_LABEL).first()).toBeVisible();
  await expect(page.getByText('₹50,000.00').first()).toBeVisible();
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText(/Status:\s*Scheduled/).first()).toBeVisible();
  await brandContext.close();
});

test('an analyst sees the reward budget read only', async ({ page }) => {
  const ownerEmail = uniqueEmail('cb-owner2');
  const analystEmail = uniqueEmail('cb-analyst');
  const owner = await verifiedUser(ownerEmail, {
    intent: 'brand',
    organizationName: 'E2E Read Only Co',
  });
  const orgs = await (await owner.get('/organizations')).json();
  const orgId = orgs.data[0].id as string;
  const created = await owner.post(
    '/campaigns',
    { organizationId: orgId, title: 'E2E Analyst View' },
    { 'Idempotency-Key': `e2e-analyst-${Date.now()}` },
  );
  expect(created.status()).toBe(201);
  const campaign = (await created.json()).data as { id: string; version: number };
  const csrf = (await (await owner.get('/auth/csrf')).json()).data.csrfToken as string;
  const patched = await owner.ctx.patch(`/api/v1/campaigns/${campaign.id}`, {
    data: { requestedRewardBudgetMinor: '5000000' },
    headers: { 'X-CSRF-Token': csrf, 'If-Match': `"${campaign.version}"` },
  });
  expect(patched.status()).toBe(200);

  const analyst = await verifiedUser(analystEmail);
  await addOrgMember(orgId, analystEmail, 'brand_analyst');
  expect((await analyst.post('/me/workspaces/switch', { organizationId: orgId })).status()).toBe(
    200,
  );

  await login(page, analystEmail, `/brand/campaigns/${campaign.id}/edit?step=budget`);
  const budget = page.getByLabel('Reward budget (₹)');
  await expect(budget).toHaveValue('50000');
  await expect(budget).not.toBeEditable();
  await expect(
    page.getByText('Your role can view the reward budget but not change it'),
  ).toBeVisible();
  await expect(
    page.getByText('Your role can view this campaign but cannot edit it.'),
  ).toBeVisible();
  // No lifecycle or funding actions for an analyst on the overview either.
  await page.goto(`/brand/campaigns/${campaign.id}`);
  await expect(page.getByRole('heading', { name: 'E2E Analyst View' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Duplicate' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'View in builder' })).toBeVisible();
});
