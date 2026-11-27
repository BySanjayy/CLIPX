import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from './client';
import { syncRbacCatalog } from './rbac-seed';
import { startTestDatabase, type TestDatabase } from './testing';

let tdb: TestDatabase;
let db: PrismaClient;

beforeAll(async () => {
  tdb = await startTestDatabase();
  db = createPrismaClient(tdb.url);
}, 120_000);

afterAll(async () => {
  await db?.$disconnect();
  await tdb?.stop();
});

async function makeUser(email = `u${Math.random().toString(36).slice(2)}@example.com`) {
  return db.user.create({ data: { email, displayName: 'Test', passwordHash: 'x' } });
}

describe('foundation schema (real PostgreSQL)', () => {
  it('syncs the RBAC catalog idempotently', async () => {
    await syncRbacCatalog(db);
    await syncRbacCatalog(db);
    const analyst = await db.role.findUniqueOrThrow({
      where: { key: 'brand_analyst' },
      include: { permissions: { include: { permission: true } } },
    });
    const keys = analyst.permissions.map((p) => p.permission.key);
    expect(keys).toContain('analytics:read');
    expect(keys).not.toContain('campaign:budget:update');
    expect(await db.role.count()).toBe(13);
  });

  it('rejects non-normalized emails at the database level', async () => {
    await expect(makeUser('Mixed@Example.com')).rejects.toThrow();
  });

  it('rejects duplicate emails', async () => {
    await makeUser('dup@example.com');
    await expect(makeUser('dup@example.com')).rejects.toThrow();
  });

  it('keeps audit logs append-only', async () => {
    const row = await db.auditLog.create({
      data: { actorType: 'system', action: 'test.event', entityType: 'test' },
    });
    await expect(
      db.auditLog.update({ where: { id: row.id }, data: { action: 'x' } }),
    ).rejects.toThrow(/append-only/);
    await expect(db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
  });

  it('keeps platform setting versions immutable and unique per key', async () => {
    const s = await db.platformSetting.create({
      data: { key: 'fees.test', version: 1, value: { pct: 0 } },
    });
    expect(s.isTestOnly).toBe(true);
    await expect(
      db.platformSetting.create({ data: { key: 'fees.test', version: 1, value: {} } }),
    ).rejects.toThrow();
    await expect(
      db.platformSetting.update({ where: { id: s.id }, data: { value: { pct: 1 } } }),
    ).rejects.toThrow(/append-only/);
  });

  it('allows only one active grant of a platform role', async () => {
    const u = await makeUser();
    const role = await db.role.findUniqueOrThrow({ where: { key: 'support_agent' } });
    const first = await db.userRole.create({ data: { userId: u.id, roleId: role.id } });
    await expect(db.userRole.create({ data: { userId: u.id, roleId: role.id } })).rejects.toThrow();
    await db.userRole.update({ where: { id: first.id }, data: { revokedAt: new Date() } });
    await expect(
      db.userRole.create({ data: { userId: u.id, roleId: role.id } }),
    ).resolves.toBeTruthy();
  });

  it('enforces one membership per user per organization and slug format', async () => {
    const u = await makeUser();
    const role = await db.role.findUniqueOrThrow({ where: { key: 'brand_owner' } });
    await expect(
      db.organization.create({
        data: { type: 'brand', name: 'Bad', slug: 'Bad Slug', createdById: u.id },
      }),
    ).rejects.toThrow();
    const org = await db.organization.create({
      data: { type: 'brand', name: 'Acme', slug: 'acme', createdById: u.id },
    });
    await db.organizationMember.create({
      data: { organizationId: org.id, userId: u.id, roleId: role.id },
    });
    await expect(
      db.organizationMember.create({
        data: { organizationId: org.id, userId: u.id, roleId: role.id },
      }),
    ).rejects.toThrow();
  });

  it('enforces unique idempotency keys per scope', async () => {
    const data = {
      scope: 'user:1:POST /x',
      key: 'k1',
      requestFingerprint: 'a'.repeat(64),
      expiresAt: new Date(Date.now() + 60_000),
    };
    await db.idempotencyRecord.create({ data });
    await expect(db.idempotencyRecord.create({ data })).rejects.toThrow();
    await expect(
      db.idempotencyRecord.create({ data: { ...data, scope: 'user:2:POST /x' } }),
    ).resolves.toBeTruthy();
  });
});
