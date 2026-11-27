import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import pg from 'pg';
import { uniqueEmail, useSession, verifiedUser } from './helpers';
import { brandOwner, seedActiveCampaign, tag } from './seed';

/**
 * Phase 2 acceptance criterion 30 (loading and error states). API responses are delayed or
 * replaced with a 500 envelope in the browser only (page.route), so the real screens render
 * their loading skeletons, error messages and retry actions; recovery is checked after the
 * route is released.
 */
const failure = (route: Route) =>
  route.fulfill({
    status: 500,
    contentType: 'application/json',
    body: JSON.stringify({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: 'Simulated outage', details: {}, requestId: 'e2e' },
    }),
  });

/**
 * One creator and one brand owner for the whole file, signed in through their API session
 * cookies: the suite runs from one IP and stays under the per-IP auth limits (D-019).
 */
type Client = Awaited<ReturnType<typeof verifiedUser>>;
let creatorP: Promise<{ email: string; c: Client }> | undefined;
const sharedCreator = () =>
  (creatorP ??= (async () => {
    const email = uniqueEmail('states-creator');
    return { email, c: await verifiedUser(email) };
  })());
let brandP: ReturnType<typeof brandOwner> | undefined;
const sharedBrand = () => (brandP ??= brandOwner('States Co'));

test('discover: loading state, error state with retry, and recovery', async ({ page }) => {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  await page.route('**/api/v1/campaigns?**', async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto('/discover');
  await expect(page.getByText('Loading campaigns…').first()).toBeAttached();
  await expect(page.locator('[aria-busy="true"]').first()).toBeAttached();
  release();
  await expect(page.getByText('Loading campaigns…')).toHaveCount(0);
  await page.unroute('**/api/v1/campaigns?**');

  await page.route('**/api/v1/campaigns?**', failure);
  await page.goto('/discover');
  await expect(page.getByText('Campaigns could not be loaded.').first()).toBeVisible({
    timeout: 15_000,
  });
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  await page.unroute('**/api/v1/campaigns?**');
  await retry.click();
  await expect(page.getByText('Campaigns could not be loaded.')).toHaveCount(0);
});

test('creator campaigns and brand dashboard: loading and error states', async ({ page }) => {
  test.setTimeout(120_000);
  await useSession(page, (await sharedCreator()).c);
  await page.route('**/api/v1/creators/me/campaigns?**', failure);
  await page.goto('/creator/campaigns');
  // The alert shows the API's own message (falls back to "could not be loaded") plus a retry.
  await expect(page.getByRole('alert').getByText('Simulated outage')).toBeVisible({
    timeout: 15_000,
  });
  const retry = page.getByRole('button', { name: 'Try again' });
  await page.unroute('**/api/v1/creators/me/campaigns?**');
  await retry.click();
  await expect(page.getByText('Simulated outage')).toHaveCount(0);

  await page.context().clearCookies();
  await useSession(page, (await sharedBrand()).c);
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  await page.route('**/api/v1/organizations/*/dashboard**', async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto('/brand');
  await expect(page.getByText('Loading dashboard')).toBeAttached();
  release();
  await expect(page.getByText('Loading dashboard')).toHaveCount(0);
  await page.unroute('**/api/v1/organizations/*/dashboard**');

  await page.route('**/api/v1/organizations/*/dashboard**', failure);
  await page.goto('/brand');
  await expect(page.getByText(/Could not load the dashboard/).first()).toBeVisible({
    timeout: 15_000,
  });
});

// ───────────── Remaining Phase 2 screens (criterion 30) ─────────────

interface Screen {
  name: string;
  url: string;
  /** The API request the screen loads (matched in the browser only). */
  api: (u: URL) => boolean;
  /** Accessible loading marker (text inside the aria-busy region) while the request is held. */
  loading: (p: Page) => Locator;
  /** Error text shown when the request fails. */
  error: string | RegExp;
  /** Content shown once the data has loaded. */
  ready: (p: Page) => Locator;
}

const path = (p: string) => (u: URL) => u.pathname === p;
const busyText = (text: string) => (p: Page) => p.getByText(text, { exact: true });

/**
 * Loading (request held), loaded, error (500 envelope) with a "Try again" button, and recovery
 * after the outage ends: the retry loads the real data in place.
 */
async function checkStates(page: Page, s: Screen) {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  const hold = async (route: Route) => {
    await gate;
    await route.continue();
  };
  await page.route(s.api, hold);
  await page.goto(s.url);
  await expect(s.loading(page).first(), `${s.name}: loading state`).toBeAttached({
    timeout: 15_000,
  });
  release();
  await expect(s.ready(page).first(), `${s.name}: loaded`).toBeVisible({ timeout: 15_000 });
  await expect(s.loading(page), `${s.name}: loading cleared`).toHaveCount(0);
  await page.unroute(s.api, hold);

  await page.route(s.api, failure);
  await page.goto(s.url);
  await expect(page.getByText(s.error).first(), `${s.name}: error state`).toBeVisible({
    timeout: 15_000,
  });
  const retry = page.getByRole('button', { name: 'Try again' }).first();
  await expect(retry, `${s.name}: retry offered`).toBeVisible();
  await page.unroute(s.api, failure);
  await retry.click();
  await expect(s.ready(page).first(), `${s.name}: recovered`).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(s.error), `${s.name}: error cleared`).toHaveCount(0);
}

test('creator screens: applications, notifications, preferences, support list and ticket, referrals, campaign detail', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const owner = await sharedBrand();
  const campaign = await seedActiveCampaign(owner, `States detail ${tag()}`);
  const { c: creator } = await sharedCreator();
  const subject = `States ticket ${tag()}`;
  const ticket = await creator.post(
    '/support/tickets',
    { category: 'OTHER', subject, body: 'Checking the support screen states.' },
    { 'Idempotency-Key': `states-${tag()}` },
  );
  expect(ticket.status(), await ticket.text()).toBe(201);
  const ticketId = (await ticket.json()).data.id as string;
  await useSession(page, creator);

  const screens: Screen[] = [
    {
      name: 'creator applications',
      url: '/creator/applications',
      api: path('/api/v1/creators/me/applications'),
      loading: busyText('Loading applications'),
      error: 'Simulated outage',
      ready: (p) => p.getByRole('heading', { name: 'No applications' }),
    },
    {
      name: 'notifications',
      url: '/creator/notifications',
      api: path('/api/v1/notifications'),
      loading: busyText('Loading notifications…'),
      error: 'Could not load notifications.',
      ready: (p) => p.getByRole('button', { name: /^Delete notification:/ }),
    },
    {
      name: 'notification preferences',
      url: '/creator/notifications',
      api: path('/api/v1/notification-preferences'),
      loading: busyText('Loading preferences…'),
      error: 'Could not load your notification preferences.',
      ready: (p) => p.getByRole('switch', { name: 'Welcome in app' }),
    },
    {
      name: 'support list',
      url: '/creator/support',
      api: path('/api/v1/support/tickets'),
      loading: busyText('Loading your requests…'),
      error: 'Could not load your support requests.',
      ready: (p) => p.getByRole('link', { name: new RegExp(subject) }),
    },
    {
      name: 'support ticket',
      url: `/creator/support?ticket=${ticketId}`,
      api: path(`/api/v1/support/tickets/${ticketId}`),
      loading: busyText('Loading the request…'),
      error: 'Could not load this request.',
      ready: (p) => p.getByRole('heading', { level: 1, name: subject }),
    },
    {
      name: 'referrals',
      url: '/creator/referrals',
      api: path('/api/v1/referrals/me'),
      loading: busyText('Loading your referral link…'),
      error: 'Could not load your referral link.',
      ready: (p) => p.getByRole('textbox', { name: 'Your referral link' }),
    },
    {
      name: 'creator campaign detail',
      url: `/creator/campaigns/${campaign.id}`,
      api: path(`/api/v1/campaigns/${campaign.id}`),
      loading: busyText('Loading campaign'),
      error: 'Simulated outage',
      ready: (p) => p.getByRole('heading', { level: 1, name: campaign.title }),
    },
    {
      name: 'public campaign detail',
      url: `/campaigns/${campaign.slug}`,
      api: path(`/api/v1/campaigns/by-slug/${campaign.slug}`),
      loading: busyText('Loading campaign'),
      error: 'Simulated outage',
      ready: (p) => p.getByRole('heading', { level: 1, name: campaign.title }),
    },
  ];
  for (const s of screens) await checkStates(page, s);
});

test('brand screens: campaign list, builder load, application review', async ({ page }) => {
  test.setTimeout(180_000);
  const owner = await sharedBrand();
  const review = await seedActiveCampaign(owner, `States review ${tag()}`, 'APPLICATION_ONLY');
  const draftTitle = `States draft ${tag()}`;
  const created = await owner.c.post(
    '/campaigns',
    { organizationId: owner.orgId, title: draftTitle },
    { 'Idempotency-Key': `states-draft-${tag()}` },
  );
  expect(created.status()).toBe(201);
  const draftId = (await created.json()).data.id as string;
  await useSession(page, owner.c);

  const screens: Screen[] = [
    {
      name: 'brand campaign list',
      url: '/brand/campaigns',
      api: path(`/api/v1/organizations/${owner.orgId}/campaigns`),
      loading: busyText('Loading campaigns'),
      error: 'Could not load campaigns.',
      ready: (p) => p.getByRole('link', { name: draftTitle }),
    },
    {
      name: 'builder load',
      url: `/brand/campaigns/${draftId}/edit`,
      api: path(`/api/v1/campaigns/${draftId}`),
      loading: busyText('Loading the campaign builder'),
      error: 'Could not load this campaign.',
      ready: (p) => p.getByRole('heading', { name: /Basic information/ }),
    },
    {
      name: 'application review',
      url: `/brand/campaigns/${review.id}/applications`,
      api: path(`/api/v1/campaigns/${review.id}/applications`),
      loading: busyText('Loading applications'),
      error: 'Could not load applications for this campaign.',
      ready: (p) => p.getByRole('heading', { name: 'No pending applications' }),
    },
  ];
  for (const s of screens) await checkStates(page, s);
});

test('admin campaign queue and agency clients', async ({ page }) => {
  test.setTimeout(180_000);
  const adminEmail = uniqueEmail('states-admin');
  const admin = await verifiedUser(adminEmail);
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await db.query(
      `INSERT INTO user_roles (id, user_id, role_id)
       SELECT gen_random_uuid(), u.id, r.id FROM users u, roles r
       WHERE u.email = $1 AND r.key = 'platform_admin'`,
      [adminEmail],
    );
  } finally {
    await db.end();
  }
  await useSession(page, admin);
  await checkStates(page, {
    name: 'admin campaign queue',
    url: '/admin/campaigns',
    api: path('/api/v1/admin/campaigns'),
    loading: busyText('Loading the review queue'),
    error: 'Could not load the review queue.',
    ready: (p) =>
      p
        .getByRole('list', { name: 'Campaigns' })
        .or(p.getByRole('heading', { name: /^No campaigns/ })),
  });

  const agencyEmail = uniqueEmail('states-agency');
  const agency = await verifiedUser(agencyEmail, {
    intent: 'agency',
    organizationName: 'States Agency',
  });
  const agencyId = (await (await agency.get('/organizations')).json()).data[0].id as string;
  await page.context().clearCookies();
  await useSession(page, agency);
  await checkStates(page, {
    name: 'agency clients',
    url: '/agency/clients',
    api: path(`/api/v1/agencies/${agencyId}/clients`),
    loading: busyText('Loading your clients'),
    error: 'Could not load your clients.',
    ready: (p) => p.getByRole('heading', { name: 'No clients yet' }),
  });
});
