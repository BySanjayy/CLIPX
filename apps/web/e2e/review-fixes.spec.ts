import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { PASSWORD, outboxToken, uniqueEmail, useSession, verifiedUser } from './helpers';
import { brandOwner, seedActiveCampaign, setFlag, tag } from './seed';

/**
 * Phase 2 final review corrective batch (D-036): R-1 assigned invitations reach the creator,
 * R-3 referral attribution from a share link, R-4 no "Submit for review" the API refuses on a
 * REJECTED campaign, R-5 deactivated stored categories do not block a preferences save, P-1
 * read-only support queue with masked requester email, R-10 dark primary hover contrast.
 *
 * Sign-ups are kept to four (brand owner, two creators, one referred creator): the suite runs
 * from one IP under the per-hour verification limit. Users are shared through session cookies.
 * Simulated platform connections need the `sandbox.platform_connections` flag (reset after).
 */
type Client = Awaited<ReturnType<typeof verifiedUser>>;

async function sql<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

async function grantRole(email: string, role: string) {
  const r = await sql((c) =>
    c.query(
      `INSERT INTO user_roles (id, user_id, role_id)
       SELECT gen_random_uuid(), u.id, r.id FROM users u, roles r WHERE u.email = $1 AND r.key = $2`,
      [email, role],
    ),
  );
  if (r.rowCount !== 1) throw new Error(`could not grant ${role} to ${email}`);
}

async function patch(c: Client, path: string, data: object) {
  const csrf = (await (await c.ctx.get('/api/v1/auth/csrf')).json()).data.csrfToken as string;
  return c.ctx.patch(`/api/v1${path}`, { data, headers: { 'X-CSRF-Token': csrf } });
}

const json = async (r: { json: () => Promise<unknown> }) =>
  (await r.json()) as { data: Record<string, unknown> };

/** WCAG 2.2 contrast of an element's computed text colour on its computed background. */
function computedContrast(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => {
    const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
    };
    const s = getComputedStyle(el);
    const [a, b] = [lum(rgb(s.color)), lum(rgb(s.backgroundColor))];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
}

test.describe.serial('Phase 2 review fixes (D-036)', () => {
  test.beforeAll(async () => setFlag('sandbox.platform_connections', true));
  const categories: string[] = [];
  test.afterAll(async () => {
    await setFlag('sandbox.platform_connections', false);
    if (categories.length)
      await sql((c) =>
        c.query('DELETE FROM campaign_categories WHERE slug = ANY($1)', [categories]),
      );
  });

  let ownerP: ReturnType<typeof brandOwner> | undefined;
  const sharedOwner = () => (ownerP ??= brandOwner('Review Fixes Co'));
  /** The invited creator: a username (for ASSIGNED invitations) and a simulated connection. */
  let creatorAP: Promise<{ c: Client; email: string; handle: string }> | undefined;
  const creatorA = () =>
    (creatorAP ??= (async () => {
      const email = uniqueEmail('rf-invited');
      const c = await verifiedUser(email);
      const handle = `rf_${tag()}`;
      const p = await patch(c, '/creators/me', { handle });
      expect(p.status(), await p.text()).toBe(200);
      const conn = await c.post('/sandbox/platform-connections', { platform: 'YOUTUBE' });
      expect(conn.status(), await conn.text()).toBe(201);
      return { c, email, handle };
    })());
  /** A second creator who is not invited to anything. */
  let creatorBP: Promise<{ c: Client; email: string }> | undefined;
  const creatorB = () =>
    (creatorBP ??= (async () => {
      const email = uniqueEmail('rf-other');
      return { c: await verifiedUser(email), email };
    })());

  test('R-1: assigned invitation: notification link, invitations list, accept, membership; others get 404', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const owner = await sharedOwner();
    const camp = await seedActiveCampaign(owner, `Invite only ${tag()}`);
    await sql((c) =>
      c.query(`UPDATE campaigns SET visibility = 'PRIVATE' WHERE id = $1`, [camp.id]),
    );
    const a = await creatorA();
    const inv = await owner.c.post(`/campaigns/${camp.id}/invitations`, {
      type: 'ASSIGNED',
      creatorHandle: a.handle,
      expiresInDays: 7,
    });
    expect(inv.status(), await inv.text()).toBe(201);

    // The new list endpoint returns the pending ASSIGNED invitation with its campaign.
    const listed = await a.c.get('/creators/me/invitations?limit=20');
    expect(listed.status(), await listed.text()).toBe(200);
    const rows = (await listed.json()).data as {
      type: string;
      status: string;
      expiresAt: string | null;
      campaign: { id: string; title: string };
    }[];
    const row = rows.find((r) => r.campaign.id === camp.id);
    expect(row?.type).toBe('ASSIGNED');
    expect(row?.status).toBe('PENDING');
    expect(row?.expiresAt).toBeTruthy();

    await useSession(page, a.c);
    await page.setViewportSize({ width: 1280, height: 900 });

    // ── Notification carries a link to the creator campaign page ──
    await page.goto('/creator/notifications');
    const notice = page
      .getByRole('listitem')
      .filter({ hasText: 'You are invited to a private campaign' })
      .filter({ hasText: camp.title });
    const viewLink = notice.getByRole('link', { name: /View invitation/ });
    await expect(viewLink).toHaveAttribute('href', `/creator/campaigns/${camp.id}`);

    // ── The invitations screen lists it with its expiry, and opens the campaign ──
    await page.getByRole('link', { name: 'Invitations', exact: true }).first().click();
    await expect(page).toHaveURL(/\/creator\/invitations$/);
    const card = page.getByRole('article', { name: camp.title });
    await expect(card).toBeVisible();
    await expect(card.getByText('Invitation pending')).toBeVisible();
    await expect(card.getByTestId('invitation-expiry')).toContainText('IST');
    await card.getByRole('link', { name: `Open campaign: ${camp.title}` }).click();
    await expect(page).toHaveURL(new RegExp(`/creator/campaigns/${camp.id}$`));

    // ── Accept and join: an ACTIVE membership, and the invitation leaves the list ──
    await page.getByRole('button', { name: 'Accept invitation and join' }).click();
    await expect(
      page.getByRole('button', { name: 'Submit content (opens with tracking)' }),
    ).toBeVisible();
    await expect
      .poll(async () => (await json(await a.c.get(`/campaigns/${camp.id}/membership`))).data)
      .toMatchObject({ membership: { status: 'ACTIVE', joinedVia: 'INVITATION' } });
    await expect
      .poll(async () =>
        (
          (await (await a.c.get('/creators/me/invitations?limit=20')).json()).data as {
            campaign: { id: string };
          }[]
        ).some((r) => r.campaign.id === camp.id),
      )
      .toBe(false);

    // ── A different creator cannot see the private campaign at all ──
    const b = await creatorB();
    expect((await b.c.get(`/campaigns/${camp.id}`)).status()).toBe(404);
  });

  test('R-3: ?ref= survives sign-up and email verification, is claimed once, and is counted', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const a = await creatorA();
    const mine = (await json(await a.c.get('/referrals/me'))).data as unknown as {
      code: string;
      shareLink: string;
      attributedCount: number;
    };
    expect(mine.shareLink).toContain(`/register?ref=${mine.code}`);
    const before = mine.attributedCount;

    // ── Share link → chooser → creator form, the code is kept and explained ──
    await page.context().clearCookies();
    await page.goto(`/register?ref=${mine.code.toLowerCase()}`);
    await expect(page.getByTestId('referral-note')).toContainText(mine.code);
    await page.getByRole('link', { name: /I am a creator or clipper/ }).click();
    await expect(page).toHaveURL(new RegExp(`/register/creator\\?ref=${mine.code}$`));
    await expect(page.getByTestId('referral-note')).toContainText(
      'will be applied after you verify your email',
    );
    const email = uniqueEmail('rf-referred');
    await page.getByLabel('Your name').fill('Referred Creator');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('checkbox', { name: /I agree to the/ }).check();
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

    // ── Verify (same browser), then log in: the app claims the code once ──
    const token = await outboxToken('email.verification_requested', email);
    await page.goto(`/verify-email?token=${encodeURIComponent(token)}`);
    await expect(page.getByText('Your email is verified. You can now log in.')).toBeVisible();
    await expect(page.getByText(`Your referral code ${mine.code}`, { exact: false })).toBeVisible();
    await page.goto('/login');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Log in' }).click();
    await page.waitForURL(/\/creator/);
    await expect(page.getByText(`Referral code ${mine.code} applied.`)).toBeVisible();
    expect(await page.evaluate(() => window.localStorage.getItem('clipx.referral'))).toBeNull();
    await expect
      .poll(async () => (await json(await a.c.get('/referrals/me'))).data.attributedCount)
      .toBe(before + 1);

    // ── Manual entry shows the API's answers (unknown code; same code again is a replay) ──
    await page.goto('/creator/referrals');
    const field = page.getByLabel('Referral code');
    await field.fill('NOTREAL123');
    await page.getByRole('button', { name: 'Apply code' }).click();
    await expect(
      page.getByText('We could not find that referral code.', { exact: false }),
    ).toBeVisible();
    await field.fill(mine.code);
    await page.getByRole('button', { name: 'Apply code' }).click();
    await expect(
      page.getByText('was already recorded for your account', { exact: false }),
    ).toBeVisible();
    expect((await json(await a.c.get('/referrals/me'))).data.attributedCount).toBe(before + 1);

    // ── The referrer sees the count on the referrals screen ──
    await page.context().clearCookies();
    await useSession(page, a.c);
    await page.goto('/creator/referrals');
    await expect(
      page.locator('dt', { hasText: 'Sign-ups attributed' }).locator('xpath=following-sibling::dd'),
    ).toHaveText(String(before + 1));
  });

  test('R-4: a REJECTED campaign shows the note and a disabled submit until a saved change', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const owner = await sharedOwner();
    const draft = await owner.c.post(
      '/campaigns',
      { organizationId: owner.orgId, title: `Rejected ${tag()}` },
      { 'Idempotency-Key': `rf-draft-${tag()}` },
    );
    expect(draft.status(), await draft.text()).toBe(201);
    const id = (await draft.json()).data.id as string;
    const note = 'Describe which clips you want and how long they should be.';
    // DRAFT -> PENDING_REVIEW -> REJECTED: the status trigger refuses a direct jump.
    await sql(async (c) => {
      await c.query(`UPDATE campaigns SET status = 'PENDING_REVIEW' WHERE id = $1`, [id]);
      await c.query(`UPDATE campaigns SET status = 'REJECTED', review_note = $2 WHERE id = $1`, [
        id,
        note,
      ]);
    });

    // The API refuses submit-for-review while the campaign is REJECTED.
    const version = (await json(await owner.c.get(`/campaigns/${id}`))).data.version as number;
    const refused = await owner.c.post(
      `/campaigns/${id}/submit-for-review`,
      {
        expectedVersion: version,
        acceptContentRights: true,
        acceptCampaignPolicy: true,
        acceptCommercialTerms: true,
      },
      { 'Idempotency-Key': `rf-submit-${tag()}` },
    );
    expect(refused.ok()).toBe(false);

    await page.context().clearCookies();
    await useSession(page, owner.c);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/brand/campaigns/${id}/edit?step=review`);
    await expect(page.getByTestId('review-note')).toHaveText(note);
    const submit = page.getByRole('button', { name: 'Submit for review' });
    await expect(submit).toBeDisabled();
    await expect(submit).toHaveAccessibleDescription(/you can submit again after saving a change/);

    // ── Save a change in the builder: the campaign returns to DRAFT and submit is offered ──
    const steps = page.getByRole('navigation', { name: 'Campaign builder steps' });
    await steps.getByRole('button', { name: /^1\./ }).click();
    const saved = page.waitForResponse(
      (r) => r.request().method() === 'PATCH' && r.url().endsWith(`/api/v1/campaigns/${id}`),
    );
    await page.getByLabel('Short description').fill('Short clips from our launch event.');
    expect((await saved).status()).toBe(200);
    await expect(page.locator('#autosave-status')).toHaveText('All changes saved', {
      timeout: 15_000,
    });
    await expect
      .poll(async () => (await json(await owner.c.get(`/campaigns/${id}`))).data.status)
      .toBe('DRAFT');
    await steps.getByRole('button', { name: /^8\./ }).click();
    await expect(page.getByRole('button', { name: 'Submit for review' })).toBeEnabled();
    await expect(page.locator('#submit-rejected-hint')).toHaveCount(0);
  });

  test('R-5: a deactivated stored category is kept, labelled, removable and not re-addable', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const b = await creatorB();
    const slug = `e2e-retired-${tag()}`;
    const name = `Retired ${tag()}`;
    categories.push(slug);
    await sql((c) =>
      c.query(
        `INSERT INTO campaign_categories (id, slug, name, is_active, sort_order)
         VALUES (gen_random_uuid(), $1, $2, true, 9999)`,
        [slug, name],
      ),
    );
    const set = await patch(b.c, '/creators/me/preferences', {
      categories: [slug],
      platforms: ['YOUTUBE'],
    });
    expect(set.status(), await set.text()).toBe(200);
    await sql((c) =>
      c.query('UPDATE campaign_categories SET is_active = false WHERE slug = $1', [slug]),
    );
    const prefs = async () =>
      (await json(await b.c.get('/creators/me/preferences'))).data.categories as string[];

    await page.context().clearCookies();
    await useSession(page, b.c);
    await page.goto('/creator/settings/preferences');
    const retired = page.getByTestId('retired-categories');
    await expect(retired).toContainText('No longer offered');
    await expect(retired).toContainText(
      slug.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase()),
    );
    // Not offered as a new choice.
    await expect(page.getByRole('checkbox', { name })).toHaveCount(0);

    // Saving with the stored inactive category succeeds and keeps it.
    const save1 = page.waitForResponse(
      (r) =>
        r.request().method() === 'PATCH' && r.url().endsWith('/api/v1/creators/me/preferences'),
    );
    await page.getByRole('button', { name: 'Save preferences' }).click();
    expect((await save1).status()).toBe(200);
    expect(await prefs()).toContain(slug);

    // Removing it, then saving, drops it; it cannot be added back.
    await retired.getByRole('button', { name: /^Remove / }).click();
    await expect(page.getByTestId('retired-categories')).toHaveCount(0);
    const save2 = page.waitForResponse(
      (r) =>
        r.request().method() === 'PATCH' && r.url().endsWith('/api/v1/creators/me/preferences'),
    );
    await page.getByRole('button', { name: 'Save preferences' }).click();
    expect((await save2).status()).toBe(200);
    expect(await prefs()).not.toContain(slug);
    const again = await patch(b.c, '/creators/me/preferences', { categories: [slug] });
    expect(again.status()).toBe(400);
  });

  test('P-1: a risk reviewer reads the support queue read-only, with the masked email', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const b = await creatorB();
    const subject = `Review fixes ticket ${tag()}`;
    const ticket = await b.c.post(
      '/support/tickets',
      { category: 'OTHER', subject, body: 'Checking the read-only staff view.' },
      { 'Idempotency-Key': `rf-ticket-${tag()}` },
    );
    expect(ticket.status(), await ticket.text()).toBe(201);
    const ticketId = (await ticket.json()).data.id as string;

    // The invited creator from R-1 doubles as the risk reviewer (no extra sign-up).
    const a = await creatorA();
    await grantRole(a.email, 'risk_reviewer');
    const detail = await a.c.get(`/admin/support/tickets/${ticketId}`);
    expect(detail.status(), await detail.text()).toBe(200);
    const requester = (await detail.json()).data.requester as {
      email: string;
      emailMasked: boolean;
    };
    expect(requester.emailMasked).toBe(true);
    expect(requester.email).not.toBe(b.email);
    expect(requester.email).toMatch(/\*\*\*@example\.com$/);
    const reply = await a.c.post(`/admin/support/tickets/${ticketId}/messages`, {
      body: 'Not allowed.',
      isInternal: false,
    });
    expect(reply.status()).toBe(403);

    await page.context().clearCookies();
    await useSession(page, a.c);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/admin');
    await expect(page.getByRole('link', { name: /Support/ }).first()).toBeVisible();
    await page.goto(`/admin/support?ticket=${ticketId}`);
    await expect(page.getByTestId('support-read-only')).toBeVisible();
    await expect(page.getByRole('heading', { name: subject })).toBeVisible();
    await expect(page.getByTestId('ticket-requester-email')).toHaveText(requester.email);
    await expect(page.getByText(b.email)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Send reply' })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Change status' })).toHaveCount(0);
  });

  test('R-10: dark primary button hover keeps at least 4.5:1 (computed style)', async ({
    page,
  }) => {
    const b = await creatorB();
    await page.context().clearCookies();
    await useSession(page, b.c);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/creator/invitations');
    await expect(page.locator('[data-theme="dark"]').first()).toBeAttached();
    // Empty state primary action (a design-system primary Button rendered as a link).
    const cta = page.getByRole('link', { name: 'Discover campaigns' });
    await expect(cta).toBeVisible();
    await cta.evaluate((el) => el.setAttribute('data-contrast-probe', ''));
    await cta.hover();
    await expect(cta).toHaveCSS('background-color', 'rgb(6, 95, 70)');
    await expect(cta).toHaveCSS('color', 'rgb(255, 255, 255)');
    expect(await computedContrast(page, '[data-contrast-probe]')).toBeGreaterThanOrEqual(4.5);
  });
});
