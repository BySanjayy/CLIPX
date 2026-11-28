import { expect, test, type Locator, type Page } from '@playwright/test';
import pg from 'pg';
import { uniqueEmail, useSession, verifiedUser } from './helpers';
import { brandOwner, seedActiveCampaign, setFlag, tag } from './seed';

/**
 * Phase 2 acceptance criterion 29 (keyboard and touch targets):
 * - keyboard-only completion of the builder (step navigation + autosave), the discover filters
 *   drawer, join, the apply dialog and creating a support ticket; dialog focus moves inside,
 *   Tab stays inside, Escape closes and focus returns to the trigger;
 * - every button, input, select, checkbox/switch hit area, tab and nav link on the main Phase 2
 *   screens is at least 44×44 CSS px at 375 px and 1280 px (links inside running text are out
 *   of scope; axe `target-size` only checks 24 px).
 * Simulated platform connections need the `sandbox.platform_connections` flag (reset after).
 */
type Client = Awaited<ReturnType<typeof verifiedUser>>;

const isFocused = (l: Locator) => l.evaluate((el) => el === document.activeElement);
const focusInOpenDialog = (page: Page) =>
  page.evaluate(() => !!document.activeElement?.closest('dialog[open]'));

/** Presses Tab (or Shift+Tab) until `target` has focus; fails if the keyboard cannot reach it. */
async function tabTo(page: Page, target: Locator, { max = 80, back = false } = {}) {
  await expect(target).toBeVisible();
  for (let i = 0; i < max; i++) {
    if (await isFocused(target)) return;
    await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
  }
  throw new Error(`Not reachable with the keyboard within ${max} presses: ${target}`);
}

/** Tabs through `presses` stops (both directions) and asserts focus never leaves the dialog. */
async function expectFocusTrapped(page: Page, presses = 20) {
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press('Tab');
    expect(await focusInOpenDialog(page), `Tab #${i + 1} left the dialog`).toBe(true);
  }
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await focusInOpenDialog(page), `Shift+Tab #${i + 1} left the dialog`).toBe(true);
  }
}

test.describe.serial('keyboard-only flows and 44 px targets (criterion 29)', () => {
  test.beforeAll(async () => setFlag('sandbox.platform_connections', true));
  test.afterAll(async () => setFlag('sandbox.platform_connections', false));
  // One brand owner and one creator (simulated YouTube connection) for every test here,
  // signed in through session cookies (the suite stays under the per-IP auth limits).
  let ownerP: ReturnType<typeof brandOwner> | undefined;
  const sharedOwner = () => (ownerP ??= brandOwner('Keyboard Co'));
  let creatorP: Promise<Client> | undefined;
  const sharedCreator = () =>
    (creatorP ??= (async () => {
      const c = await verifiedUser(uniqueEmail('kb-creator'));
      const conn = await c.post('/sandbox/platform-connections', { platform: 'YOUTUBE' });
      expect(conn.status()).toBe(201);
      return c;
    })());

  test('builder: keyboard-only step navigation and autosave', async ({ page }) => {
    test.setTimeout(120_000);
    const owner = await sharedOwner();
    const created = await owner.c.post(
      '/campaigns',
      { organizationId: owner.orgId, title: `Keyboard draft ${tag()}` },
      { 'Idempotency-Key': `kb-${tag()}` },
    );
    expect(created.status()).toBe(201);
    const id = (await created.json()).data.id as string;
    await useSession(page, owner.c);
    await page.goto(`/brand/campaigns/${id}/edit`);
    await expect(page.getByRole('heading', { name: /Basic information/ })).toBeVisible();
    const autosave = page.locator('#autosave-status');

    await tabTo(page, page.getByLabel('Short description'));
    await page.keyboard.type('Typed with the keyboard only.');
    await expect(autosave).toHaveText('All changes saved', { timeout: 15_000 });

    await tabTo(page, page.getByRole('button', { name: 'Next step' }));
    await page.keyboard.press('Enter');
    // The new step's heading takes focus so screen readers announce it.
    await expect(page.getByRole('heading', { name: /Content type/ })).toBeFocused();
    await expect(page).toHaveURL(/step=content_type/);
    await tabTo(page, page.getByRole('radio', { name: 'Clipping' }));
    await page.keyboard.press('Space');
    await expect(page.getByRole('radio', { name: 'Clipping' })).toBeChecked();
    await expect(autosave).toHaveText('All changes saved', { timeout: 15_000 });

    await tabTo(page, page.getByRole('button', { name: 'Previous step' }));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: /Basic information/ })).toBeFocused();
    await expect(page.getByLabel('Short description')).toHaveValue('Typed with the keyboard only.');

    // The stepper is keyboard operable too, and the server has both changes.
    await tabTo(page, page.getByRole('button', { name: /^6\. Schedule/ }));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: /Schedule/ })).toBeFocused();
    await expect(autosave).toHaveText('All changes saved', { timeout: 15_000 });
    await page.goto(`/brand/campaigns/${id}/edit?step=content_type`);
    await expect(page.getByRole('radio', { name: 'Clipping' })).toBeChecked();
    await page.goto(`/brand/campaigns/${id}/edit?step=basics`);
    await expect(page.getByLabel('Short description')).toHaveValue('Typed with the keyboard only.');
  });

  test('discover filters drawer at 375 px: open, change a filter, Tab stays inside, Escape closes, focus returns', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/discover');
    await expect(page.getByRole('heading', { level: 1, name: 'Discover campaigns' })).toBeVisible();
    const trigger = page.getByRole('button', { name: /^Filters/ });
    await tabTo(page, trigger);
    await page.keyboard.press('Enter');
    const drawer = page.getByRole('dialog', { name: 'Filters' });
    await expect(drawer).toBeVisible();
    expect(await focusInOpenDialog(page)).toBe(true);

    await tabTo(page, drawer.getByLabel('Platform', { exact: true }));
    await page.keyboard.press('ArrowDown');
    await expect(page).toHaveURL(/platform=/);
    await expect(drawer).toBeVisible();
    await expectFocusTrapped(page);

    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveText(/Filters \(1\)/);
  });

  test('join and the apply dialog with the keyboard only', async ({ page }) => {
    test.setTimeout(120_000);
    const owner = await sharedOwner();
    const open = await seedActiveCampaign(owner, `Keyboard open ${tag()}`);
    const appOnly = await seedActiveCampaign(owner, `Keyboard apply ${tag()}`, 'APPLICATION_ONLY');
    await useSession(page, await sharedCreator());

    // Join.
    await page.goto(`/creator/campaigns/${open.id}`);
    await expect(page.getByRole('heading', { level: 1, name: open.title })).toBeVisible();
    await tabTo(page, page.getByRole('button', { name: 'Join campaign' }).first());
    await page.keyboard.press('Enter');
    await expect(page.getByText(/You are a member of this campaign/).first()).toBeVisible();

    // Apply dialog: focus moves in, Tab stays in, Escape closes and focus returns.
    await page.goto(`/creator/campaigns/${appOnly.id}`);
    const trigger = page.getByRole('button', { name: 'Apply to join' }).first();
    await tabTo(page, trigger);
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: `Apply to ${appOnly.title}` });
    await expect(dialog).toBeVisible();
    expect(await focusInOpenDialog(page)).toBe(true);
    await expectFocusTrapped(page, 25);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();

    // Complete it with the keyboard.
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await tabTo(page, dialog.getByLabel('Why are you a good fit?'));
    await page.keyboard.type('I cut highlight clips every week.');
    await tabTo(page, dialog.getByLabel('Which channel will you post on?'));
    await page.keyboard.type('My YouTube channel');
    await tabTo(page, dialog.getByRole('button', { name: 'Send application' }));
    await page.keyboard.press('Enter');
    await expect(page.getByText('Application sent. The brand will review it.')).toBeVisible();
    await expect(dialog).toBeHidden();
  });

  test('support ticket with the keyboard only', async ({ page }) => {
    await useSession(page, await sharedCreator());
    await page.goto('/creator/support');
    const subject = `Keyboard ticket ${tag()}`;
    await tabTo(page, page.getByLabel('Category'));
    await page.keyboard.press('ArrowDown');
    await tabTo(page, page.getByLabel('Subject'));
    await page.keyboard.type(subject);
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('How can we help?')).toBeFocused();
    await page.keyboard.type('I cannot find the campaign rules.');
    await tabTo(page, page.getByRole('button', { name: 'Send request' }));
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/creator\/support\?ticket=/);
    await expect(page.getByRole('heading', { level: 1, name: subject })).toBeVisible();
  });

  test('44×44 px minimum targets on the main Phase 2 screens at 375 and 1280 px', async ({
    page,
  }) => {
    test.setTimeout(420_000);
    const owner = await sharedOwner();
    const open = await seedActiveCampaign(owner, `Targets open ${tag()}`);
    const appOnly = await seedActiveCampaign(owner, `Targets apply ${tag()}`, 'APPLICATION_ONLY');
    const draft = await owner.c.post(
      '/campaigns',
      { organizationId: owner.orgId, title: `Targets draft ${tag()}` },
      { 'Idempotency-Key': `targets-${tag()}` },
    );
    const draftId = (await draft.json()).data.id as string;
    const creator = await sharedCreator();
    expect((await creator.post(`/campaigns/${open.id}/join`, {})).status()).toBe(201);
    const applied = await creator.post(
      `/campaigns/${appOnly.id}/applications`,
      { message: 'I clip podcasts daily.', answers: ['YouTube'] },
      { 'Idempotency-Key': `targets-app-${tag()}` },
    );
    expect(applied.status()).toBe(201);
    const adminEmail = uniqueEmail('targets-admin');
    const admin = await verifiedUser(adminEmail);
    const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    // Campaign review and featured need platform_admin; the support queue needs a support
    // role (P-1, D-036: platform admins hold neither support permission).
    await db.query(
      `INSERT INTO user_roles (id, user_id, role_id) SELECT gen_random_uuid(), u.id, r.id
       FROM users u, roles r WHERE u.email = $1 AND r.key IN ('platform_admin', 'support_agent')`,
      [adminEmail],
    );
    await db.end();
    const agency = await verifiedUser(uniqueEmail('targets-agency'), {
      intent: 'agency',
      organizationName: 'Targets Agency',
    });

    const groups: { client: Client | null; paths: string[] }[] = [
      { client: null, paths: ['/discover', `/campaigns/${open.slug}`, '/login'] },
      {
        client: creator,
        paths: [
          '/creator',
          '/creator/discover',
          '/creator/campaigns',
          `/creator/campaigns/${open.id}`,
          `/creator/campaigns/${appOnly.id}`,
          '/creator/applications',
          '/creator/invitations',
          '/creator/notifications',
          '/creator/support',
          '/creator/referrals',
          '/creator/settings/preferences',
          '/creator/profile',
          '/onboarding',
        ],
      },
      {
        client: owner.c,
        paths: [
          '/brand',
          '/brand/campaigns',
          '/brand/campaigns/new',
          `/brand/campaigns/${draftId}`,
          `/brand/campaigns/${draftId}/edit`,
          `/brand/campaigns/${draftId}/edit?step=reward_model`,
          `/brand/campaigns/${draftId}/edit?step=requirements`,
          `/brand/campaigns/${draftId}/edit?step=review`,
          `/brand/campaigns/${appOnly.id}/applications`,
          '/brand/organizations',
          '/brand/notifications',
          '/brand/support',
        ],
      },
      { client: admin, paths: ['/admin/campaigns', '/admin/featured', '/admin/support'] },
      { client: agency, paths: ['/agency', '/agency/clients', '/agency/settings'] },
    ];

    const problems: string[] = [];
    for (const g of groups) {
      await page.context().clearCookies();
      await page.setViewportSize({ width: 1280, height: 900 });
      if (g.client) await useSession(page, g.client);
      for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        for (const p of g.paths) {
          await page.goto(p);
          await page.waitForLoadState('networkidle');
          for (const v of await smallTargets(page)) problems.push(`${p} @${width}: ${v}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});

/**
 * Interactive targets smaller than 44×44 CSS px. Checkbox and radio hit areas include their
 * label; sr-only and hidden elements are skipped; links count only inside navigation and tab
 * bars (links in running text are exempt, WCAG 2.5.5 "inline").
 */
function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const MIN = 43.5;
    const out: string[] = [];
    const seen = new Set<Element>();
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) return false;
      if (el.closest('[aria-hidden="true"], [inert], dialog:not([open])')) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0';
    };
    const name = (el: Element) =>
      (
        el.getAttribute('aria-label') ||
        (el as HTMLElement).innerText ||
        el.getAttribute('name') ||
        el.id ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 40);
    const report = (el: Element, r: { width: number; height: number }) => {
      if (r.width < MIN || r.height < MIN) {
        out.push(
          `<${el.tagName.toLowerCase()}${el.getAttribute('role') ? ` role=${el.getAttribute('role')}` : ''}> "${name(el)}" ${Math.round(r.width)}×${Math.round(r.height)}`,
        );
      }
    };
    const selector = [
      'button',
      '[role="button"]',
      '[role="switch"]',
      '[role="tab"]',
      'select',
      'textarea',
      'input:not([type="hidden"])',
      'nav a[href]',
      '[role="tablist"] a[href]',
    ].join(',');
    document.querySelectorAll(selector).forEach((el) => {
      if (seen.has(el) || !visible(el)) return;
      seen.add(el);
      const input = el as HTMLInputElement;
      if (el.tagName === 'INPUT' && (input.type === 'checkbox' || input.type === 'radio')) {
        const label =
          el.closest('label') ??
          (input.id ? document.querySelector(`label[for="${input.id}"]`) : null);
        const a = el.getBoundingClientRect();
        if (!label) return report(el, a);
        const b = label.getBoundingClientRect();
        return report(el, {
          width: Math.max(a.right, b.right) - Math.min(a.left, b.left),
          height: Math.max(a.bottom, b.bottom) - Math.min(a.top, b.top),
        });
      }
      report(el, el.getBoundingClientRect());
    });
    return out;
  });
}
