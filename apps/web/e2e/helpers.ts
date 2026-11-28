import { request as pwRequest, type APIRequestContext, type Page } from '@playwright/test';
import { config } from 'dotenv';
import pg from 'pg';

config({ path: '../../.env', quiet: true });

export const PASSWORD = 'correct horse battery staple';
export const uniqueEmail = (tag: string) =>
  `e2e-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`;

/**
 * Reads the newest one-time token the API queued in the outbox for this email.
 * The e2e suite runs WITHOUT the worker: a running worker sends the email and
 * then erases the token from the outbox (by design), which would break this lookup.
 */
export async function outboxToken(topic: string, email: string): Promise<string> {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const r = await client.query<{ token: string | null }>(
      `SELECT payload->>'token' AS token FROM outbox_events
       WHERE topic = $1 AND payload->>'email' = $2 ORDER BY created_at DESC LIMIT 1`,
      [topic, email],
    );
    const token = r.rows[0]?.token;
    if (!token) throw new Error(`No ${topic} token for ${email} (is the worker running?)`);
    return token;
  } finally {
    await client.end();
  }
}

/** Same-origin API client with its own cookie jar, used to set up test data. */
export async function apiClient(baseURL = 'http://localhost:3000') {
  const ctx: APIRequestContext = await pwRequest.newContext({ baseURL });
  const csrf = (await (await ctx.get('/api/v1/auth/csrf')).json()).data.csrfToken as string;
  const post = (path: string, data: object = {}, headers: Record<string, string> = {}) =>
    ctx.post(`/api/v1${path}`, { data, headers: { 'X-CSRF-Token': csrf, ...headers } });
  return { ctx, post, get: (path: string) => ctx.get(`/api/v1${path}`) };
}

/**
 * Signs a browser page in with an API client's session cookies instead of a second
 * POST /auth/login. The API allows 100 logins and 60 email verifications per IP per window
 * (D-019) and the whole suite runs from one IP, so specs that are not about logging in use
 * this. Call `page.context().clearCookies()` first to switch users.
 */
export async function useSession(page: Page, c: { ctx: APIRequestContext }) {
  const { cookies } = await c.ctx.storageState();
  await page.context().addCookies(cookies);
}

/** Registers, verifies and logs in a user through the API. */
export async function verifiedUser(email: string, extra: object = {}) {
  const c = await apiClient();
  const reg = await c.post('/auth/register', {
    email,
    password: PASSWORD,
    displayName: email.split('@')[0],
    acceptTerms: true,
    ...extra,
  });
  if (reg.status() !== 202) throw new Error(`register ${reg.status()}`);
  const token = await outboxToken('email.verification_requested', email);
  // Statuses are in the messages: a 429 here means the suite used up the per-IP D-019 budget.
  const verified = await c.post('/auth/email/verification/confirm', { token });
  if (verified.status() !== 200) throw new Error(`verify failed: ${verified.status()}`);
  const login = await c.post('/auth/login', { email, password: PASSWORD });
  if (login.status() !== 200) throw new Error(`login failed: ${login.status()}`);
  return c;
}
