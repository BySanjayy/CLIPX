/**
 * Shared integration-test harness (real PostgreSQL via @clipx/database/testing).
 * Each test file calls `setupApi()` in beforeAll and `h.close()` in afterAll.
 */
import request from 'supertest';
import { pino } from 'pino';
import { loadServerEnv } from '@clipx/config';
import type { FeatureFlagKey } from '@clipx/config/flags';
import { createPrismaClient, syncRbacCatalog, type PrismaClient } from '@clipx/database';
import {
  startTestDatabase,
  type TestDatabase,
  type TestDatabaseOptions,
} from '@clipx/database/testing';
import { createApp } from './app';

export const PASSWORD = 'correct horse battery staple';

export interface ApiHarness {
  db: PrismaClient;
  app: ReturnType<typeof createApp>;
  envSource: Record<string, string>;
  /** Rebuild the app (fresh in-memory rate limits) with extra env values. */
  rebuild(extraEnv?: Record<string, string>): void;
  client(): Promise<TestClient>;
  registerVerifiedUser(email: string, extra?: object): Promise<TestClient>;
  userId(email: string): Promise<string>;
  grantPlatformRole(email: string, role: string): Promise<void>;
  setFlag(key: FeatureFlagKey, enabled: boolean): Promise<void>;
  lastOutboxToken(topic: string, email: string): Promise<string | undefined>;
  close(): Promise<void>;
}

export interface TestClient {
  agent: ReturnType<typeof request.agent>;
  get(url: string): request.Test;
  post(url: string, body?: object, extra?: Record<string, string>): request.Test;
  patch(url: string, body: object, extra?: Record<string, string>): request.Test;
  del(url: string, body?: object): request.Test;
}

/**
 * `database` configures the throwaway database (e.g. `{ timeZone: 'Asia/Kolkata' }` to run the
 * API against a database whose default TimeZone is not UTC); omitted: unchanged defaults.
 */
export async function setupApi(
  extraEnv: Record<string, string> = {},
  database: TestDatabaseOptions = {},
): Promise<ApiHarness> {
  const tdb: TestDatabase = await startTestDatabase(database);
  const db = createPrismaClient(tdb.url);
  await syncRbacCatalog(db);
  const envSource: Record<string, string> = {
    NODE_ENV: 'test',
    APP_ENV: 'test',
    DATABASE_URL: tdb.url,
    JWT_ACCESS_SECRET: 'integration-test-secret-integration-test-secret',
    ...extraEnv,
  };
  const h: ApiHarness = {
    db,
    envSource,
    app: createApp({ env: loadServerEnv(envSource), db, logger: pino({ level: 'silent' }) }),
    rebuild(more = {}) {
      Object.assign(envSource, more);
      h.app = createApp({ env: loadServerEnv(envSource), db, logger: pino({ level: 'silent' }) });
    },
    async client() {
      const agent = request.agent(h.app);
      const res = await agent.get('/api/v1/auth/csrf').expect(200);
      const hdr = { 'X-CSRF-Token': res.body.data.csrfToken as string };
      return {
        agent,
        get: (url) => agent.get(url).set(hdr),
        post: (url, body, extra = {}) =>
          agent
            .post(url)
            .set({ ...hdr, ...extra })
            .send(body ?? {}),
        patch: (url, body, extra = {}) =>
          agent
            .patch(url)
            .set({ ...hdr, ...extra })
            .send(body),
        del: (url, body) =>
          body ? agent.delete(url).set(hdr).send(body) : agent.delete(url).set(hdr),
      };
    },
    async registerVerifiedUser(email, extra = {}) {
      const c = await h.client();
      await c
        .post('/api/v1/auth/register', {
          email,
          password: PASSWORD,
          displayName: email.split('@')[0],
          acceptTerms: true,
          ...extra,
        })
        .expect(202);
      const token = await h.lastOutboxToken('email.verification_requested', email);
      await c.post('/api/v1/auth/email/verification/confirm', { token }).expect(200);
      await c.post('/api/v1/auth/login', { email, password: PASSWORD }).expect(200);
      return c;
    },
    async userId(email) {
      return (await db.user.findUniqueOrThrow({ where: { email } })).id;
    },
    async grantPlatformRole(email, role) {
      const r = await db.role.findUniqueOrThrow({ where: { key: role } });
      await db.userRole.create({ data: { userId: await h.userId(email), roleId: r.id } });
    },
    async setFlag(key, enabled) {
      await db.featureFlag.upsert({
        where: { key },
        create: { key, description: key, enabled },
        update: { enabled },
      });
    },
    async lastOutboxToken(topic, email) {
      const ev = await db.outboxEvent.findFirst({
        where: { topic, payload: { path: ['email'], equals: email } },
        orderBy: { createdAt: 'desc' },
      });
      return (ev?.payload as { token?: string } | undefined)?.token;
    },
    async close() {
      await db.$disconnect();
      await tdb.stop();
    },
  };
  return h;
}
