import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { pino } from 'pino';
import { loadServerEnv } from '@clipx/config';
import { createPrismaClient, syncRbacCatalog, type PrismaClient } from '@clipx/database';
import { startTestDatabase, type TestDatabase } from '@clipx/database/testing';
import { createApp } from './app';

let tdb: TestDatabase;
let db: PrismaClient;
let app: ReturnType<typeof createApp>;
let env: ReturnType<typeof loadServerEnv>;
let envSource: Record<string, string>;

beforeAll(async () => {
  tdb = await startTestDatabase();
  db = createPrismaClient(tdb.url);
  await syncRbacCatalog(db);
  envSource = {
    NODE_ENV: 'test',
    APP_ENV: 'test',
    DATABASE_URL: tdb.url,
    JWT_ACCESS_SECRET: 'integration-test-secret-integration-test-secret',
  };
  env = loadServerEnv(envSource);
  app = createApp({ env, db, logger: pino({ level: 'silent' }) });
}, 180_000);

afterAll(async () => {
  await db?.$disconnect();
  await tdb?.stop();
});

const PASSWORD = 'correct horse battery staple';

/** Browser-like client: cookie jar + CSRF header on every request. */
async function client() {
  const agent = request.agent(app);
  const res = await agent.get('/api/v1/auth/csrf').expect(200);
  const csrfToken: string = res.body.data.csrfToken;
  const h = { 'X-CSRF-Token': csrfToken };
  return {
    agent,
    get: (url: string) => agent.get(url).set(h),
    post: (url: string, body?: object, extra: Record<string, string> = {}) =>
      agent
        .post(url)
        .set({ ...h, ...extra })
        .send(body ?? {}),
    patch: (url: string, body: object, extra: Record<string, string> = {}) =>
      agent
        .patch(url)
        .set({ ...h, ...extra })
        .send(body),
    del: (url: string) => agent.delete(url).set(h),
  };
}

async function lastOutbox(topic: string, email: string) {
  const ev = await db.outboxEvent.findFirst({
    where: { topic, payload: { path: ['email'], equals: email } },
    orderBy: { createdAt: 'desc' },
  });
  return ev?.payload as { token: string } | undefined;
}

async function registerVerifiedUser(email: string, extra: object = {}) {
  const c = await client();
  await c
    .post('/api/v1/auth/register', {
      email,
      password: PASSWORD,
      displayName: email.split('@')[0],
      acceptTerms: true,
      ...extra,
    })
    .expect(202);
  const ev = await lastOutbox('email.verification_requested', email);
  await c.post('/api/v1/auth/email/verification/confirm', { token: ev!.token }).expect(200);
  await c.post('/api/v1/auth/login', { email, password: PASSWORD }).expect(200);
  return c;
}

describe('health and error envelope', () => {
  it('reports liveness and readiness', async () => {
    const live = await request(app).get('/api/v1/health/live').expect(200);
    expect(live.body).toMatchObject({ success: true, data: { status: 'ok' } });
    expect(live.body.meta.requestId).toMatch(/^req_/);
    await request(app).get('/api/v1/health/ready').expect(200);
  });
  it('returns the standard error envelope without stack traces', async () => {
    const res = await request(app).get('/api/v1/nope').expect(404);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: expect.any(String),
        details: {},
        requestId: expect.stringMatching(/^req_/),
      },
    });
    const c = await client();
    const bad = await c.agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', (await c.get('/api/v1/auth/csrf')).body.data.csrfToken)
      .set('Content-Type', 'application/json')
      .send('{bad json');
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body)).not.toMatch(/at .*\.ts|stack/i);
  });
  it('sets security headers', async () => {
    const res = await request(app).get('/api/v1/health/live');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('CSRF protection', () => {
  it('rejects cookie requests without a matching X-CSRF-Token', async () => {
    const agent = request.agent(app);
    await agent.get('/api/v1/auth/csrf');
    const res = await agent
      .post('/api/v1/auth/login')
      .send({ email: 'a@example.com', password: 'x' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
    const wrong = await agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', 'x'.repeat(32))
      .send({});
    expect(wrong.body.error.code).toBe('CSRF_INVALID');
  });
});

describe('registration, verification and login', () => {
  it('registers a creator without revealing whether the email exists', async () => {
    const c = await client();
    const body = {
      email: 'Creator1@Example.com',
      password: PASSWORD,
      displayName: 'Creator One',
      acceptTerms: true,
    };
    const first = await c.post('/api/v1/auth/register', body).expect(202);
    const second = await c.post('/api/v1/auth/register', body).expect(202);
    expect(second.body.data).toEqual(first.body.data);
    expect(await db.user.count({ where: { email: 'creator1@example.com' } })).toBe(1);
    expect(await lastOutbox('email.account_exists_notice', 'creator1@example.com')).toBeDefined();
    const u = await db.user.findUniqueOrThrow({
      where: { email: 'creator1@example.com' },
      include: { roles: { include: { role: true } } },
    });
    expect(u.passwordHash).toMatch(/^\$argon2id\$/);
    expect(u.roles.map((r) => r.role.key)).toEqual(['creator']);
  });

  it('validates input with field-level errors', async () => {
    const c = await client();
    const res = await c
      .post('/api/v1/auth/register', {
        email: 'bad',
        password: 'short',
        displayName: '',
        acceptTerms: false,
      })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(Object.keys(res.body.error.details.fields)).toEqual(
      expect.arrayContaining(['email', 'password', 'acceptTerms']),
    );
  });

  it('uses one generic error for unknown email and wrong password', async () => {
    const c = await client();
    const unknown = await c
      .post('/api/v1/auth/login', { email: 'nobody@example.com', password: PASSWORD })
      .expect(401);
    const wrong = await c
      .post('/api/v1/auth/login', { email: 'creator1@example.com', password: 'wrong password!!' })
      .expect(401);
    expect(unknown.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it('logs in with HttpOnly cookies and verifies email with a single-use token', async () => {
    const c = await client();
    const res = await c
      .post('/api/v1/auth/login', { email: 'creator1@example.com', password: PASSWORD })
      .expect(200);
    const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    expect(cookies.find((s) => s.startsWith('clipx_at='))).toMatch(/HttpOnly/);
    expect(cookies.find((s) => s.startsWith('clipx_rt='))).toMatch(
      /Path=\/api\/v1\/auth.*HttpOnly.*SameSite=Strict/,
    );
    const me = await c.get('/api/v1/me').expect(200);
    expect(me.body.data).toMatchObject({
      email: 'creator1@example.com',
      emailVerified: false,
      platformRoles: ['creator'],
    });

    const ev = await lastOutbox('email.verification_requested', 'creator1@example.com');
    await c.post('/api/v1/auth/email/verification/confirm', { token: ev!.token }).expect(200);
    expect((await c.get('/api/v1/me')).body.data.emailVerified).toBe(true);
    const reuse = await c
      .post('/api/v1/auth/email/verification/confirm', { token: ev!.token })
      .expect(400);
    expect(reuse.body.error.code).toBe('INVALID_TOKEN');
  });

  it('requires authentication for /me', async () => {
    const res = await request(app).get('/api/v1/me').expect(401);
    expect(res.body.error.code).toBe('AUTH_REQUIRED');
  });

  it('throttles repeated failures per client instead of locking the account (D-019)', async () => {
    const c = await registerVerifiedUser('lockme@example.com');
    const other = await client();
    for (let i = 0; i < 5; i++)
      await other
        .post('/api/v1/auth/login', { email: 'lockme@example.com', password: 'wrong password!!' })
        .expect(401);
    // Throttled now, even with the right password, and with the same answer for unknown emails.
    const res = await other
      .post('/api/v1/auth/login', { email: 'lockme@example.com', password: PASSWORD })
      .expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(res.body.error.details.retryAfterSeconds).toBeGreaterThan(0);
    for (let i = 0; i < 5; i++)
      await other
        .post('/api/v1/auth/login', { email: 'ghost@example.com', password: 'x' })
        .expect(401);
    await other
      .post('/api/v1/auth/login', { email: 'ghost@example.com', password: 'x' })
      .expect(429);
    // No account-wide lock: the user is not locked and existing sessions keep working.
    expect(
      (await db.user.findUniqueOrThrow({ where: { email: 'lockme@example.com' } })).lockedUntil,
    ).toBeNull();
    await c.get('/api/v1/me').expect(200);
  });
});

describe('sessions and refresh rotation', () => {
  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const c = await registerVerifiedUser('rotate@example.com');
    const login = await c
      .post('/api/v1/auth/login', { email: 'rotate@example.com', password: PASSWORD })
      .expect(200);
    const oldRt = ([] as string[])
      .concat(login.headers['set-cookie'] ?? [])
      .find((s) => s.startsWith('clipx_rt='))!
      .split(';')[0]!;
    const refreshed = await c.post('/api/v1/auth/refresh').expect(200);
    expect(refreshed.body.data.sessionId).toBe(login.body.data.sessionId);
    // The legitimate client keeps using its new token, so the successor is used: any later
    // presentation of the old token is a genuine replay (outside the D-019 grace window).
    await c.post('/api/v1/auth/refresh').expect(200);

    // Attacker replays the old refresh token.
    const attacker = await client();
    const replay = await attacker.agent
      .post('/api/v1/auth/refresh')
      .set('Cookie', oldRt)
      .set('X-CSRF-Token', 'x')
      .send();
    expect(replay.status).toBe(403); // CSRF still applies to cookie requests
    const csrfRes = await attacker.get('/api/v1/auth/csrf');
    const csrfCookie = ([] as string[])
      .concat(csrfRes.headers['set-cookie'] ?? [])
      .find((s) => s.startsWith('clipx_csrf='));
    const token = csrfRes.body.data.csrfToken;
    const replay2 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [oldRt, csrfCookie ? csrfCookie.split(';')[0]! : `clipx_csrf=${token}`])
      .set('X-CSRF-Token', token)
      .send();
    expect(replay2.status).toBe(401);

    const session = await db.authSession.findUniqueOrThrow({
      where: { id: login.body.data.sessionId },
    });
    expect(session.revokedReason).toBe('refresh_reuse');
    // The legitimate user's session is gone too (whole family revoked).
    await c.get('/api/v1/me').expect(401);
  });

  it("lists and revokes sessions; cannot revoke another user's session", async () => {
    const a = await registerVerifiedUser('sess-a@example.com');
    const b = await registerVerifiedUser('sess-b@example.com');
    const list = await a.get('/api/v1/auth/sessions').expect(200);
    expect(list.body.data.some((s: { current: boolean }) => s.current)).toBe(true);
    const bSessions = await b.get('/api/v1/auth/sessions').expect(200);
    await a.del(`/api/v1/auth/sessions/${bSessions.body.data[0].id}`).expect(404);
    await b.get('/api/v1/me').expect(200);
    await a.post('/api/v1/auth/logout').expect(204);
    await a.get('/api/v1/me').expect(401);
  });

  it('password reset revokes all sessions and is single-use', async () => {
    const c = await registerVerifiedUser('reset@example.com');
    const anon = await client();
    await anon
      .post('/api/v1/auth/password/forgot', { email: 'nobody-here@example.com' })
      .expect(202);
    await anon.post('/api/v1/auth/password/forgot', { email: 'reset@example.com' }).expect(202);
    const ev = (await db.outboxEvent.findFirst({
      where: { topic: 'email.password_reset_requested' },
      orderBy: { createdAt: 'desc' },
    }))!.payload as { token: string };
    await anon
      .post('/api/v1/auth/password/reset', { token: ev.token, password: 'a brand new password' })
      .expect(200);
    await c.get('/api/v1/me').expect(401);
    await anon
      .post('/api/v1/auth/password/reset', { token: ev.token, password: 'another new password' })
      .expect(400);
    await anon
      .post('/api/v1/auth/login', { email: 'reset@example.com', password: 'a brand new password' })
      .expect(200);
  });
});

describe('organizations, tenant isolation and RBAC', () => {
  let owner: Awaited<ReturnType<typeof client>>;
  let outsider: Awaited<ReturnType<typeof client>>;
  let orgId: string;

  beforeAll(async () => {
    owner = await registerVerifiedUser('owner@example.com', {
      intent: 'brand',
      organizationName: 'Masala Box',
    });
    outsider = await registerVerifiedUser('outsider@example.com');
    const list = await owner.get('/api/v1/organizations').expect(200);
    expect(list.body.data).toHaveLength(1);
    orgId = list.body.data[0].id;
    expect(list.body.data[0]).toMatchObject({
      name: 'Masala Box',
      slug: 'masala-box',
      type: 'brand',
      myRole: 'brand_owner',
    });
  });

  it('requires a verified email and an Idempotency-Key to create, and replays safely', async () => {
    const unverified = await client();
    await unverified.post('/api/v1/auth/register', {
      email: 'unverified@example.com',
      password: PASSWORD,
      displayName: 'U',
      acceptTerms: true,
    });
    await unverified
      .post('/api/v1/auth/login', { email: 'unverified@example.com', password: PASSWORD })
      .expect(200);
    const nv = await unverified
      .post(
        '/api/v1/organizations',
        { name: 'X Org', type: 'brand' },
        { 'Idempotency-Key': 'key-unverified-1' },
      )
      .expect(403);
    expect(nv.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    await owner.post('/api/v1/organizations', { name: 'Second Brand', type: 'brand' }).expect(400);
    const first = await owner
      .post(
        '/api/v1/organizations',
        { name: 'Second Brand', type: 'brand' },
        { 'Idempotency-Key': 'create-second-1' },
      )
      .expect(201);
    const replay = await owner
      .post(
        '/api/v1/organizations',
        { name: 'Second Brand', type: 'brand' },
        { 'Idempotency-Key': 'create-second-1' },
      )
      .expect(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body.data.id).toBe(first.body.data.id);
    expect(await db.organization.count({ where: { name: 'Second Brand' } })).toBe(1);
    const conflict = await owner
      .post(
        '/api/v1/organizations',
        { name: 'Different', type: 'brand' },
        { 'Idempotency-Key': 'create-second-1' },
      )
      .expect(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it("hides other tenants' organizations (404, not 403)", async () => {
    await outsider.get(`/api/v1/organizations/${orgId}`).expect(404);
    await outsider
      .patch(`/api/v1/organizations/${orgId}`, { name: 'Hacked' }, { 'If-Match': '1' })
      .expect(404);
    await outsider.get(`/api/v1/organizations/${orgId}/members`).expect(404);
    expect((await outsider.get('/api/v1/organizations')).body.data).toHaveLength(0);
  });

  it('invites a member; analyst can read but cannot update or manage members', async () => {
    const analyst = await registerVerifiedUser('analyst@example.com');
    const inv = await owner
      .post(
        `/api/v1/organizations/${orgId}/invitations`,
        { email: 'analyst@example.com', role: 'brand_analyst' },
        { 'Idempotency-Key': 'invite-analyst-1' },
      )
      .expect(201);
    expect(inv.body.data.role).toBe('brand_analyst');
    const ev = await lastOutbox('email.organization_invitation', 'analyst@example.com');
    // A different user cannot accept someone else's invitation.
    await outsider.post(`/api/v1/invitations/${ev!.token}/accept`).expect(400);
    await analyst.post(`/api/v1/invitations/${ev!.token}/accept`).expect(200);

    await analyst.get(`/api/v1/organizations/${orgId}`).expect(200);
    const upd = await analyst
      .patch(`/api/v1/organizations/${orgId}`, { name: 'Renamed' }, { 'If-Match': '1' })
      .expect(403);
    expect(upd.body.error.code).toBe('PERMISSION_DENIED');
    await analyst.get(`/api/v1/organizations/${orgId}/members`).expect(403);

    const perms = await analyst
      .post('/api/v1/me/workspaces/switch', { organizationId: orgId })
      .expect(200);
    expect(perms.body.data.activeOrganizationId).toBe(orgId);
    const p = await analyst.get('/api/v1/me/permissions').expect(200);
    expect(p.body.data.organization.permissions).toContain('analytics:read');
    expect(p.body.data.organization.permissions).not.toContain('campaign:budget:update');
    const ws = await analyst.get('/api/v1/me/workspaces').expect(200);
    expect(ws.body.data.map((w: { kind: string }) => w.kind)).toEqual(['creator', 'organization']);
  });

  it('enforces optimistic concurrency on updates', async () => {
    const ok = await owner
      .patch(`/api/v1/organizations/${orgId}`, { name: 'Masala Box India' }, { 'If-Match': '1' })
      .expect(200);
    expect(ok.body.data.version).toBe(2);
    const stale = await owner
      .patch(`/api/v1/organizations/${orgId}`, { name: 'Stale' }, { 'If-Match': '1' })
      .expect(409);
    expect(stale.body.error.code).toBe('CONFLICT');
    await owner.patch(`/api/v1/organizations/${orgId}`, { name: 'No header' }).expect(400);
    await owner
      .patch(
        `/api/v1/organizations/${orgId}`,
        { name: 'X', status: 'suspended' },
        { 'If-Match': '2' },
      )
      .expect(400); // mass assignment blocked
  });

  it('keeps at least one owner and records an audit trail', async () => {
    const members = await owner.get(`/api/v1/organizations/${orgId}/members`).expect(200);
    const me = members.body.data.find((m: { email: string }) => m.email === 'owner@example.com');
    const res = await owner.del(`/api/v1/organizations/${orgId}/members/${me.id}`).expect(409);
    expect(res.body.error.code).toBe('CONFLICT');
    await owner
      .patch(`/api/v1/organizations/${orgId}/members/${me.id}`, { role: 'brand_member' })
      .expect(409);
    const actions = (await db.auditLog.findMany({ where: { organizationId: orgId } })).map(
      (a) => a.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining([
        'organization.created',
        'organization.member_invited',
        'organization.invitation_accepted',
        'organization.updated',
      ]),
    );
  });

  it('changes a member role and removes a member; non-owners cannot grant owner', async () => {
    const members = await owner.get(`/api/v1/organizations/${orgId}/members`).expect(200);
    const analystRow = members.body.data.find(
      (m: { email: string }) => m.email === 'analyst@example.com',
    );
    const promoted = await owner
      .patch(`/api/v1/organizations/${orgId}/members/${analystRow.id}`, { role: 'brand_admin' })
      .expect(200);
    expect(promoted.body.data.role).toBe('brand_admin');

    // The new admin may manage members but may not create another owner.
    const admin = await client();
    await admin
      .post('/api/v1/auth/login', { email: 'analyst@example.com', password: PASSWORD })
      .expect(200);
    const grant = await admin
      .patch(`/api/v1/organizations/${orgId}/members/${analystRow.id}`, { role: 'brand_owner' })
      .expect(403);
    expect(grant.body.error.code).toBe('PERMISSION_DENIED');
    // Agency-only roles are rejected for a brand organization.
    await owner
      .patch(`/api/v1/organizations/${orgId}/members/${analystRow.id}`, { role: 'agency_owner' })
      .expect(400);

    await owner.del(`/api/v1/organizations/${orgId}/members/${analystRow.id}`).expect(204);
    await admin.get(`/api/v1/organizations/${orgId}`).expect(404);
    const actions = (await db.auditLog.findMany({ where: { organizationId: orgId } })).map(
      (a) => a.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining(['organization.member_role_changed', 'organization.member_removed']),
    );
  });
});

describe('Phase 1 closure checks', () => {
  // Fresh app instance = fresh in-memory rate-limit counters (earlier blocks used up the
  // per-IP register/verify budgets; that itself is a recorded finding, see PHASE2_READINESS.md).
  beforeAll(() => {
    app = createApp({ env, db, logger: pino({ level: 'silent' }) });
  });

  it('answers 4xx, not 500, for malformed ids and cursors', async () => {
    const c = await registerVerifiedUser('malformed@example.com');
    const del = await c.del('/api/v1/auth/sessions/not-a-uuid').expect(404);
    expect(del.body.error.code).toBe('NOT_FOUND');
    const page = await c.get('/api/v1/organizations?cursor=garbage').expect(400);
    expect(page.body.error.code).toBe('VALIDATION_FAILED');
    await c.get('/api/v1/organizations/not-a-uuid').expect(400);
  });

  it('logout-all revokes every session of the user', async () => {
    const a = await registerVerifiedUser('logout-all@example.com');
    const b = await client();
    await b
      .post('/api/v1/auth/login', { email: 'logout-all@example.com', password: PASSWORD })
      .expect(200);
    await a.post('/api/v1/auth/logout-all').expect(204);
    await a.get('/api/v1/me').expect(401);
    await b.get('/api/v1/me').expect(401);
    const user = await db.user.findUniqueOrThrow({ where: { email: 'logout-all@example.com' } });
    expect(await db.authSession.count({ where: { userId: user.id, revokedAt: null } })).toBe(0);
  });

  it('password change needs the current password and signs out other devices only', async () => {
    const a = await registerVerifiedUser('change@example.com');
    const other = await client();
    await other
      .post('/api/v1/auth/login', { email: 'change@example.com', password: PASSWORD })
      .expect(200);
    const wrong = await a
      .post('/api/v1/auth/password/change', {
        currentPassword: 'not my password',
        newPassword: 'a different long password',
      })
      .expect(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
    await a
      .post('/api/v1/auth/password/change', {
        currentPassword: PASSWORD,
        newPassword: 'a different long password',
      })
      .expect(200);
    await a.get('/api/v1/me').expect(200); // this device stays signed in
    await other.get('/api/v1/me').expect(401); // other devices are signed out
    const fresh = await client();
    await fresh
      .post('/api/v1/auth/login', { email: 'change@example.com', password: PASSWORD })
      .expect(401);
    await fresh
      .post('/api/v1/auth/login', {
        email: 'change@example.com',
        password: 'a different long password',
      })
      .expect(200);
  });

  it('blocks suspended accounts on existing sessions, login and refresh', async () => {
    const c = await registerVerifiedUser('suspended@example.com');
    await db.user.update({
      where: { email: 'suspended@example.com' },
      data: { status: 'suspended' },
    });
    const me = await c.get('/api/v1/me').expect(403);
    expect(me.body.error.code).toBe('ACCOUNT_SUSPENDED');
    const refresh = await c.post('/api/v1/auth/refresh').expect(403);
    expect(refresh.body.error.code).toBe('ACCOUNT_SUSPENDED');
    const login = await (
      await client()
    )
      .post('/api/v1/auth/login', { email: 'suspended@example.com', password: PASSWORD })
      .expect(403);
    expect(login.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('rate-limits password reset requests per IP and email (429 envelope)', async () => {
    const c = await client();
    const email = 'ratelimit@example.com';
    for (let i = 0; i < 5; i++) await c.post('/api/v1/auth/password/forgot', { email }).expect(202);
    const limited = await c.post('/api/v1/auth/password/forgot', { email }).expect(429);
    expect(limited.body).toMatchObject({ success: false, error: { code: 'RATE_LIMITED' } });
    expect(limited.headers['ratelimit-policy'] ?? limited.headers['ratelimit']).toBeDefined();
    // A different email from the same IP has its own budget.
    await c
      .post('/api/v1/auth/password/forgot', { email: 'other-ratelimit@example.com' })
      .expect(202);
  });
});

describe('Phase 1 closure: independent-review fixes', () => {
  beforeAll(() => {
    app = createApp({ env, db, logger: pino({ level: 'silent' }) });
  });

  /** Log in and return the raw cookie pairs, so a test can drop the access cookie. */
  async function loginCookies(email: string) {
    const c = await client();
    const res = await c.post('/api/v1/auth/login', { email, password: PASSWORD }).expect(200);
    const set = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    const pick = (name: string) => set.find((s) => s.startsWith(`${name}=`))!.split(';')[0]!;
    const csrf = (await c.get('/api/v1/auth/csrf')).body.data.csrfToken as string;
    return { rt: pick('clipx_rt'), csrf, sessionId: res.body.data.sessionId as string };
  }

  it('logout still revokes the session after the access cookie expired', async () => {
    await registerVerifiedUser('late-logout@example.com');
    const { rt, csrf, sessionId } = await loginCookies('late-logout@example.com');
    // Browser state 15+ minutes later: clipx_at gone, clipx_rt and clipx_csrf remain.
    await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', [rt, `clipx_csrf=${csrf}`])
      .set('X-CSRF-Token', csrf)
      .expect(204);
    const s = await db.authSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(s.revokedReason).toBe('logout');
    // The refresh cookie can no longer resurrect the session.
    await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [rt, `clipx_csrf=${csrf}`])
      .set('X-CSRF-Token', csrf)
      .expect(401);
  });

  it('logout-all works from the refresh cookie alone; without any session it is 401', async () => {
    await registerVerifiedUser('late-logout-all@example.com');
    const a = await loginCookies('late-logout-all@example.com');
    const b = await loginCookies('late-logout-all@example.com');
    await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Cookie', [a.rt, `clipx_csrf=${a.csrf}`])
      .set('X-CSRF-Token', a.csrf)
      .expect(204);
    expect(
      (await db.authSession.findUniqueOrThrow({ where: { id: b.sessionId } })).revokedReason,
    ).toBe('logout_all');
    const anon = await client();
    await anon.post('/api/v1/auth/logout-all').expect(401);
    await anon.post('/api/v1/auth/logout').expect(204); // idempotent
  });

  it('a long X-Forwarded-For value does not break login (was a 500)', async () => {
    await registerVerifiedUser('long-xff@example.com');
    const c = await client();
    await c.agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', (await c.get('/api/v1/auth/csrf')).body.data.csrfToken)
      .set('X-Forwarded-For', 'a'.repeat(200))
      .send({ email: 'long-xff@example.com', password: PASSWORD })
      .expect(200);
  });

  it('whitespace variants of one email share one reset rate-limit budget', async () => {
    const c = await client();
    const variants = [
      'trim@example.com',
      ' trim@example.com',
      'trim@example.com ',
      '  trim@example.com',
      'TRIM@example.com',
    ];
    for (const email of variants)
      await c.post('/api/v1/auth/password/forgot', { email }).expect(202);
    await c.post('/api/v1/auth/password/forgot', { email: '\ttrim@example.com' }).expect(429);
  });

  it('two owners demoting each other concurrently cannot leave the org ownerless', async () => {
    const a = await registerVerifiedUser('race-a@example.com', {
      intent: 'brand',
      organizationName: 'Race Org',
    });
    await registerVerifiedUser('race-b@example.com');
    const orgId = (await a.get('/api/v1/organizations')).body.data[0].id as string;
    await a
      .post(
        `/api/v1/organizations/${orgId}/invitations`,
        { email: 'race-b@example.com', role: 'brand_owner' },
        { 'Idempotency-Key': 'race-invite-1' },
      )
      .expect(201);
    const ev = await lastOutbox('email.organization_invitation', 'race-b@example.com');
    const b = await client();
    await b
      .post('/api/v1/auth/login', { email: 'race-b@example.com', password: PASSWORD })
      .expect(200);
    await b.post(`/api/v1/invitations/${ev!.token}/accept`).expect(200);
    const members = (await a.get(`/api/v1/organizations/${orgId}/members`)).body.data as {
      id: string;
      email: string;
    }[];
    const idOf = (e: string) => members.find((m) => m.email === e)!.id;
    const [r1, r2] = await Promise.all([
      a.patch(`/api/v1/organizations/${orgId}/members/${idOf('race-b@example.com')}`, {
        role: 'brand_admin',
      }),
      b.patch(`/api/v1/organizations/${orgId}/members/${idOf('race-a@example.com')}`, {
        role: 'brand_admin',
      }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    const owners = await db.organizationMember.count({
      where: { organizationId: orgId, role: { key: 'brand_owner' } },
    });
    expect(owners).toBe(1);
  });

  it('using one reset link invalidates every other outstanding reset link', async () => {
    await registerVerifiedUser('two-links@example.com');
    const anon = await client();
    await anon.post('/api/v1/auth/password/forgot', { email: 'two-links@example.com' }).expect(202);
    const t1 = (await lastOutbox('email.password_reset_requested', 'two-links@example.com'))!.token;
    await anon.post('/api/v1/auth/password/forgot', { email: 'two-links@example.com' }).expect(202);
    const t2 = (await lastOutbox('email.password_reset_requested', 'two-links@example.com'))!.token;
    expect(t2).not.toBe(t1);
    await anon
      .post('/api/v1/auth/password/reset', { token: t2, password: 'owner chose this one' })
      .expect(200);
    const old = await anon
      .post('/api/v1/auth/password/reset', { token: t1, password: 'attacker wants this one' })
      .expect(400);
    expect(old.body.error.code).toBe('INVALID_TOKEN');
  });

  it('rejects an out-of-range If-Match as 400 (was a 500 on the int4 column)', async () => {
    const o = await registerVerifiedUser('ifmatch@example.com', {
      intent: 'brand',
      organizationName: 'IfMatch Org',
    });
    const orgId = (await o.get('/api/v1/organizations')).body.data[0].id as string;
    await o
      .patch(`/api/v1/organizations/${orgId}`, { name: 'X Y' }, { 'If-Match': '99999999999' })
      .expect(400);
  });

  it('keeps one-time tokens out of request logs', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'info' }, { write: (l: string) => void lines.push(l) });
    const logged = createApp({ env, db, logger });
    const agent = request.agent(logged);
    const csrf = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken as string;
    const secret = 'S3cretInviteTokenValue_abcdefghijklmnop';
    await agent
      .post(`/api/v1/invitations/${secret}/accept`)
      .set('X-CSRF-Token', csrf)
      .set('Referer', `http://localhost:3000/reset-password?token=${secret}`);
    await agent.get(`/api/v1/auth/csrf?token=${secret}`);
    await agent.post(`/api/v1/campaign-invitations/${secret}/accept`).set('X-CSRF-Token', csrf);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toContain(secret);
  });
});

describe('Phase 2 unit 1: D-019 hardening', () => {
  let proxied: ReturnType<typeof createApp>;
  beforeAll(() => {
    app = createApp({ env, db, logger: pino({ level: 'silent' }) });
    // Same API, configured to trust a proxy on loopback (how a reviewed deployment works).
    proxied = createApp({
      env: loadServerEnv({ ...envSource, TRUST_PROXY: 'loopback' }),
      db,
      logger: pino({ level: 'silent' }),
    });
  });

  async function loginAt(
    target: ReturnType<typeof createApp>,
    email: string,
    password: string,
    ip?: string,
  ) {
    const agent = request.agent(target);
    const csrf = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken as string;
    const r = agent.post('/api/v1/auth/login').set('X-CSRF-Token', csrf);
    if (ip) r.set('X-Forwarded-For', ip);
    return { res: await r.send({ email, password }), agent, csrf };
  }

  it('ignores X-Forwarded-For unless the proxy is explicitly trusted', async () => {
    await registerVerifiedUser('xff@example.com');
    const a = await loginAt(app, 'xff@example.com', PASSWORD, '203.0.113.9');
    expect(a.res.status).toBe(200);
    const s1 = await db.authSession.findUniqueOrThrow({ where: { id: a.res.body.data.sessionId } });
    expect(s1.ipAddress).not.toBe('203.0.113.9');
    const b = await loginAt(proxied, 'xff@example.com', PASSWORD, '203.0.113.9');
    const s2 = await db.authSession.findUniqueOrThrow({ where: { id: b.res.body.data.sessionId } });
    expect(s2.ipAddress).toBe('203.0.113.9');
  });

  it('failures from one IP never block the account owner on another IP', async () => {
    await registerVerifiedUser('victim@example.com');
    for (let i = 0; i < 8; i++)
      await loginAt(proxied, 'victim@example.com', 'guess guess guess', '198.51.100.66');
    expect(
      (await loginAt(proxied, 'victim@example.com', PASSWORD, '198.51.100.66')).res.status,
    ).toBe(429);
    expect((await loginAt(proxied, 'victim@example.com', PASSWORD, '192.0.2.10')).res.status).toBe(
      200,
    );
  });

  it('refresh grace: a concurrent duplicate refresh within 10 s does not revoke the session', async () => {
    await registerVerifiedUser('grace@example.com');
    const { res, csrf } = await loginAt(app, 'grace@example.com', PASSWORD);
    const rt = ([] as string[])
      .concat(res.headers['set-cookie'] ?? [])
      .find((c) => c.startsWith('clipx_rt='))!
      .split(';')[0]!;
    const send = () =>
      request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', [rt, `clipx_csrf=${csrf}`])
        .set('X-CSRF-Token', csrf);
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200); // the duplicate, moments later
    const session = await db.authSession.findUniqueOrThrow({
      where: { id: res.body.data.sessionId },
    });
    expect(session.revokedAt).toBeNull();
    // Outside the grace window the same reuse is a replay and revokes the family.
    const old = await db.refreshToken.findFirstOrThrow({
      where: { sessionId: session.id, usedAt: { not: null } },
      orderBy: { createdAt: 'asc' },
    });
    await db.refreshToken.update({
      where: { id: old.id },
      data: { usedAt: new Date(Date.now() - 60_000) },
    });
    expect((await send()).status).toBe(401);
    expect(
      (await db.authSession.findUniqueOrThrow({ where: { id: session.id } })).revokedReason,
    ).toBe('refresh_reuse');
  });

  it('gives privileged roles a 12-hour session and supports re-authentication', async () => {
    await registerVerifiedUser('admin-ttl@example.com');
    const user = await db.user.findUniqueOrThrow({ where: { email: 'admin-ttl@example.com' } });
    const role = await db.role.findUniqueOrThrow({ where: { key: 'platform_admin' } });
    await db.userRole.create({ data: { userId: user.id, roleId: role.id } });
    const admin = await client();
    const res = await admin
      .post('/api/v1/auth/login', { email: 'admin-ttl@example.com', password: PASSWORD })
      .expect(200);
    const s = await db.authSession.findUniqueOrThrow({ where: { id: res.body.data.sessionId } });
    const hours = (s.expiresAt.getTime() - s.createdAt.getTime()) / 3_600_000;
    expect(hours).toBeCloseTo(12, 1);
    await admin.post('/api/v1/auth/reauthenticate', { password: 'wrong one' }).expect(401);
    const ok = await admin.post('/api/v1/auth/reauthenticate', { password: PASSWORD }).expect(200);
    expect(ok.body.data.validForSeconds).toBe(600);
    expect(
      (await db.authSession.findUniqueOrThrow({ where: { id: s.id } })).reauthenticatedAt,
    ).not.toBeNull();
  });

  it('stores terms and privacy acceptance with a document version at signup', async () => {
    await registerVerifiedUser('accept@example.com');
    const user = await db.user.findUniqueOrThrow({ where: { email: 'accept@example.com' } });
    const rows = await db.legalAcceptance.findMany({ where: { userId: user.id } });
    expect(rows.map((r) => r.documentKey).sort()).toEqual(['privacy', 'terms']);
    expect(
      rows.every((r) => r.documentVersion === 'unpublished-draft' && r.context === 'signup'),
    ).toBe(true);
    await expect(db.legalAcceptance.delete({ where: { id: rows[0]!.id } })).rejects.toThrow(
      /append-only/,
    );
  });
});

describe('feature-gated endpoints', () => {
  it('answers FEATURE_DISABLED for providers that are not configured', async () => {
    const c = await client();
    const res = await c.get('/api/v1/auth/google/start').expect(403);
    expect(res.body.error.code).toBe('FEATURE_DISABLED');
    await c.post('/api/v1/auth/phone/otp/request', {}).expect(403);
  });
});
