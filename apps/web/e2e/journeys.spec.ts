import { expect, test, type Browser, type Page } from '@playwright/test';
import { apiClient, outboxToken, PASSWORD, uniqueEmail, useSession } from './helpers';
import { brandOwner, seedActiveCampaign, setFlag, tag } from './seed';

/**
 * Phase 2 acceptance criteria 1 (creator journey, one continuous run in the browser) and 3
 * (applicant review: accept AND decline, and the creator sees both in the UI), plus the
 * simulated-connection labels of criterion 23. Platform connections are SIMULATED (D-023): the
 * API runs with SANDBOX_PLATFORM_CONNECTIONS_ENABLED (test only) and this spec turns the
 * `sandbox.platform_connections` flag on, then off again so other specs see it off.
 */
/** SIMULATED_CONNECTION_LABEL in @clipx/contracts (marketplace.ts). */
const SIMULATED_CONNECTION_LABEL = 'Simulated connection - test only, no account data';

async function login(page: Page, email: string, next?: string) {
  await page.goto(next ? `/login?next=${encodeURIComponent(next)}` : '/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  if (next) await expect(page).toHaveURL((u) => u.pathname === next);
  else await page.waitForURL(/\/(creator|brand|onboarding)/);
}

async function newPage(browser: Browser) {
  const ctx = await browser.newContext();
  return { ctx, page: await ctx.newPage() };
}

test.describe.serial('creator and brand journeys with a simulated platform connection', () => {
  test.beforeAll(async () => setFlag('sandbox.platform_connections', true));
  test.afterAll(async () => setFlag('sandbox.platform_connections', false));
  // Shared by both tests (the suite stays under the per-IP auth limits, see useSession).
  let owner: Awaited<ReturnType<typeof brandOwner>>;
  let creatorEmail = '';

  test('creator journey: register, verify, onboarding (step 3 skipped), connect, discover with filters, detail, join, my campaigns, save/unsave, apply, withdraw', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const t = tag();
    owner = await brandOwner();
    const open = await seedActiveCampaign(owner, `Open journey ${t}`);
    const appOnly = await seedActiveCampaign(owner, `Apply journey ${t}`, 'APPLICATION_ONLY');
    const email = uniqueEmail('journey-creator');
    creatorEmail = email;

    // ── Register and verify the email in the browser ──
    await page.goto('/register/creator');
    await page.getByLabel('Your name').fill('E2E Journey Creator');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    const token = await outboxToken('email.verification_requested', email);
    await page.goto(`/verify-email?token=${encodeURIComponent(token)}`);
    await expect(page.getByText('Your email is verified')).toBeVisible();

    // ── Onboarding: steps 1, 2, 4, 5; step 3 (social accounts) skipped ──
    await login(page, email, '/onboarding');
    await expect(page.getByRole('heading', { name: 'Your account', exact: true })).toBeVisible();
    await page.getByLabel('Your name').fill('E2E Journey Creator');
    await page.getByLabel('Country').selectOption('IN');
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await expect(page.getByRole('heading', { name: 'Creator profile', exact: true })).toBeVisible();
    await page.getByLabel('Username').fill(`e2e_${t}`.slice(0, 40));
    await page.getByLabel('Display name').fill('E2E Journey');
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await expect(page.getByRole('heading', { name: /Social accounts/ })).toBeVisible();
    await page.getByRole('button', { name: 'Skip for now (available later)' }).click();
    await expect(page.getByRole('heading', { name: 'Preferences', exact: true })).toBeVisible();
    await page.getByLabel('YouTube', { exact: true }).check();
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await expect(page.getByRole('heading', { name: /^Campaigns for you/ })).toBeVisible();
    await page.getByRole('button', { name: 'Finish setup' }).click();
    await expect(page).toHaveURL(/\/creator$/);
    await expect(page.getByRole('heading', { name: 'At a glance', exact: true })).toBeVisible();

    // ── Without a connection the open campaign cannot be joined; the sandbox link is labelled ──
    await page.goto(`/creator/campaigns/${open.id}`);
    await expect(page.getByRole('heading', { level: 1, name: open.title })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Joining not possible yet' })).toBeDisabled();
    await expect(
      page.getByRole('link', { name: 'Add a simulated connection (test environment only)' }),
    ).toBeVisible();

    // ── Simulated platform connection in settings (needed to join, D-023), labelled ──
    await page.goto('/creator/settings/preferences');
    await page.getByRole('button', { name: /Add simulated connection for YouTube/ }).click();
    const youtubeRow = page
      .getByRole('listitem')
      .filter({ hasText: 'YouTube' })
      .filter({
        has: page.getByRole('button', { name: /Remove simulated YouTube connection/ }),
      });
    await expect(youtubeRow.getByText(SIMULATED_CONNECTION_LABEL)).toBeVisible();
    await page.goto('/creator');
    await expect(
      page.getByText(/You are using a simulated platform connection \(test environment only\)/),
    ).toBeVisible();
    await page.goto('/onboarding');
    await expect(
      page
        .getByRole('navigation', { name: 'Setup steps' })
        .getByRole('listitem')
        .filter({ hasText: 'Social accounts' }),
    ).toContainText('Simulated (test only)');

    // ── Discover with filters (not only search); filters live in the URL ──
    await page.goto('/creator/discover');
    await page.getByRole('searchbox', { name: 'Search campaigns' }).fill(t);
    await expect(page).toHaveURL(new RegExp(`search=${t}`));
    const filters = page.getByRole('complementary', { name: 'Filters' });
    await filters.getByLabel('Platform', { exact: true }).selectOption('YOUTUBE');
    await filters.getByLabel('Payout model').selectOption('CPM');
    await expect(page).toHaveURL(/platform=YOUTUBE/);
    await expect(page.getByText(/^2 campaigns$/)).toBeVisible();
    await filters.getByLabel('Campaigns I can join now').click();
    await expect(filters.getByLabel('Campaigns I can join now')).toBeChecked();
    await expect(page).toHaveURL(/joinable=true/);
    await expect(page.getByText(/^1 campaign$/)).toBeVisible();
    await expect(page.getByRole('link', { name: open.title })).toBeVisible();
    await expect(page.getByRole('link', { name: appOnly.title })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('link', { name: open.title })).toBeVisible();
    await expect(filters.getByLabel('Campaigns I can join now')).toBeChecked();

    // ── Bookmark / unbookmark, read back through the "My saved campaigns" filter ──
    const save = page.getByRole('button', { name: `Save ${open.title}` });
    await save.click();
    await expect(save).toHaveAttribute('aria-pressed', 'true');
    await filters.getByLabel('Campaigns I can join now').click();
    await expect(filters.getByLabel('Campaigns I can join now')).not.toBeChecked();
    await filters.getByLabel('My saved campaigns').click();
    await expect(filters.getByLabel('My saved campaigns')).toBeChecked();
    await expect(page.getByText(/^1 campaign$/)).toBeVisible();
    await expect(page.getByRole('link', { name: open.title })).toBeVisible();
    await save.click();
    await expect(save).toHaveAttribute('aria-pressed', 'false');
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'No campaigns match these filters' }),
    ).toBeVisible();
    await filters.getByLabel('My saved campaigns').click();
    await expect(filters.getByLabel('My saved campaigns')).not.toBeChecked();
    await filters.getByLabel('Campaigns I can join now').click();
    await expect(filters.getByLabel('Campaigns I can join now')).toBeChecked();

    // ── Detail from the discover card, then join ──
    await page.getByRole('link', { name: open.title }).click();
    await expect(page).toHaveURL(new RegExp(`/creator/campaigns/${open.id}$`));
    await expect(page.getByRole('heading', { level: 1, name: open.title })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'How rewards work' })).toBeVisible();
    await page.getByRole('button', { name: 'Join campaign' }).first().click();
    await expect(page.getByText(/You are a member of this campaign/).first()).toBeVisible();
    await expect(
      page.getByText('Platform check at joining used a simulated connection.'),
    ).toBeVisible();
    await expect(
      page
        .getByText('Platform check at joining used a simulated connection.')
        .getByText(SIMULATED_CONNECTION_LABEL),
    ).toBeVisible();

    // ── It appears in /creator/campaigns, with the simulated-connection label ──
    await page.goto('/creator/campaigns');
    const row = page.getByRole('listitem').filter({ hasText: open.title });
    await expect(row).toBeVisible();
    await expect(row.getByText(SIMULATED_CONNECTION_LABEL)).toBeVisible();

    // ── Application-only campaign: apply, then withdraw ──
    await page.goto(`/creator/campaigns/${appOnly.id}`);
    await page.getByRole('button', { name: 'Apply to join' }).first().click();
    const dialog = page.getByRole('dialog', { name: /Apply/ });
    await dialog
      .getByLabel('Why are you a good fit?')
      .fill('I post weekly highlight clips for this niche.');
    await dialog.getByLabel('Which channel will you post on?').fill('My YouTube channel');
    await dialog.getByRole('button', { name: 'Send application' }).click();
    await expect(page.getByText('Application sent. The brand will review it.')).toBeVisible();
    await page.goto('/creator/applications');
    const app = page.getByRole('listitem').filter({ hasText: appOnly.title });
    await expect(app.getByText('Pending review')).toBeVisible();
    await app.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await page.getByRole('button', { name: 'Withdraw application' }).click();
    await expect(app.getByText('Withdrawn', { exact: true })).toBeVisible();
    await expect(app.getByRole('button', { name: 'Withdraw', exact: true })).toHaveCount(0);
  });

  test('applicant review: creator applies in the UI, brand accepts one and declines one with a reason, creator sees both states and notifications', async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const acceptMe = await seedActiveCampaign(owner, `Review accept ${tag()}`, 'APPLICATION_ONLY');
    const declineMe = await seedActiveCampaign(
      owner,
      `Review decline ${tag()}`,
      'APPLICATION_ONLY',
    );
    // The creator from the journey above (verified, simulated YouTube connection).
    const creatorApi = await apiClient();
    const signedIn = await creatorApi.post('/auth/login', {
      email: creatorEmail,
      password: PASSWORD,
    });
    expect(signedIn.status()).toBe(200);

    // ── Creator applies to both campaigns in the UI ──
    const creator = await newPage(browser);
    await useSession(creator.page, creatorApi);
    for (const c of [acceptMe, declineMe]) {
      await creator.page.goto(`/creator/campaigns/${c.id}`);
      await creator.page.getByRole('button', { name: 'Apply to join' }).first().click();
      const dialog = creator.page.getByRole('dialog', { name: /Apply/ });
      await dialog.getByLabel('Why are you a good fit?').fill('I clip podcasts every day.');
      await dialog.getByLabel('Which channel will you post on?').fill('YouTube');
      await dialog.getByRole('button', { name: 'Send application' }).click();
      await expect(
        creator.page.getByText('Application sent. The brand will review it.'),
      ).toBeVisible();
    }

    // ── Brand reviews: accept one, decline the other with a reason ──
    const brand = await newPage(browser);
    await useSession(brand.page, owner.c);
    await brand.page.goto(`/brand/campaigns/${acceptMe.id}/applications`);
    await brand.page
      .getByRole('button', { name: /^Accept application from/ })
      .first()
      .click();
    await expect(brand.page.getByText('No pending applications')).toBeVisible();

    const reason = 'Your recent clips do not match our audience yet.';
    await brand.page.goto(`/brand/campaigns/${declineMe.id}/applications`);
    await brand.page
      .getByRole('button', { name: /^Decline application from/ })
      .first()
      .click();
    const decline = brand.page.getByRole('dialog', { name: /^Decline the application from/ });
    await expect(decline).toBeVisible();
    await decline.getByLabel('Reason (optional)').fill(reason);
    await decline.getByRole('button', { name: 'Decline application' }).click();
    await expect(decline).toBeHidden();
    await expect(brand.page.getByText('No pending applications')).toBeVisible();
    await brand.page.getByLabel('Show').selectOption('DECLINED');
    await expect(brand.page.getByText(reason)).toBeVisible();
    await brand.ctx.close();

    // ── Accept created the membership atomically (A2): ACTIVE, read back through the API ──
    const membership = await (await creatorApi.get(`/campaigns/${acceptMe.id}/membership`)).json();
    expect(membership.data?.membership?.status).toBe('ACTIVE');

    // ── Creator sees both decisions and the notifications in the UI ──
    const p = creator.page;
    await p.goto('/creator/applications');
    const accepted = p.getByRole('listitem').filter({ hasText: acceptMe.title });
    const declined = p.getByRole('listitem').filter({ hasText: declineMe.title });
    await expect(accepted.getByText('Accepted', { exact: true })).toBeVisible();
    await expect(declined.getByText('Declined', { exact: true })).toBeVisible();
    await expect(declined.getByText(`Reason from the brand: ${reason}`)).toBeVisible();
    await p.getByRole('button', { name: 'Declined', exact: true }).click();
    await expect(declined).toBeVisible();
    await expect(accepted).toHaveCount(0);

    await expect(p.getByRole('link', { name: /^Notifications, \d+ unread$/ })).toBeVisible();
    await p.goto('/creator/notifications');
    const acceptedNote = p
      .getByRole('listitem')
      .filter({ hasText: 'Application accepted' })
      .filter({ hasText: acceptMe.title });
    const declinedNote = p
      .getByRole('listitem')
      .filter({ hasText: 'Application declined' })
      .filter({ hasText: declineMe.title });
    await expect(acceptedNote).toBeVisible();
    await expect(declinedNote).toBeVisible();
    await expect(acceptedNote.getByText('Unread:')).toBeAttached();
    await acceptedNote.getByRole('button', { name: 'Mark read' }).click();
    await expect(acceptedNote.getByText('Unread:')).toHaveCount(0);

    // The accepted campaign is now in My campaigns; the declined one is not.
    await p.goto('/creator/campaigns');
    await expect(p.getByRole('listitem').filter({ hasText: acceptMe.title })).toBeVisible();
    await expect(p.getByRole('listitem').filter({ hasText: declineMe.title })).toHaveCount(0);
    await creator.ctx.close();
  });
});
