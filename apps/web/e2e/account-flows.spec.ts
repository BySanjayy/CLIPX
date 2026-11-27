import { expect, test, type Page } from '@playwright/test';
import { outboxToken, PASSWORD, uniqueEmail, verifiedUser } from './helpers';

async function login(page: Page, email: string, password: string, next?: string) {
  await page.goto(next ? `/login?next=${encodeURIComponent(next)}` : '/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
}

test('password reset from the browser: request, single-use link, new password works', async ({
  page,
}) => {
  const email = uniqueEmail('reset');
  await verifiedUser(email);

  await page.goto('/forgot-password');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByText('If an account exists for this email')).toBeVisible();

  const token = await outboxToken('email.password_reset_requested', email);
  await page.goto(`/reset-password?token=${encodeURIComponent(token)}`);
  await page.getByLabel('New password').fill('my brand new password');
  await page.getByRole('button', { name: 'Reset password' }).click();
  await expect(page.getByText('Your password was reset')).toBeVisible();

  // The link is single use.
  await page.goto(`/reset-password?token=${encodeURIComponent(token)}`);
  await page.getByLabel('New password').fill('yet another password');
  await page.getByRole('button', { name: 'Reset password' }).click();
  await expect(page.getByRole('alert').first()).toContainText('invalid or has expired');

  await login(page, email, PASSWORD);
  await expect(page.getByRole('alert').first()).toContainText(
    'The email or password is incorrect.',
  );
  await login(page, email, 'my brand new password');
  await expect(page).toHaveURL(/\/creator$/);
});

test('password change from the security settings page', async ({ page }) => {
  const email = uniqueEmail('change');
  await verifiedUser(email);
  await login(page, email, PASSWORD, '/creator/settings/security');
  await expect(page).toHaveURL(/\/creator\/settings\/security$/);

  await page.getByLabel('Current password').fill('wrong current password');
  await page.getByLabel('New password').fill('a changed long password');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('alert').first()).toContainText('current password is incorrect');

  await page.getByLabel('Current password').fill(PASSWORD);
  await page.getByLabel('New password').fill('a changed long password');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Password changed.')).toBeVisible();

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await login(page, email, 'a changed long password');
  await expect(page).toHaveURL(/\/creator$/);
});

test('invitation link: signed-out invitee logs in, returns to the link, and joins', async ({
  page,
}) => {
  const ownerEmail = uniqueEmail('owner');
  const inviteeEmail = uniqueEmail('invitee');
  const owner = await verifiedUser(ownerEmail, {
    intent: 'brand',
    organizationName: 'E2E Spice Co',
  });
  await verifiedUser(inviteeEmail);

  const orgs = await (await owner.get('/organizations')).json();
  const orgId = orgs.data[0].id as string;
  const invite = await owner.post(
    `/organizations/${orgId}/invitations`,
    { email: inviteeEmail, role: 'brand_member' },
    { 'Idempotency-Key': `e2e-invite-${Date.now()}` },
  );
  expect(invite.status()).toBe(201);
  const token = await outboxToken('email.organization_invitation', inviteeEmail);

  await page.goto(`/invite/${encodeURIComponent(token)}`);
  await expect(page.getByText('Log in with the invited email address')).toBeVisible();
  await page.getByRole('link', { name: 'Log in to continue' }).click();
  await page.getByLabel('Email').fill(inviteeEmail);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();

  await expect(page).toHaveURL(new RegExp(`/invite/`));
  await expect(page.getByText('You have joined the workspace')).toBeVisible();

  await page.goto('/brand/organizations');
  await expect(page.locator('#main').getByText('E2E Spice Co')).toBeVisible();
  // The joined org is now offered in the workspace switcher too.
  await expect(page.getByRole('option', { name: 'E2E Spice Co' })).toBeAttached();
  await expect(page.getByText('your role: brand member')).toBeVisible();
});
