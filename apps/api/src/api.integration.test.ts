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

beforeAll(async () => {
  tdb = await startTestDatabase();
  db = createPrismaClient(tdb.url);
  await syncRbacCatalog(db);
  const env = loadServerEnv({
    NODE_ENV: 'test',
    APP_ENV: 'test',
    DATABASE_URL: tdb.url,
    JWT_ACCESS_SECRET: 'integration-test-secret-integration-test-secret',
  });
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

  it('locks the account after repeated failures without revealing it', async () => {
    const c = await registerVerifiedUser('lockme@example.com');
    const other = await client();
    for (let i = 0; i < 10; i++)
      await other.post('/api/v1/auth/login', {
        email: 'lockme@example.com',
        password: 'wrong password!!',
      });
    const res = await other
      .post('/api/v1/auth/login', { email: 'lockme@example.com', password: PASSWORD })
      .expect(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(
      (await db.user.findUniqueOrThrow({ where: { email: 'lockme@example.com' } })).lockedUntil,
    ).not.toBeNull();
    await c.get('/api/v1/me').expect(200); // existing sessions unaffected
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
});

describe('feature-gated endpoints', () => {
  it('answers FEATURE_DISABLED for providers that are not configured', async () => {
    const c = await client();
    const res = await c.get('/api/v1/auth/google/start').expect(403);
    expect(res.body.error.code).toBe('FEATURE_DISABLED');
    await c.post('/api/v1/auth/phone/otp/request', {}).expect(403);
  });
});
