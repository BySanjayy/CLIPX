import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { PASSWORD, uniqueEmail, verifiedUser } from './helpers';

/**
 * Phase 2 workstreams e + f (brand dashboard, organization brands, agency delegation, admin
 * featured placements). Data is seeded through the API helpers; the platform role is granted
 * directly in PostgreSQL because no API grants staff roles.
 */

async function login(page: Page, email: string, next: string) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(new RegExp(`${next.replace(/\//g, '\\/')}$`));
}

async function grantPlatformRole(email: string, role: string) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const r = await client.query(
      `INSERT INTO user_roles (id, user_id, role_id)
       SELECT gen_random_uuid(), u.id, r.id FROM users u, roles r
       WHERE u.email = $1 AND r.key = $2`,
      [email, role],
    );
    if (r.rowCount !== 1) throw new Error(`could not grant ${role} to ${email}`);
  } finally {
    await client.end();
  }
}

const tag = () => Math.random().toString(36).slice(2, 7);

test('brand dashboard shows real counts and "Not available yet" for money and view tiles', async ({
  page,
}) => {
  const email = uniqueEmail('dash');
  await verifiedUser(email, { intent: 'brand', organizationName: `E2E Dash ${tag()}` });
  await login(page, email, '/brand');

  await expect(page.getByRole('heading', { level: 1, name: 'Brand dashboard' })).toBeVisible();
  // Real, non-financial counts come from the API (a new organization has none).
  await expect(page.getByText('Total campaigns', { exact: true }).locator('..')).toContainText('0');
  await expect(page.getByRole('heading', { name: 'Budget and spend' })).toBeVisible();
  for (const label of [
    'Funded reward budget',
    'Remaining budget',
    'Platform fees',
    'Tracked views',
    'Effective cost per 1,000 views',
    'Fraud alerts',
  ]) {
    // StatTile: label paragraph, then the value paragraph. Never an invented number or amount.
    const value = page.getByText(label, { exact: true }).locator('..').locator('p').nth(1);
    await expect(value, label).toHaveText('Not available yet');
  }
});

test('brand owner creates an organization brand (http(s) website only)', async ({ page }) => {
  const email = uniqueEmail('brands');
  const owner = await verifiedUser(email, {
    intent: 'brand',
    organizationName: `E2E Brands ${tag()}`,
  });
  const orgId = (await (await owner.get('/organizations')).json()).data[0].id as string;
  await login(page, email, '/brand/organizations');

  const brandName = `E2E Masala ${tag()}`;
  await page.getByLabel('Brand name').fill(brandName);
  await page.getByLabel('Website (optional)').fill('javascript:alert(1)');
  await page.getByRole('button', { name: 'Add brand' }).click();
  await expect(
    page.getByText('Enter a full web address starting with http:// or https://'),
  ).toBeVisible();

  await page.getByLabel('Website (optional)').fill('https://example.com');
  await page.getByRole('button', { name: 'Add brand' }).click();
  await expect(page.getByRole('heading', { level: 3, name: brandName })).toBeVisible();
  await expect(page.getByText(`Brand "${brandName}" added.`)).toBeVisible();

  // Persisted in PostgreSQL, read back through the API.
  const brands = (await (await owner.get(`/organizations/${orgId}/brands`)).json()).data as {
    name: string;
    websiteUrl: string | null;
  }[];
  expect(brands.find((b) => b.name === brandName)?.websiteUrl).toMatch(
    /^https:\/\/example\.com\/?$/,
  );
});

test('agency invites a client, the client accepts, the agency sees the active client', async ({
  browser,
}) => {
  const agencyEmail = uniqueEmail('agency');
  const clientEmail = uniqueEmail('client');
  const agencyName = `E2E Reach ${tag()}`;
  const clientName = `E2E Chai ${tag()}`;
  await verifiedUser(agencyEmail, { intent: 'agency', organizationName: agencyName });
  const client = await verifiedUser(clientEmail, { intent: 'brand', organizationName: clientName });
  const clientSlug = (await (await client.get('/organizations')).json()).data[0].slug as string;

  // Agency side: invite by organization URL name.
  const agencyCtx = await browser.newContext();
  const ap = await agencyCtx.newPage();
  await login(ap, agencyEmail, '/agency/clients');
  await expect(ap.getByRole('heading', { level: 1, name: 'Clients' })).toBeVisible();
  await ap.getByLabel('Client organization URL name').fill(clientSlug);
  await ap.getByRole('button', { name: 'Send invitation' }).click();
  await expect(ap.getByText(`Invitation to ${clientName} is pending`)).toBeVisible();
  const row = ap.getByRole('listitem').filter({ hasText: clientName });
  await expect(row).toContainText('Invitation pending');

  // Client side: accept on /brand/organizations after reading what access means.
  const clientCtx = await browser.newContext();
  const cp = await clientCtx.newPage();
  await login(cp, clientEmail, '/brand/organizations');
  await expect(cp.getByRole('heading', { name: 'Pending invitations' })).toBeVisible();
  await cp.getByRole('button', { name: `Accept invitation from ${agencyName}` }).click();
  const dialog = cp.getByRole('dialog', { name: `Give ${agencyName} access to your campaigns?` });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('never manages your members');
  await dialog.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(dialog).toBeHidden();
  await expect(cp.getByRole('heading', { name: 'Working with' })).toBeVisible();
  await expect(
    cp.getByRole('button', { name: `End relationship with ${agencyName}` }),
  ).toBeVisible();

  // Agency side again: the client is active and its detail page opens.
  await ap.reload();
  await expect(ap.getByRole('listitem').filter({ hasText: clientName })).toContainText('Active');
  await ap.getByRole('link', { name: clientName }).click();
  await expect(ap.getByRole('heading', { level: 1, name: clientName })).toBeVisible();
  await expect(ap.getByRole('heading', { name: 'Campaigns', exact: true })).toBeVisible();

  await agencyCtx.close();
  await clientCtx.close();
});

test('admin featured page asks for the password again before adding a placement', async ({
  page,
}) => {
  const email = uniqueEmail('admin');
  await verifiedUser(email);
  await grantPlatformRole(email, 'platform_admin');
  await login(page, email, '/admin/featured');
  await expect(page.getByRole('heading', { level: 1, name: 'Featured placements' })).toBeVisible();

  // Recent authentication is checked before the body, so any campaign id triggers the prompt.
  await page.getByLabel('Campaign ID').fill(randomUUID());
  // A reason is required (MS §38, D-035): without one the form does not send anything.
  await page.getByRole('button', { name: 'Add placement' }).click();
  await expect(page.getByText('Enter a reason')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Confirm your password' })).toBeHidden();
  await page.getByLabel('Reason for featuring').fill('E2E check of the password prompt.');
  await page.getByRole('button', { name: 'Add placement' }).click();
  const dialog = page.getByRole('dialog', { name: 'Confirm your password' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Password')).toBeFocused();

  await dialog.getByLabel('Password').fill('not the right password');
  await dialog.getByRole('button', { name: 'Confirm password' }).click();
  await expect(dialog).toContainText('The password is incorrect.');

  await dialog.getByLabel('Password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Confirm password' }).click();
  await expect(dialog).toBeHidden();
  // The request is retried after re-authentication; the unknown campaign is then reported.
  await expect(page.getByRole('alert').filter({ hasText: 'could not find' })).toBeVisible();
});

test.describe('brand and agency screens: layout and automated accessibility', () => {
  test('no horizontal overflow at 320 px and 1920 px; no serious axe violations', async ({
    page,
  }) => {
    const email = uniqueEmail('a11y');
    await verifiedUser(email, { intent: 'brand', organizationName: `E2E A11y ${tag()}` });
    await login(page, email, '/brand');
    for (const path of ['/brand', '/brand/organizations', '/brand/creators']) {
      for (const width of [320, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path);
        await expect(page.locator('h1').first(), `${path} @${width}`).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow, `${path} overflows by ${overflow}px at ${width}px`).toBeLessThanOrEqual(0);
      }
      await page.waitForLoadState('networkidle');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      const serious = results.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(
        serious.map((v) => `${path} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
      ).toEqual([]);
    }
  });
});
