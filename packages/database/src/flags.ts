import type { FeatureFlagKey } from '@clipx/config/flags';
import type { PrismaClient } from './client';

/** Runtime flag lookup (D-029). Missing flag = OFF (fail closed). */
export async function isFlagEnabled(db: PrismaClient, key: FeatureFlagKey): Promise<boolean> {
  const row = await db.featureFlag.findUnique({ where: { key }, select: { enabled: true } });
  return row?.enabled === true;
}
