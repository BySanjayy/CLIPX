import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { config } from 'dotenv';
import pg from 'pg';

config({ path: '../../.env', quiet: true });

/** Reads the verification token the API wrote to the outbox (the worker would email it). */
async function verificationToken(email: string): Promise<string> {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const r = await client.query<{ token: string }>(
      `SELECT payload->>'token' AS token FROM outbox_events WHERE topic = 'email.verification_requested' AND payload->>'email' = $1 ORDER BY created_at DESC LIMIT 1`,
      [email],
    );
    return r.rows[0]!.token;
  } finally {
    await client.end();
  }
}

test('signed-out users are sent to login from app shells', async ({ page }) => {
  await page.goto('/creator/settings');
  await expect(page).toHaveURL(/\/login\?next=%2Fcreator%2Fsettings/);
});

test('login shows one generic error for bad credentials', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('nobody-e2e@example.com');
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert').first()).toContainText(
    'The email or password is incorrect.',
  );
});

test('creator signs up, verifies email, lands in the dark creator shell, and logs out', async ({
  page,
}) => {
  const email = `e2e-${Date.now()}@example.com`;
  await page.goto('/register/creator');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('You must accept the terms to continue')).toBeVisible();

  await page.getByLabel('Your name').fill('E2E Creator');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('correct horse battery staple');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  await page.goto(`/verify-email?token=${encodeURIComponent(await verificationToken(email))}`);
  await expect(page.getByText('Your email is verified')).toBeVisible();

  await page.goto('/login?next=/creator/settings');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('correct horse battery staple');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/creator\/settings$/);
  await expect(page.locator('[data-theme="dark"]').first()).toBeVisible();
  await expect(page.getByText('This device')).toBeVisible();

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    results.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map(
        (v) =>
          `${v.id}: ${v.nodes.map((n) => n.target.join(' ') + ' ' + (n.any[0]?.message ?? '')).join(' | ')}`,
      ),
  ).toEqual([]);

  // Theme preference is saved to the account (D-007).
  await page.getByRole('button', { name: 'Light' }).click();
  await expect(page.locator('[data-theme="light"]').first()).toBeVisible();

  await page.goto('/creator/wallet');
  await expect(page.getByText('Not available yet')).toBeVisible();

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/creator');
  await expect(page).toHaveURL(/\/login/);
});
