import { expect, test, type Page } from '@playwright/test';
import { uniqueEmail, useSession, verifiedUser } from './helpers';

/**
 * Criterion 30, empty states: a brand-new account sees an explicit empty state (the design
 * system EmptyState, marked data-empty-state) on every list screen that starts empty, never a
 * blank area.
 */
async function emptyEverywhere(page: Page, paths: string[]) {
  const missing: string[] = [];
  for (const p of paths) {
    await page.goto(p);
    await page.waitForLoadState('networkidle');
    const shown = await page
      .locator('[data-empty-state]')
      .first()
      .isVisible()
      .catch(() => false);
    if (!shown) missing.push(p);
  }
  expect(missing, 'list screens without an empty state for a new account').toEqual([]);
}

test('new creator, brand and agency accounts see empty states on every empty list', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const creator = await verifiedUser(uniqueEmail('empty-creator'));
  await useSession(page, creator);
  await emptyEverywhere(page, [
    '/creator/campaigns',
    '/creator/applications',
    '/creator/support',
    '/creator/discover?saved=true',
  ]);

  const brand = await verifiedUser(uniqueEmail('empty-brand'), {
    intent: 'brand',
    organizationName: 'Empty Co',
  });
  await page.context().clearCookies();
  await useSession(page, brand);
  await emptyEverywhere(page, ['/brand/campaigns', '/brand/creators', '/brand/support']);

  const agency = await verifiedUser(uniqueEmail('empty-agency'), {
    intent: 'agency',
    organizationName: 'Empty Agency',
  });
  await page.context().clearCookies();
  await useSession(page, agency);
  await emptyEverywhere(page, ['/agency/clients', '/agency/campaigns']);
});
