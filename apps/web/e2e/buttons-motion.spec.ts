import { expect, test, type Page } from '@playwright/test';
import { uniqueEmail, useSession, verifiedUser } from './helpers';
import { brandOwner, seedActiveCampaign, tag } from './seed';

/**
 * Criterion 30, "no button without action or explicit unavailable explanation" (REQ-08.17), and
 * criterion 29, reduced motion. Every visible, enabled <button> on the main Phase 2 screens must
 * have a React click/key handler, submit a form, or open a popup; every disabled one must say
 * why (accessible description, title, aria-disabled reason or busy state).
 */
async function deadButtons(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLButtonElement>('button')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
      const name = (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 60);
      const key = Object.keys(el).find((k) => k.startsWith('__reactProps$'));
      const props =
        (key ? (el as unknown as Record<string, Record<string, unknown>>)[key] : {}) ?? {};
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') {
        const explained =
          !!el.getAttribute('aria-describedby') ||
          !!el.title ||
          // the reason is part of the accessible name, e.g. "... (not available yet)"
          /not available|unavailable/i.test(name) ||
          el.getAttribute('aria-busy') === 'true' ||
          // a visible explanation directly next to the control
          !!el.closest('[data-unavailable-reason]') ||
          /not available|unavailable|coming|phase|requires|need/i.test(
            (el.parentElement?.textContent ?? '').replace(el.textContent ?? '', ''),
          );
        if (!explained) out.push(`disabled without a reason: "${name}"`);
        continue;
      }
      const acts =
        typeof props.onClick === 'function' ||
        typeof props.onPointerDown === 'function' ||
        typeof props.onMouseDown === 'function' ||
        typeof props.onKeyDown === 'function' ||
        (el.type === 'submit' && !!el.form) ||
        !!el.closest('summary, label') ||
        el.getAttribute('aria-haspopup') !== null ||
        el.getAttribute('aria-controls') !== null;
      if (!acts) out.push(`no action: "${name}"`);
    }
    return out;
  });
}

async function sweep(page: Page, paths: string[]) {
  const problems: string[] = [];
  for (const p of paths) {
    await page.goto(p);
    await page.waitForLoadState('networkidle');
    for (const d of await deadButtons(page)) problems.push(`${p}: ${d}`);
  }
  expect(problems).toEqual([]);
}

test('no dead buttons on public, creator and brand screens (criterion 30)', async ({ page }) => {
  test.setTimeout(240_000);
  const owner = await brandOwner('Buttons Co');
  const c = await seedActiveCampaign(owner, `Buttons ${tag()}`);
  await sweep(page, [
    '/',
    '/discover',
    `/campaigns/${c.slug}`,
    '/leaderboard',
    '/login',
    '/register',
  ]);

  const creator = await verifiedUser(uniqueEmail('buttons-creator'));
  await useSession(page, creator);
  await sweep(page, [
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
    `/campaigns/${c.slug}`,
  ]);

  await page.context().clearCookies();
  await useSession(page, owner.c);
  await sweep(page, [
    '/brand',
    '/brand/campaigns',
    '/brand/campaigns/new',
    `/brand/campaigns/${c.id}`,
    `/brand/campaigns/${c.id}/applications`,
    '/brand/organizations',
    '/brand/creators',
    '/brand/support',
  ]);
});

test('reduced motion: transitions and animations collapse when the user asks (criterion 29)', async ({
  page,
}) => {
  const durations = async () =>
    page.evaluate(() => {
      // A design-system button (it declares transition-colors).
      const el = document.querySelector('button[class*="transition-colors"]');
      const s = el ? getComputedStyle(el) : null;
      return s ? { transition: s.transitionDuration, animation: s.animationDuration } : null;
    });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/discover');
  await page.waitForLoadState('networkidle');
  const normal = await durations();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reduced = await durations();
  expect(normal).not.toBeNull();
  // 0.01ms = 1e-05s: effectively no motion (tokens.css prefers-reduced-motion rule).
  expect(reduced!.transition.split(',').every((d) => parseFloat(d) <= 0.0001)).toBe(true);
  expect(reduced!.animation.split(',').every((d) => parseFloat(d) <= 0.0001)).toBe(true);
  expect(normal!.transition.split(',').some((d) => parseFloat(d) > 0.0001)).toBe(true);
});
