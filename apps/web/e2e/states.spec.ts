import { expect, test, type Page, type Route } from '@playwright/test';
import { PASSWORD, uniqueEmail, verifiedUser } from './helpers';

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

async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL(/\/(creator|brand|agency)/);
}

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
  const email = uniqueEmail('states-creator');
  await verifiedUser(email);
  await login(page, email);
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

  const brandEmail = uniqueEmail('states-brand');
  await verifiedUser(brandEmail, { intent: 'brand', organizationName: 'States Co' });
  await page.context().clearCookies();
  await login(page, brandEmail);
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
