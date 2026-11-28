import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { PASSWORD, uniqueEmail, useSession, verifiedUser } from './helpers';
import { brandOwner, seedActiveCampaign, tag } from './seed';

/**
 * D-035 (PERMISSIONS_MATRIX §4.1 / §4.2, MS §38):
 * 1. a brand moderator (no analytics:read) sees no budget, funding, activity, export or
 *    dashboard figures, and the screens never call those endpoints (they answer 403);
 * 2. a risk reviewer (admin:campaigns:suspend only) sees the suspendable states, can suspend
 *    with a reason, and is never offered approve, reject or reinstate;
 * 3. every admin decision needs a reason: an empty or blank one is refused in the UI and by
 *    the API (400 VALIDATION_FAILED, details.fields.reason).
 *
 * Needs the API with ADMIN_APPROVALS_ENABLED=true (playwright.config.ts). Staff and organization
 * roles are granted in PostgreSQL because no API grants them. Browser pages reuse the API
 * clients' sessions (useSession) to stay under the per-IP auth limits (D-019, D-034).
 */

const BUDGET_TEXT =
  'Budget and funding figures are visible to organization owners, admins and analysts.';
const ACTIVITY_TEXT =
  'Campaign activity and change history are visible to organization owners, admins and analysts.';
const EXPORT_TEXT =
  'The creator export (CSV) is available to organization owners, admins and analysts.';
const DASHBOARD_TEXT = 'Dashboard figures are visible to organization owners, admins and analysts.';
/** SUSPENSION_VISIBLE_STATUSES in @clipx/contracts (SUSPENDABLE_STATUSES + SUSPENDED). */
const SUSPENSION_VISIBLE = [
  'PENDING_REVIEW',
  'APPROVED',
  'FUNDING_REQUIRED',
  'SCHEDULED',
  'ACTIVE',
  'PAUSED',
  'SUBMISSIONS_CLOSED',
  'SETTLING',
  'SUSPENDED',
];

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

async function addOrgMember(orgId: string, email: string, role: string) {
  const r = await sql(
    `INSERT INTO organization_members (id, organization_id, user_id, role_id, updated_at)
     SELECT gen_random_uuid(), $1, u.id, r.id, now() FROM users u, roles r
     WHERE u.email = $2 AND r.key = $3`,
    [orgId, email, role],
  );
  if (r.rowCount !== 1) throw new Error(`could not add ${email} as ${role}`);
}

/** One brand owner for the file (fewer registrations and logins from this IP). */
let ownerP: ReturnType<typeof brandOwner> | undefined;
const sharedOwner = () => (ownerP ??= brandOwner('E2E Permissions Co'));

/** Records browser calls to endpoints that need analytics:read (D-035). */
function watchRestrictedCalls(page: Page): string[] {
  const hits: string[] = [];
  const restricted =
    /^\/api\/v1\/(campaigns\/[^/]+\/(budget|budget-history|pricing-estimate|activity|export|analytics)|organizations\/[^/]+\/(dashboard|activity))$/;
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname;
    if (restricted.test(path)) hits.push(`${r.method()} ${path}`);
  });
  return hits;
}

test('a brand moderator sees explanations instead of budget, funding, activity, export and dashboard', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const owner = await sharedOwner();
  const title = `E2E Moderator Draft ${tag()}`;
  const created = await owner.c.post(
    '/campaigns',
    { organizationId: owner.orgId, title },
    { 'Idempotency-Key': `perm-draft-${tag()}` },
  );
  expect(created.status(), await created.text()).toBe(201);
  const draft = (await created.json()).data as { id: string; version: number };
  const csrf = (await (await owner.c.get('/auth/csrf')).json()).data.csrfToken as string;
  const patched = await owner.c.ctx.patch(`/api/v1/campaigns/${draft.id}`, {
    data: { requestedRewardBudgetMinor: '5000000' },
    headers: { 'X-CSRF-Token': csrf, 'If-Match': `"${draft.version}"` },
  });
  expect(patched.status(), await patched.text()).toBe(200);

  const moderatorEmail = uniqueEmail('perm-moderator');
  const moderator = await verifiedUser(moderatorEmail);
  await addOrgMember(owner.orgId, moderatorEmail, 'brand_moderator');
  expect(
    (await moderator.post('/me/workspaces/switch', { organizationId: owner.orgId })).status(),
  ).toBe(200);

  // The API refuses the budget figures for this role (403), and the campaign detail
  // withholds them (restricted).
  const budget = await moderator.get(`/campaigns/${draft.id}/budget`);
  expect(budget.status()).toBe(403);
  expect((await budget.json()).error.code).toBe('PERMISSION_DENIED');
  const detail = (await (await moderator.get(`/campaigns/${draft.id}`)).json()).data;
  expect(detail.budget).toMatchObject({
    restricted: true,
    requestedRewardBudgetMinor: null,
    funding: null,
  });

  await useSession(page, moderator);
  const calls = watchRestrictedCalls(page);

  // ── Campaign detail: explanations, no figures, no Activity tab ──
  await page.goto(`/brand/campaigns/${draft.id}`);
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  // Level 2: the cards (the campaign summary below has its own level-3 "Budget" section).
  const funding = page
    .getByRole('heading', { level: 2, name: 'Funding', exact: true })
    .locator('..');
  await expect(funding.getByText(BUDGET_TEXT)).toBeVisible();
  const budgetCard = page
    .getByRole('heading', { level: 2, name: 'Budget', exact: true })
    .locator('..');
  await expect(budgetCard.getByText(BUDGET_TEXT)).toBeVisible();
  await expect(page.getByText('₹50,000.00')).toHaveCount(0);
  // The summary's requested-budget row explains too, instead of "Not set".
  const summaryBudget = page
    .getByRole('heading', { level: 3, name: 'Budget', exact: true })
    .locator('..')
    .locator('..');
  await expect(summaryBudget.getByText(BUDGET_TEXT)).toBeVisible();
  await expect(page.getByText(ACTIVITY_TEXT)).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Activity' })).toHaveCount(0);
  // A deep link to the activity tab falls back to the overview.
  await page.goto(`/brand/campaigns/${draft.id}?tab=activity`);
  await expect(page.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  // ── Creators tab: no CSV export action, a short explanation instead ──
  await page.getByRole('tab', { name: 'Creators' }).click();
  await expect(page.getByText(EXPORT_TEXT)).toBeVisible();
  await expect(page.getByRole('button', { name: /Export creators/ })).toHaveCount(0);

  // ── Campaign list: the budget column says "Restricted" ──
  await page.goto('/brand/campaigns');
  const row = page.getByRole('article').filter({ hasText: title });
  await expect(row).toContainText('Restricted');
  await expect(row).not.toContainText('₹50,000.00');

  // ── Brand dashboard: explanation plus navigation, no dashboard request ──
  await page.goto('/brand');
  await expect(page.getByRole('heading', { level: 1, name: 'Brand dashboard' })).toBeVisible();
  await expect(page.getByText(DASHBOARD_TEXT, { exact: false })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to campaigns' })).toBeVisible();
  await page.waitForLoadState('networkidle');

  expect(calls, 'requests to endpoints this role cannot read').toEqual([]);
});

test('a risk reviewer sees only suspendable states and suspends with a reason, nothing else', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const owner = await sharedOwner();
  const campaign = await seedActiveCampaign(owner, `E2E Suspend ${tag()}`);
  const reviewerEmail = uniqueEmail('perm-risk');
  const reviewer = await verifiedUser(reviewerEmail);
  await grantPlatformRole(reviewerEmail, 'risk_reviewer');

  // API: other states are refused for a suspend-only role; approve needs admin:campaigns:review.
  const completed = await reviewer.get('/admin/campaigns?status=COMPLETED');
  expect(completed.status()).toBe(403);
  expect((await reviewer.get('/admin/campaigns?status=ACTIVE')).status()).toBe(200);
  const approve = await reviewer.post(`/admin/campaigns/${campaign.id}/approve`, {
    expectedVersion: 1,
    reason: 'Not allowed for this role.',
  });
  expect(approve.status()).toBe(403);
  expect((await approve.json()).error.code).toBe('PERMISSION_DENIED');

  await useSession(page, reviewer);
  await page.goto('/admin/campaigns');
  await expect(page.getByRole('heading', { level: 1, name: 'Campaign review' })).toBeVisible();
  const status = page.getByLabel('Status', { exact: true });
  await expect(status).toBeVisible();
  expect(
    await status.locator('option').evaluateAll((os) => os.map((o) => o.getAttribute('value'))),
  ).toEqual(SUSPENSION_VISIBLE);
  await expect(page.getByText(/Your role can suspend campaigns/).first()).toBeVisible();

  // ── The ACTIVE campaign: Suspend only ──
  await page.goto(`/admin/campaigns/${campaign.id}`);
  await expect(page.getByRole('heading', { level: 1, name: campaign.title })).toBeVisible();
  for (const name of ['Approve', 'Reject', 'Reinstate']) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Suspend', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Suspend this campaign?' });
  await expect(dialog).toBeVisible();
  // Without a reason nothing is sent.
  await dialog.getByRole('button', { name: 'Suspend', exact: true }).click();
  await expect(dialog.getByText('Enter a reason')).toBeVisible();
  await dialog.getByLabel(/^Reason/).fill('E2E: misleading reward terms reported by creators.');
  await dialog.getByRole('button', { name: 'Suspend', exact: true }).click();

  // Decisions need a recent password check (D-019); a fresh session is asked for it.
  const reauth = page.getByRole('dialog', { name: 'Confirm your password' });
  const suspended = page.getByText(/Status:\s*Suspended/).first();
  await expect(reauth.or(suspended)).toBeVisible();
  if (await reauth.isVisible()) {
    await reauth.getByLabel('Password').fill(PASSWORD);
    await reauth.getByRole('button', { name: 'Confirm and continue' }).click();
  }
  await expect(suspended).toBeVisible();
  // Suspended: still visible to this role, but reinstating is not offered.
  await expect(page.getByRole('button', { name: 'Reinstate', exact: true })).toHaveCount(0);
  await expect(
    page.getByText('No decision your role can make applies in this state.'),
  ).toBeVisible();

  // The reason is in the audit record.
  const audit = await sql(
    `SELECT metadata->>'reason' AS reason FROM audit_logs
     WHERE entity_id = $1 AND action = 'campaign.suspended' ORDER BY created_at DESC LIMIT 1`,
    [campaign.id],
  );
  expect(audit.rows[0]?.reason).toBe('E2E: misleading reward terms reported by creators.');
});

test('approving with an empty reason shows the reason error, and the API refuses it too', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const owner = await sharedOwner();
  // Inserted in review: an ACTIVE campaign cannot move back to PENDING_REVIEW (status trigger).
  const campaign = await seedActiveCampaign(
    owner,
    `E2E Approve Reason ${tag()}`,
    'PUBLIC',
    'PENDING_REVIEW',
  );
  const adminEmail = uniqueEmail('perm-admin');
  const admin = await verifiedUser(adminEmail);
  await grantPlatformRole(adminEmail, 'platform_admin');

  await useSession(page, admin);
  await page.goto(`/admin/campaigns/${campaign.id}`);
  await expect(page.getByRole('heading', { level: 1, name: campaign.title })).toBeVisible();
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Approve this campaign?' });
  const note = dialog.getByLabel(/Review note/);
  for (const value of ['', '   ']) {
    await note.fill(value);
    await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(dialog.getByText('Enter a reason')).toBeVisible();
    await expect(note).toHaveAttribute('aria-invalid', 'true');
  }
  // Nothing was sent: no password prompt, still in review.
  await expect(page.getByRole('dialog', { name: 'Confirm your password' })).toBeHidden();
  await dialog.getByRole('button', { name: 'Go back' }).click();
  await expect(page.getByText(/Status:\s*In review/).first()).toBeVisible();

  // API: after the password check the body is validated; a blank reason is a field error.
  expect((await admin.post('/auth/reauthenticate', { password: PASSWORD })).status()).toBe(200);
  const current = (await (await admin.get(`/campaigns/${campaign.id}`)).json()).data as {
    version: number;
  };
  const blank = await admin.post(`/admin/campaigns/${campaign.id}/approve`, {
    expectedVersion: current.version,
    reason: '   ',
  });
  expect(blank.status()).toBe(400);
  const body = await blank.json();
  expect(body.error.code).toBe('VALIDATION_FAILED');
  expect(body.error.details.fields.reason).toBeTruthy();
});
