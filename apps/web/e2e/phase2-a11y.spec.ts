import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { apiClient, PASSWORD, uniqueEmail, verifiedUser } from './helpers';
import { brandOwner, seedActiveCampaign, setFlag, tag } from './seed';

/**
 * Phase 2 acceptance criteria 28 + 29: every Phase 2 screen has no horizontal overflow at the
 * nine MS §7 widths, and no serious/critical automated WCAG 2.2 AA violations in BOTH themes.
 * (Automated checks do not replace the manual contrast review required for the provisional
 * dark palette, D-007a.)
 */
const VIEWPORTS = [320, 375, 390, 480, 768, 1024, 1280, 1440, 1920];
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL(/\/(creator|brand|agency)/);
}

async function setTheme(email: string, theme: 'light' | 'dark') {
  const c = await apiClient();
  await c.post('/auth/login', { email, password: PASSWORD });
  await c.ctx.patch('/api/v1/me', {
    data: { themePreference: theme },
    headers: {
      'X-CSRF-Token': (await (await c.ctx.get('/api/v1/auth/csrf')).json()).data.csrfToken,
    },
  });
}

async function audit(page: Page, path: string, theme: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await expect(page.locator(`[data-theme="${theme}"]`).first()).toBeAttached();
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(
    serious.map(
      (v) => `${path} [${theme}] ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
    ),
  ).toEqual([]);
}

async function noOverflow(page: Page, paths: string[]) {
  for (const width of VIEWPORTS) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of paths) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `${path} overflows by ${overflow}px at ${width}px`).toBeLessThanOrEqual(0);
    }
  }
}

async function grantRole(email: string, role: string) {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await db.query(
      `INSERT INTO user_roles (id, user_id, role_id, granted_at)
       SELECT gen_random_uuid(), u.id, r.id, now() FROM users u, roles r WHERE u.email = $1 AND r.key = $2
       ON CONFLICT DO NOTHING`,
      [email, role],
    );
  } finally {
    await db.end();
  }
}

const CREATOR_PAGES = [
  '/creator',
  '/creator/discover',
  '/creator/campaigns',
  '/creator/applications',
  '/creator/invitations',
  '/creator/profile',
  '/creator/settings/preferences',
  '/creator/notifications',
  '/creator/support',
  '/creator/referrals',
  '/onboarding',
];
const BRAND_PAGES = [
  '/brand',
  '/brand/campaigns',
  '/brand/campaigns/new',
  '/brand/organizations',
  '/brand/creators',
  '/brand/notifications',
  '/brand/support',
];
const PUBLIC_PAGES = ['/discover', '/leaderboard'];

test('public Phase 2 pages: 9 widths, WCAG 2.2 AA', async ({ page }) => {
  await noOverflow(page, PUBLIC_PAGES);
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const p of PUBLIC_PAGES) await audit(page, p, 'light');
});

test('creator screens: 9 widths, WCAG 2.2 AA in dark (default) and light', async ({ page }) => {
  test.setTimeout(300_000);
  const email = uniqueEmail('a11y-creator');
  await verifiedUser(email);
  await login(page, email);
  await noOverflow(page, CREATOR_PAGES);
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const p of CREATOR_PAGES) await audit(page, p, p === '/onboarding' ? 'light' : 'dark');
  await setTheme(email, 'light');
  for (const p of CREATOR_PAGES.filter((x) => x !== '/onboarding')) await audit(page, p, 'light');
});

test('brand screens incl. the builder: 9 widths, WCAG 2.2 AA in light (default) and dark', async ({
  page,
}) => {
  test.setTimeout(300_000);
  const email = uniqueEmail('a11y-brand');
  const c = await verifiedUser(email, { intent: 'brand', organizationName: 'A11y Spice Co' });
  const orgs = await (await c.get('/organizations')).json();
  const created = await c.post(
    '/campaigns',
    { organizationId: orgs.data[0].id, title: 'Accessibility test campaign' },
    { 'Idempotency-Key': `a11y-${Date.now()}` },
  );
  const campaignId = (await created.json()).data.id as string;
  const pages = [
    ...BRAND_PAGES,
    `/brand/campaigns/${campaignId}`,
    `/brand/campaigns/${campaignId}/edit`,
  ];
  await login(page, email);
  await noOverflow(page, pages);
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const p of pages) await audit(page, p, 'light');
  await setTheme(email, 'dark');
  for (const p of pages) await audit(page, p, 'dark');
});

test('agency and admin screens: 9 widths, WCAG 2.2 AA', async ({ page }) => {
  test.setTimeout(300_000);
  const agencyEmail = uniqueEmail('a11y-agency');
  await verifiedUser(agencyEmail, { intent: 'agency', organizationName: 'A11y Agency' });
  await login(page, agencyEmail);
  const agencyPages = ['/agency', '/agency/clients', '/agency/campaigns', '/agency/reports'];
  await noOverflow(page, agencyPages);
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const p of agencyPages) await audit(page, p, 'light');

  const adminEmail = uniqueEmail('a11y-admin');
  await verifiedUser(adminEmail);
  await grantRole(adminEmail, 'platform_admin');
  // The support queue is for support roles, not platform admins (P-1, D-036).
  await grantRole(adminEmail, 'support_agent');
  await page.context().clearCookies();
  await login(page, adminEmail);
  const adminPages = [
    '/admin',
    '/admin/campaigns',
    '/admin/featured',
    '/admin/categories',
    '/admin/support',
  ];
  await noOverflow(page, adminPages);
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const p of adminPages) await audit(page, p, 'light');
});

/** Runs `fn` against a node-postgres client (local/test database only). */
async function sql<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    return await fn(db);
  } finally {
    await db.end();
  }
}

test.describe
  .serial('detail and token screens (criteria 28 + 29, remaining Phase 2 routes)', () => {
  test.beforeAll(async () => setFlag('sandbox.platform_connections', true));
  test.afterAll(async () => setFlag('sandbox.platform_connections', false));

  test('campaign detail, invitation link, creator campaign, applications review: 9 widths + axe both themes', async ({
    page,
  }) => {
    test.setTimeout(420_000);
    const owner = await brandOwner('A11y Detail Co');
    const open = await seedActiveCampaign(owner, `A11y detail ${tag()}`);
    const priv = await seedActiveCampaign(owner, `A11y private ${tag()}`);
    await sql((c) =>
      c.query(`UPDATE campaigns SET visibility = 'PRIVATE' WHERE id = $1`, [priv.id]),
    );
    const inv = await owner.c.post(`/campaigns/${priv.id}/invitations`, {
      type: 'LINK',
      expiresInDays: 7,
    });
    expect(inv.status(), await inv.text()).toBe(201);
    const token = (await inv.json()).data.token as string;

    // Public detail (the public site is light-only: the root layout sets data-theme="light").
    await noOverflow(page, [`/campaigns/${open.slug}`]);
    await page.setViewportSize({ width: 1280, height: 900 });
    await audit(page, `/campaigns/${open.slug}`, 'light');

    const email = uniqueEmail('a11y-member');
    const creatorApi = await verifiedUser(email);
    expect(
      (await creatorApi.post('/sandbox/platform-connections', { platform: 'YOUTUBE' })).status(),
    ).toBe(201);
    expect((await creatorApi.post(`/campaigns/${open.id}/join`, {})).status()).toBe(201);
    await login(page, email);
    const creatorPages = [`/creator/campaigns/${open.id}`, `/campaign-invitations/${token}`];
    await noOverflow(page, creatorPages);
    await page.setViewportSize({ width: 1280, height: 900 });
    await audit(page, creatorPages[0]!, 'dark');
    await audit(page, creatorPages[1]!, 'light');
    await setTheme(email, 'light');
    await audit(page, creatorPages[0]!, 'light');

    await page.context().clearCookies();
    await login(page, owner.email);
    const review = `/brand/campaigns/${open.id}/applications`;
    await noOverflow(page, [review]);
    await page.setViewportSize({ width: 1280, height: 900 });
    await audit(page, review, 'light');
    await setTheme(owner.email, 'dark');
    await audit(page, review, 'dark');
  });

  test('agency client detail, analytics, team, settings and admin campaign detail: 9 widths + axe light and dark', async ({
    page,
  }) => {
    test.setTimeout(420_000);
    const owner = await brandOwner('A11y Client Co');
    const campaign = await seedActiveCampaign(owner, `A11y admin ${tag()}`);
    const agencyEmail = uniqueEmail('a11y-agency2');
    const agency = await verifiedUser(agencyEmail, {
      intent: 'agency',
      organizationName: 'A11y Agency Two',
    });
    const agencyOrg = (await (await agency.get('/organizations')).json()).data[0].id as string;
    const relId = await sql(async (c) => {
      const r = await c.query<{ id: string }>(
        `INSERT INTO agency_clients (id, agency_org_id, client_org_id, status, accepted_at)
         VALUES (gen_random_uuid(), $1, $2, 'active', now()) RETURNING id`,
        [agencyOrg, owner.orgId],
      );
      return r.rows[0]!.id;
    });
    await login(page, agencyEmail);
    const agencyPages = [
      `/agency/clients/${relId}`,
      '/agency/analytics',
      '/agency/team',
      '/agency/settings',
    ];
    await noOverflow(page, agencyPages);
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const p of agencyPages) await audit(page, p, 'light');
    await setTheme(agencyEmail, 'dark');
    for (const p of [
      ...agencyPages,
      '/agency',
      '/agency/clients',
      '/agency/campaigns',
      '/agency/reports',
    ]) {
      await audit(page, p, 'dark');
    }

    const adminEmail = uniqueEmail('a11y-admin2');
    await verifiedUser(adminEmail);
    await grantRole(adminEmail, 'platform_admin');
    // The support queue is for support roles, not platform admins (P-1, D-036).
    await grantRole(adminEmail, 'support_agent');
    await page.context().clearCookies();
    await login(page, adminEmail);
    const adminDetail = `/admin/campaigns/${campaign.id}`;
    await noOverflow(page, [adminDetail]);
    await page.setViewportSize({ width: 1280, height: 900 });
    await audit(page, adminDetail, 'light');
    await setTheme(adminEmail, 'dark');
    for (const p of [
      adminDetail,
      '/admin',
      '/admin/campaigns',
      '/admin/featured',
      '/admin/categories',
      '/admin/support',
    ]) {
      await audit(page, p, 'dark');
    }
  });
});

test('campaign detail layout: sticky desktop summary and fixed mobile bottom action (REQ-10.12)', async ({
  page,
}) => {
  const owner = await brandOwner('Layout Co');
  const c = await seedActiveCampaign(owner, `Layout ${tag()}`);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/campaigns/${c.slug}`);
  const aside = page.getByRole('complementary', { name: 'Campaign summary and actions' });
  await expect(aside).toBeVisible();
  // Sticky within its grid (top offset under the header). How far it stays in view depends on
  // the length of the main column, so the CSS contract is what is asserted here.
  expect(await aside.evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
  expect(await aside.evaluate((el) => getComputedStyle(el).top)).toBe('96px');

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`/campaigns/${c.slug}`);
  await page.waitForLoadState('networkidle');
  // A fixed bar flush with the bottom of the viewport carries the primary action.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const bar = [...document.querySelectorAll<HTMLElement>('body *')].find(
          (el) =>
            getComputedStyle(el).position === 'fixed' &&
            el.getBoundingClientRect().height > 0 &&
            Math.abs(el.getBoundingClientRect().bottom - window.innerHeight) <= 1 &&
            !!el.querySelector('a, button'),
        );
        return bar ? bar.innerText : '';
      }),
    )
    .toMatch(/Log in to join/);
});
