import {
  ORG_PERMISSIONS,
  ORG_ROLE_PERMISSIONS,
  ORG_ROLES,
  PLATFORM_PERMISSIONS,
  PLATFORM_ROLE_PERMISSIONS,
  PLATFORM_ROLES,
} from '@clipx/contracts';
import type { PrismaClient } from './client';

const label = (key: string) =>
  key
    .split('_')
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(' ');

/**
 * Idempotently sync the role/permission catalog from @clipx/contracts into the
 * database. Safe to run on every deploy. Contains no user data.
 */
export async function syncRbacCatalog(db: PrismaClient): Promise<void> {
  await db.$transaction(async (tx) => {
    for (const key of PLATFORM_PERMISSIONS)
      await tx.permission.upsert({
        where: { key },
        create: { key, scope: 'platform' },
        update: {},
      });
    for (const key of ORG_PERMISSIONS)
      await tx.permission.upsert({
        where: { key },
        create: { key, scope: 'organization' },
        update: {},
      });

    const perms = new Map((await tx.permission.findMany()).map((p) => [p.key, p.id]));
    const roles: (readonly [string, 'platform' | 'organization', readonly string[]])[] = [
      ...PLATFORM_ROLES.map((r) => [r, 'platform', PLATFORM_ROLE_PERMISSIONS[r]] as const),
      ...ORG_ROLES.map((r) => [r, 'organization', ORG_ROLE_PERMISSIONS[r]] as const),
    ];
    for (const [key, scope, permKeys] of roles) {
      const role = await tx.role.upsert({
        where: { key },
        create: { key, scope, name: label(key) },
        update: { scope },
      });
      await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
      await tx.rolePermission.createMany({
        data: permKeys.map((k) => ({ roleId: role.id, permissionId: perms.get(k)! })),
      });
    }
  });
}
