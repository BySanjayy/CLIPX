import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/** The nine mandatory test widths (MS §7, D-006). */
const VIEWPORTS = [320, 375, 390, 480, 768, 1024, 1280, 1440, 1920];
const PAGES = [
  '/',
  '/creators',
  '/brands',
  '/pricing',
  '/how-it-works',
  '/login',
  '/register',
  '/register/creator',
  '/register/brand',
];

for (const width of VIEWPORTS) {
  test(`no horizontal overflow and visible heading at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of PAGES) {
      await page.goto(path);
      await expect(page.locator('h1').first(), `${path} h1 @${width}`).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `${path} overflows by ${overflow}px at ${width}px`).toBeLessThanOrEqual(0);
    }
  });
}

test('mobile navigation opens and closes', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  const toggle = page.getByRole('button', { name: 'Open menu' });
  await toggle.click();
  await expect(page.locator('#mobile-nav')).toBeVisible();
  await page.getByRole('button', { name: 'Close menu' }).click();
  await expect(page.locator('#mobile-nav')).toBeHidden();
});

for (const path of ['/', '/creators', '/pricing', '/login', '/register/creator', '/legal/terms']) {
  test(`no serious WCAG 2.2 AA (automated) violations on ${path}`, async ({ page }) => {
    // Reduced motion: audit final colours, not mid-animation frames (entrance fades lower contrast).
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(path);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']) // MS §7: WCAG 2.2 AA
      .analyze();
    const serious = results.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(
      serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
    ).toEqual([]);
  });
}
