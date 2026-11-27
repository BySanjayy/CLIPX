import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { PASSWORD, uniqueEmail, verifiedUser } from './helpers';

/**
 * Creator marketplace screens (Phase 2 workstreams a, c, d; acceptance criteria 1, 25, 26, 28,
 * 29, 30). Campaigns are seeded straight into PostgreSQL as ACTIVE (the brand builder is
 * covered elsewhere); each run uses unique titles so other rows never interfere.
 */

const tag = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function login(page: Page, email: string, next?: string) {
  await page.goto(next ? `/login?next=${encodeURIComponent(next)}` : '/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
}

/** A brand organization plus its owner's user id, created through the API. */
async function brandOwner() {
  const email = uniqueEmail('mkt-brand');
  const c = await verifiedUser(email, { intent: 'brand', organizationName: 'E2E Marketplace Co' });
  const orgs = await (await c.get('/organizations')).json();
  const me = await (await c.get('/me')).json();
  return { orgId: orgs.data[0].id as string, userId: me.data.id as string };
}

/** Inserts an ACTIVE campaign with platforms and a published rule version. */
async function seedActiveCampaign(opts: {
  title: string;
  visibility?: 'PUBLIC' | 'APPLICATION_ONLY';
  platforms?: ('YOUTUBE' | 'INSTAGRAM')[];
}) {
  const owner = await brandOwner();
  const visibility = opts.visibility ?? 'PUBLIC';
  const platforms = opts.platforms ?? ['YOUTUBE'];
  const slug = `e2e-${tag()}`;
  const rules = { ratePerThousandViewsMinor: '10000', minimumEligibleViews: 1000 };
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO campaigns (id, organization_id, title, slug, short_description, description,
         content_type, reward_model, reward_rules, requested_reward_budget_minor, visibility,
         status, starts_at, ends_at, application_questions, created_by_id, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, 'CLIPPING', 'CPM', $6::jsonb, 5000000, $7,
         'ACTIVE', now() - interval '1 day', now() + interval '30 days', $8, $9, now())
       RETURNING id`,
      [
        owner.orgId,
        opts.title,
        slug,
        'E2E test campaign: clip short highlights.',
        'Seeded by the creator marketplace e2e suite. Not a real offer.',
        JSON.stringify(rules),
        visibility,
        visibility === 'APPLICATION_ONLY' ? ['Which channel will you post on?'] : [],
        owner.userId,
      ],
    );
    const id = rows[0]!.id;
    for (const p of platforms) {
      await client.query('INSERT INTO campaign_platforms (campaign_id, platform) VALUES ($1, $2)', [
        id,
        p,
      ]);
    }
    const rv = await client.query<{ id: string }>(
      `INSERT INTO campaign_rule_versions (id, campaign_id, version_number, reward_model,
         content_type, visibility, snapshot, created_by_id)
       VALUES (gen_random_uuid(), $1, 1, 'CPM', 'CLIPPING', $2, $3::jsonb, $4) RETURNING id`,
      [
        id,
        visibility,
        JSON.stringify({ title: opts.title, rewardRules: rules, platforms }),
        owner.userId,
      ],
    );
    await client.query('UPDATE campaigns SET active_rule_version_id = $1 WHERE id = $2', [
      rv.rows[0]!.id,
      id,
    ]);
    await client.query('COMMIT');
    return { id, slug, title: opts.title };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    await client.end();
  }
}

async function expectNoSeriousAxe(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    results.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
}

const noHorizontalOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test('discover: filters persist in the URL across reload, and reset clears them', async ({
  page,
}) => {
  const t = tag();
  const campaign = await seedActiveCampaign({ title: `E2E Filter ${t}` });

  await page.goto('/discover');
  await expect(page.getByRole('heading', { level: 1, name: 'Discover campaigns' })).toBeVisible();

  await page.getByRole('searchbox', { name: 'Search campaigns' }).fill(t);
  await expect(page).toHaveURL(new RegExp(`search=${t}`));
  await page.getByLabel('Platform', { exact: true }).selectOption('YOUTUBE');
  await page.getByLabel('Sort by').selectOption('ending_soon');
  await expect(page).toHaveURL(/platform=YOUTUBE/);
  await expect(page).toHaveURL(/sort=ending_soon/);
  await expect(page.getByRole('link', { name: campaign.title })).toBeVisible();
  await expect(page.getByText(/^1 campaign$/)).toBeVisible();

  // Filters survive a reload because they live in the URL (criterion 26).
  await page.reload();
  await expect(page.getByRole('searchbox', { name: 'Search campaigns' })).toHaveValue(t);
  await expect(page.getByLabel('Platform', { exact: true })).toHaveValue('YOUTUBE');
  await expect(page.getByLabel('Sort by')).toHaveValue('ending_soon');
  await expect(page.getByRole('link', { name: campaign.title })).toBeVisible();

  // "Most rewarded" needs Phase 3 data: offered but disabled.
  await expect(page.locator('option[value="most_rewarded"]')).toBeDisabled();

  // No-results state offers a reset.
  await page.getByRole('searchbox', { name: 'Search campaigns' }).fill(`${t}-nothing-matches`);
  await expect(
    page.getByRole('heading', { name: 'No campaigns match these filters' }),
  ).toBeVisible();
  await expectNoSeriousAxe(page);

  await page.getByRole('button', { name: 'Reset filters' }).first().click();
  await expect(page).toHaveURL(/\/discover$/);
  await expect(page.getByRole('searchbox', { name: 'Search campaigns' })).toHaveValue('');
  await expect(page.getByLabel('Platform', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Sort by')).toHaveValue('newest');
});

test('discover: mobile filter drawer opens and closes at 375px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/discover');
  await expect(page.getByRole('heading', { level: 1, name: 'Discover campaigns' })).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBeLessThanOrEqual(0);

  const open = page.getByRole('button', { name: /^Filters/ });
  await open.click();
  const drawer = page.getByRole('dialog', { name: 'Filters' });
  await expect(drawer).toBeVisible();
  await drawer.getByLabel('Platform', { exact: true }).selectOption('INSTAGRAM');
  await expect(page).toHaveURL(/platform=INSTAGRAM/);
  await expect(drawer).toBeVisible();

  await drawer.getByRole('button', { name: 'Close dialog' }).click();
  await expect(drawer).toBeHidden();
  await expect(open).toHaveText(/Filters \(1\)/);

  // Escape also closes it.
  await open.click();
  await expect(drawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
});

test('campaign detail renders for an ACTIVE public campaign; unknown slugs show a 404 message', async ({
  page,
}) => {
  const campaign = await seedActiveCampaign({
    title: `E2E Detail ${tag()}`,
    platforms: ['YOUTUBE', 'INSTAGRAM'],
  });

  await page.goto(`/campaigns/${campaign.slug}`);
  await expect(page.getByRole('heading', { level: 1, name: campaign.title })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'How rewards work' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Campaign summary' })).toBeVisible();
  await expect(page.getByText('₹100 per 1,000 eligible views').first()).toBeVisible();
  await expect(page.getByText('₹50,000').first()).toBeVisible();
  // Phase 3 figures are never invented (criterion 25).
  await expect(page.getByText('Not available yet').first()).toBeVisible();
  await expect(page.getByText('Unconfigured').first()).toBeVisible();
  // Visitors are asked to log in; the sticky summary holds the action on desktop.
  await expect(page.getByRole('link', { name: 'Log in to join' })).toBeVisible();
  await expectNoSeriousAxe(page);

  // Mobile: the bottom action area carries the primary action, no horizontal scroll.
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(page.getByRole('link', { name: 'Log in to join' })).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBeLessThanOrEqual(0);

  await page.goto(`/campaigns/e2e-missing-${tag()}`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Campaign not available' }),
  ).toBeVisible();
});

test('join fails closed with the platform-connection message when the sandbox is off', async ({
  page,
}) => {
  const campaign = await seedActiveCampaign({ title: `E2E Join ${tag()}` });
  const email = uniqueEmail('mkt-creator');
  const creator = await verifiedUser(email);

  const sandbox = await creator.get('/sandbox/platform-connections');
  test.skip(sandbox.status() !== 404, 'Simulated platform connections are enabled here.');

  // API: the join is refused with the MS §17 code and nothing is created.
  const join = await creator.post(`/campaigns/${campaign.id}/join`);
  expect(join.status()).toBe(422);
  expect((await join.json()).error.code).toBe('SOCIAL_ACCOUNT_NOT_CONNECTED');

  // UI: the creator sees why, and no simulated-connection link is offered.
  await login(page, email, `/campaigns/${campaign.slug}`);
  await expect(page.getByRole('heading', { level: 1, name: campaign.title })).toBeVisible();
  await expect(page.getByText('A connected platform account is needed to join')).toBeVisible();
  await expect(
    page.getByText(/Platform connections launch with social integrations/).first(),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Joining not possible yet' })).toBeDisabled();
  await expect(page.getByRole('link', { name: /simulated connection/i })).toHaveCount(0);

  // Same message inside the creator app, and no membership was created.
  await page.goto(`/creator/campaigns/${campaign.id}`);
  await expect(page.getByText('A connected platform account is needed to join')).toBeVisible();
  await page.goto('/creator/campaigns');
  await expect(
    page.getByRole('heading', { name: 'You have not joined a campaign yet' }),
  ).toBeVisible();
});

test('onboarding: step 3 (social accounts) can be skipped and setup finished', async ({ page }) => {
  const email = uniqueEmail('mkt-onboard');
  const creator = await verifiedUser(email);
  const sandboxOn = (await creator.get('/sandbox/platform-connections')).status() !== 404;

  await login(page, email, '/onboarding');
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole('heading', { name: 'Your account', exact: true })).toBeVisible();
  await page.getByLabel('Your name').fill('E2E Onboarding Creator');
  await page.getByLabel('Country').selectOption('IN');
  await page.getByRole('button', { name: 'Save and continue' }).click();

  await expect(page.getByRole('heading', { name: 'Creator profile', exact: true })).toBeVisible();
  await page.getByLabel('Username').fill(`e2e_${tag()}`.slice(0, 40));
  await page.getByLabel('Display name').fill('E2E Onboarding');
  await page.getByRole('button', { name: 'Save and continue' }).click();

  await expect(page.getByRole('heading', { name: /Social accounts/ })).toBeVisible();
  if (!sandboxOn) {
    await expect(
      page.getByText('Platform connections launch with social integrations.'),
    ).toBeVisible();
  }
  await page.getByRole('button', { name: 'Skip for now (available later)' }).click();

  await expect(page.getByRole('heading', { name: 'Preferences', exact: true })).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Setup steps' }).getByText('Available later'),
  ).toBeVisible();
  await page.getByLabel('YouTube', { exact: true }).check();
  await page.getByRole('button', { name: 'Save and continue' }).click();

  await expect(page.getByRole('heading', { name: /^Campaigns for you/ })).toBeVisible();
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await expect(page).toHaveURL(/\/creator$/);
  await expect(page.getByRole('heading', { name: 'At a glance', exact: true })).toBeVisible();
  await expect(page.getByText('Finish setting up your profile')).toHaveCount(0);
  // Financial figures are explicit "not available" states, never zeros (MS §13).
  await expect(page.getByText('Not available yet').first()).toBeVisible();
});
