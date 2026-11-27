import { expect, test, type Page } from '@playwright/test';
import { PASSWORD, uniqueEmail, verifiedUser } from './helpers';
import { brandOwner, seedActiveCampaign, setFlag, tag } from './seed';

/**
 * Phase 2 acceptance criteria 1 (creator journey) and 3 (applicant review), end to end in the
 * browser. Platform connections are SIMULATED (D-023): the API runs with
 * SANDBOX_PLATFORM_CONNECTIONS_ENABLED (test only) and this spec turns the
 * `sandbox.platform_connections` flag on, then off again so other specs see it off.
 */
async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL(/\/(creator|brand)/);
}

test.describe.serial('creator and brand journeys with a simulated platform connection', () => {
  test.beforeAll(async () => setFlag('sandbox.platform_connections', true));
  test.afterAll(async () => setFlag('sandbox.platform_connections', false));

  test('creator: connect (simulated), discover, join, see it in my campaigns, save/unsave, apply, withdraw', async ({
    page,
  }) => {
    const owner = await brandOwner();
    const open = await seedActiveCampaign(owner, `Open journey ${tag()}`);
    const appOnly = await seedActiveCampaign(owner, `Apply journey ${tag()}`, 'APPLICATION_ONLY');
    const email = uniqueEmail('journey-creator');
    await verifiedUser(email);
    await login(page, email);

    // Simulated connection: labelled, no account data.
    await page.goto('/creator/settings/preferences');
    await page.getByRole('button', { name: /Add simulated connection for YouTube/ }).click();
    await expect(page.getByText(/Simulated connection/).first()).toBeVisible();

    // Discover with a URL-persisted search, then open the detail page and join.
    await page.goto(`/creator/discover?search=${encodeURIComponent(open.title)}`);
    await expect(page.getByRole('link', { name: open.title })).toBeVisible();
    await page.getByRole('button', { name: `Save ${open.title}` }).click();
    await expect(page.getByRole('button', { name: `Save ${open.title}` })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: `Save ${open.title}` }).click();
    await expect(page.getByRole('button', { name: `Save ${open.title}` })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await page.goto(`/campaigns/${open.slug}`);
    await page.getByRole('button', { name: 'Join campaign' }).first().click();
    await expect(page.getByText(/joined/i).first()).toBeVisible();
    await page.goto('/creator/campaigns');
    await expect(page.getByText(open.title).first()).toBeVisible();

    // Application-only campaign: apply, then withdraw.
    await page.goto(`/campaigns/${appOnly.slug}`);
    await page.getByRole('button', { name: 'Apply to join' }).first().click();
    await page
      .getByLabel('Why are you a good fit?')
      .fill('I post weekly highlight clips for this niche.');
    await page.getByLabel('Which channel will you post on?').fill('My YouTube channel');
    await page.getByRole('button', { name: 'Send application' }).click();
    await expect(page.getByText('Application sent. The brand will review it.')).toBeVisible();
    await page.goto('/creator/applications');
    await expect(page.getByText(appOnly.title).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Withdraw', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Withdraw', exact: true }).first().click();
    await page.getByRole('button', { name: 'Withdraw application' }).click();
    await expect(page.getByText(/Withdrawn/).first()).toBeVisible();
  });

  test('applicant review: creator applies, brand accepts in the review screen, creator is a member', async ({
    page,
  }) => {
    const owner = await brandOwner('E2E Review Co');
    const campaign = await seedActiveCampaign(owner, `Review journey ${tag()}`, 'APPLICATION_ONLY');
    const email = uniqueEmail('journey-applicant');
    const creator = await verifiedUser(email);
    const conn = await creator.post('/sandbox/platform-connections', { platform: 'YOUTUBE' });
    expect(conn.status()).toBe(201);
    const applied = await creator.post(
      `/campaigns/${campaign.id}/applications`,
      { message: 'I clip podcasts daily.', answers: ['YouTube'] },
      { 'Idempotency-Key': `journey-${tag()}` },
    );
    expect(applied.status(), await applied.text()).toBe(201);

    await login(page, owner.email);
    await page.goto(`/brand/campaigns/${campaign.id}/applications`);
    await page
      .getByRole('button', { name: /^Accept application from/ })
      .first()
      .click();
    // The decision is persisted server-side: the creator becomes an ACTIVE member.
    await expect
      .poll(
        async () =>
          (await (await creator.get(`/campaigns/${campaign.id}/membership`)).json()).data
            ?.membership?.status,
        {
          timeout: 10_000,
        },
      )
      .toBe('ACTIVE');
    const notes = await (await creator.get('/notifications')).json();
    expect(notes.data.map((n: { type: string }) => n.type)).toContain('application_accepted');
  });
});
