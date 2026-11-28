import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { outboxToken, PASSWORD, uniqueEmail, useSession, verifiedUser } from './helpers';
import { setFlag, tag } from './seed';

/**
 * Phase 2 acceptance criterion 2 (brand journey, one continuous run in the browser) and the
 * simulated-funding labels of criterion 23: register a brand organization, add a brand, build
 * a campaign in eight autosaved steps, reload and find the identical draft, submit, an admin
 * approves (with re-authentication), simulated funding (labelled), publish with a start time
 * in the past, the scheduling job activates it, it is visible on /discover, pause, resume and
 * close submissions.
 *
 * The scheduling job runs once through the worker CLI (apps/worker/src/run-once.ts) with
 * APP_ENV=test and SANDBOX_FUNDING_ENABLED=true; DATABASE_URL comes from the repo .env, the
 * same file the API start script reads. The long-running worker must NOT run during e2e.
 */
const SIMULATED_LABEL = 'Simulated — test only, no money moved';
// Playwright runs from apps/web (like the '../../.env' path in helpers.ts).
const WORKER_DIR = resolve(process.cwd(), '../worker');

async function sql(text: string, params: unknown[] = []) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return await client.query(text, params);
  } finally {
    await client.end();
  }
}

async function grantPlatformRole(email: string, role: string) {
  const r = await sql(
    `INSERT INTO user_roles (id, user_id, role_id)
     SELECT gen_random_uuid(), u.id, r.id FROM users u, roles r WHERE u.email = $1 AND r.key = $2`,
    [email, role],
  );
  if (r.rowCount !== 1) throw new Error(`could not grant ${role} to ${email}`);
}

/** Runs ONE named worker job once (built CLI, or the TypeScript source through tsx). */
function runJobOnce(job: string): { job: string; processed: number } {
  const env = { ...process.env, APP_ENV: 'test', SANDBOX_FUNDING_ENABLED: 'true' };
  const dist = join(WORKER_DIR, 'dist', 'run-once.js');
  const args = existsSync(dist)
    ? ['--env-file-if-exists=../../.env', dist, job]
    : [
        '--env-file-if-exists=../../.env',
        '--import',
        'tsx',
        join(WORKER_DIR, 'src', 'run-once.ts'),
        job,
      ];
  const out = execFileSync(process.execPath, args, { cwd: WORKER_DIR, env, encoding: 'utf8' });
  return JSON.parse(out.trim().split('\n').pop()!) as { job: string; processed: number };
}

async function login(page: Page, email: string, next: string) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL((u) => u.pathname === next.split('?')[0]);
}

/** datetime-local value in IST, `hours` from now (whole hour). */
function istInput(hours: number): string {
  const t = new Date(Date.now() + hours * 3_600_000 + 330 * 60_000);
  t.setUTCMinutes(0, 0, 0);
  return t.toISOString().slice(0, 16);
}

const STEPS = [
  'Basic information',
  'Content type',
  'Reward model',
  'Requirements',
  'Budget',
  'Schedule',
  'Visibility',
] as const;

/** Every form control of the current builder step, keyed by its label (value or checked). */
function stepValues(page: Page) {
  return page.evaluate(() => {
    const out: Record<string, string | boolean> = {};
    const form = document.querySelector('main fieldset');
    if (!form) return out;
    form.querySelectorAll<HTMLInputElement>('input, select, textarea').forEach((el, i) => {
      const label =
        el.labels?.[0]?.innerText.split('\n')[0]?.trim() ||
        el.getAttribute('aria-label') ||
        el.name ||
        `#${i}`;
      const key = `${el.tagName.toLowerCase()}:${label}`;
      out[key] = el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value;
    });
    return out;
  });
}

test.describe.serial('brand journey (criterion 2)', () => {
  test.beforeAll(async () => setFlag('sandbox.funding', true));

  test('brand journey: org + brand, 8-step builder with autosave, reload resumes, submit, admin approves, simulated funding, publish, job activates, discover, pause, resume, close submissions', async ({
    browser,
  }) => {
    test.setTimeout(360_000);
    const t = tag();
    const ownerEmail = uniqueEmail('bj-owner');
    const adminEmail = uniqueEmail('bj-admin');
    const orgName = `E2E Journey Foods ${t}`;
    const brandName = `E2E Masala ${t}`;
    const title = `E2E Journey Monsoon ${t}`;
    const adminApi = await verifiedUser(adminEmail);
    await grantPlatformRole(adminEmail, 'platform_admin');

    const brandContext = await browser.newContext();
    const page = await brandContext.newPage();

    // ── Register the brand organization and verify the email in the browser ──
    await page.goto('/register/brand');
    await page.getByLabel('Your name').fill('E2E Journey Owner');
    await page.getByLabel('Brand or company name').fill(orgName);
    await page.getByLabel('Email').fill(ownerEmail);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    const token = await outboxToken('email.verification_requested', ownerEmail);
    await page.goto(`/verify-email?token=${encodeURIComponent(token)}`);
    await expect(page.getByText('Your email is verified')).toBeVisible();

    // ── Add a brand to the organization ──
    await login(page, ownerEmail, '/brand/organizations');
    await page.getByLabel('Brand name').fill(brandName);
    await page.getByLabel('Website (optional)').fill('https://example.com');
    await page.getByRole('button', { name: 'Add brand' }).click();
    await expect(page.getByRole('heading', { level: 3, name: brandName })).toBeVisible();

    // ── Builder: create the draft, then eight steps with autosave (PATCH + If-Match) ──
    const autosave = page.locator('#autosave-status');
    const saved = () => expect(autosave).toHaveText('All changes saved', { timeout: 15_000 });
    let campaignId = '';
    const edit = async (fill: () => Promise<void>) => {
      const patch = page.waitForResponse(
        (r) =>
          r.request().method() === 'PATCH' && r.url().endsWith(`/api/v1/campaigns/${campaignId}`),
        { timeout: 15_000 },
      );
      await fill();
      const res = await patch;
      expect(res.request().headers()['if-match']).toMatch(/^"\d+"$/);
      expect(res.status()).toBe(200);
      await saved();
    };
    const nextStep = async (label: string) => {
      await page.getByRole('button', { name: 'Next step' }).click();
      await expect(page.getByRole('heading', { name: new RegExp(label) })).toBeVisible();
      await saved();
    };

    await page.goto('/brand/campaigns/new');
    await page.getByLabel('Campaign title').fill(title);
    await page.getByRole('button', { name: 'Create draft' }).click();
    await expect(page).toHaveURL(/\/brand\/campaigns\/[0-9a-f-]{36}\/edit/);
    campaignId = /campaigns\/([0-9a-f-]{36})\/edit/.exec(page.url())![1]!;
    await expect(page.getByRole('heading', { name: /Basic information/ })).toBeVisible();

    await edit(async () => {
      await page.getByLabel('Brand', { exact: true }).selectOption({ label: brandName });
      await page.getByLabel('Short description').fill('Cut 30-second clips from our recipes.');
      await page
        .getByLabel('Full description')
        .fill('Use the long-form recipe videos. Keep our logo visible.');
      await page.getByLabel('Campaign objective').fill('Awareness for the monsoon menu.');
    });
    await nextStep('Content type');
    await edit(() => page.getByRole('radio', { name: 'Clipping' }).check());
    await nextStep('Reward model');
    await edit(async () => {
      await page.getByRole('radio', { name: 'CPM (per 1,000 views)' }).check();
      await page.getByLabel('Rate per 1,000 views (₹)', { exact: true }).fill('250');
      await page.getByLabel('Maximum per submission (₹)', { exact: true }).fill('5000');
      await page.getByLabel('Per-creator cap (₹)', { exact: true }).fill('20000');
      await page.getByLabel('Minimum eligible views', { exact: true }).fill('1000');
    });
    await nextStep('Requirements');
    await edit(async () => {
      await page.getByRole('checkbox', { name: 'YouTube' }).check();
      await page.getByLabel('Minimum video duration (seconds)').fill('15');
      await page.getByLabel('Maximum video duration (seconds)').fill('60');
      await page.getByLabel('Required hashtags').fill('monsoonmenu, ad');
      await page.getByLabel('Languages').fill('Hindi, English');
      await page.getByLabel('Content rights').fill('The brand may repost clips on its channels.');
    });
    await nextStep('Budget');
    await edit(() => page.getByLabel('Reward budget (₹)').fill('50000'));
    await nextStep('Schedule');
    // A start time in the past: publishing makes it due, so the scheduling job activates it.
    await edit(async () => {
      await page.getByLabel('Start date and time (IST)').fill(istInput(-1));
      await page.getByLabel('End date and time (IST)').fill(istInput(30 * 24));
      await page.getByLabel('Submission deadline (IST)').fill(istInput(20 * 24));
    });
    await nextStep('Visibility');
    // Public is listed on /discover; a new draft may already default to it.
    const publicRadio = page.getByRole('radio', { name: 'Public' });
    if (!(await publicRadio.isChecked())) await edit(() => publicRadio.check());
    await expect(publicRadio).toBeChecked();

    // ── Reload resumes the identical draft: every control of steps 1-7, before and after ──
    const steps = page.getByRole('navigation', { name: 'Campaign builder steps' });
    const before: Record<string, unknown> = {};
    for (const [i, label] of STEPS.entries()) {
      await steps.getByRole('button', { name: new RegExp(`^${i + 1}\\. ${label}`) }).click();
      await expect(page.getByRole('heading', { name: new RegExp(label) })).toBeVisible();
      before[label] = await stepValues(page);
    }
    await saved();
    await page.reload();
    for (const [i, label] of STEPS.entries()) {
      await steps.getByRole('button', { name: new RegExp(`^${i + 1}\\. ${label}`) }).click();
      await expect(page.getByRole('heading', { name: new RegExp(label) })).toBeVisible();
      // Option lists (brands, categories) load after the form, so poll until they settle.
      await expect
        .poll(() => stepValues(page), { message: `step ${i + 1} after reload`, timeout: 10_000 })
        .toEqual(before[label]);
    }
    // The snapshots hold what was typed, so the comparison above is not vacuous.
    expect(before['Basic information']).toMatchObject({
      'input:Short description': 'Cut 30-second clips from our recipes.',
      'textarea:Full description': 'Use the long-form recipe videos. Keep our logo visible.',
    });
    expect(before['Reward model']).toMatchObject({ 'input:Rate per 1,000 views (₹)': '250' });
    expect(before['Budget']).toMatchObject({ 'input:Reward budget (₹)': '50000' });

    // ── Step 8: acceptances, submit for review ──
    await steps.getByRole('button', { name: /^8\. Review and submit/ }).click();
    await expect(page.getByText('8 of 8 steps complete')).toBeVisible();
    await page.getByRole('checkbox', { name: /hold the rights/ }).check();
    await page.getByRole('checkbox', { name: /campaign policy/ }).check();
    await page.getByRole('checkbox', { name: /commercial terms/ }).check();
    await page.getByRole('button', { name: 'Submit for review' }).click();
    await expect(page).toHaveURL(new RegExp(`/brand/campaigns/${campaignId}$`));
    await expect(page.getByText(/Status:\s*In review/).first()).toBeVisible();
    await expect(page.getByText(`Brand: ${brandName}`)).toBeVisible();

    // ── Admin (platform_admin, another user) approves after re-authenticating ──
    const adminContext = await browser.newContext();
    const admin = await adminContext.newPage();
    await useSession(admin, adminApi);
    await admin.goto(`/admin/campaigns/${campaignId}`);
    await expect(admin.getByRole('heading', { name: title })).toBeVisible();
    await admin.getByRole('button', { name: 'Approve' }).click();
    // Every admin decision needs a reason (MS §38, D-035); for approve it is the brand's review note.
    const approveDialog = admin.getByRole('dialog', { name: 'Approve this campaign?' });
    await approveDialog.getByLabel(/Review note/).fill('Brief, rights and reward rules checked.');
    await approveDialog.getByRole('button', { name: 'Approve' }).click();
    const reauth = admin.getByRole('dialog', { name: 'Confirm your password' });
    await expect(reauth).toBeVisible();
    await reauth.getByLabel('Password').fill(PASSWORD);
    await reauth.getByRole('button', { name: 'Confirm and continue' }).click();
    await expect(admin.getByText(/Status:\s*Funding required/).first()).toBeVisible();

    // ── Brand: simulated funding, labelled next to the amount ──
    await page.reload();
    await expect(page.getByText(/Status:\s*Funding required/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled();
    await page.getByRole('button', { name: 'Record simulated funding (test environment)' }).click();
    const funding = page.getByRole('heading', { name: 'Funding', exact: true }).locator('..');
    await expect(funding.getByText('₹50,000.00')).toBeVisible();
    await expect(funding.getByText(SIMULATED_LABEL)).toBeVisible();
    await page.getByRole('tab', { name: 'Activity' }).click();
    await expect(
      page.getByText('Simulated funding recorded (test only, no money moved)').first(),
    ).toBeVisible();
    await page.getByRole('tab', { name: 'Overview' }).click();

    // The admin's view of the same campaign carries the label next to the amount too.
    await admin.reload();
    const adminFunding = admin.getByText(/^Funding:/);
    await expect(adminFunding).toContainText('₹50,000.00');
    await expect(adminFunding.getByText(SIMULATED_LABEL)).toBeVisible();
    await adminContext.close();

    // ── Publish with a past start time → SCHEDULED; the job activates it (C7) ──
    await expect(
      page.getByText(/the start time has not been set or has passed/).first(),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(page.getByText(/Status:\s*Scheduled/).first()).toBeVisible();
    const run = runJobOnce('campaign-scheduling');
    expect(run.job).toBe('campaign-scheduling');
    expect(run.processed).toBeGreaterThanOrEqual(1);
    const row = await sql('SELECT status FROM campaigns WHERE id = $1', [campaignId]);
    expect(row.rows[0]?.status).toBe('ACTIVE');
    await page.reload();
    await expect(page.getByText(/Status:\s*Active/).first()).toBeVisible();

    // ── Visible on /discover (public) with the simulated-funding label on the card ──
    const visitor = await browser.newContext();
    const pub = await visitor.newPage();
    await pub.goto(`/discover?search=${encodeURIComponent(t)}`);
    const card = pub.getByRole('article').filter({ hasText: title });
    await expect(pub.getByRole('link', { name: title })).toBeVisible();
    await expect(card.getByText(/Simulated funding:\s*₹50,000/)).toBeVisible();
    await expect(card.getByText(SIMULATED_LABEL)).toBeVisible();
    await pub.getByRole('link', { name: title }).click();
    await expect(pub.getByRole('heading', { level: 1, name: title })).toBeVisible();
    const fundingRow = pub.getByText('Simulated funding', { exact: true }).locator('..');
    await expect(fundingRow).toContainText('₹50,000');
    await expect(fundingRow.getByText(SIMULATED_LABEL)).toBeVisible();
    await visitor.close();

    // The creator workspace detail shows the same labelled amount.
    const creatorEmail = uniqueEmail('bj-creator');
    const creatorApi = await verifiedUser(creatorEmail);
    const creatorContext = await browser.newContext();
    const creator = await creatorContext.newPage();
    await useSession(creator, creatorApi);
    await creator.goto(`/creator/campaigns/${campaignId}`);
    await expect(creator.getByRole('heading', { level: 1, name: title })).toBeVisible();
    const creatorFunding = creator.getByText('Simulated funding', { exact: true }).locator('..');
    await expect(creatorFunding).toContainText('₹50,000');
    await expect(creatorFunding.getByText(SIMULATED_LABEL)).toBeVisible();
    await creatorContext.close();

    // ── Pause, resume, close submissions through the UI ──
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByText(/Status:\s*Paused/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(page.getByText(/Status:\s*Active/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Close submissions' }).click();
    const confirm = page.getByRole('dialog', { name: 'Close submissions?' });
    await confirm.getByRole('button', { name: 'Close submissions' }).click();
    await expect(page.getByText(/Status:\s*Submissions closed/).first()).toBeVisible();
    await page.reload();
    await expect(page.getByText(/Status:\s*Submissions closed/).first()).toBeVisible();
    const finalRow = await sql('SELECT status FROM campaigns WHERE id = $1', [campaignId]);
    expect(finalRow.rows[0]?.status).toBe('SUBMISSIONS_CLOSED');
    await brandContext.close();
  });
});
