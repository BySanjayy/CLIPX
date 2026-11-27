import type { ServerEnv } from '@clipx/config';
import type { PrismaClient } from '@clipx/database';

/**
 * Phase 2 acceptance criterion 22 (D-022, D-023): a production API must never start on a
 * database that holds simulated funding or simulated platform-connection rows (for example a
 * staging copy restored into production). The database CHECKs already refuse rows tagged
 * `production`; this catches rows written under any other environment.
 */
export async function assertNoSandboxDataInProduction(
  db: Pick<PrismaClient, 'sandboxFundingRecord' | 'sandboxPlatformConnection'>,
  env: Pick<ServerEnv, 'APP_ENV'>,
): Promise<void> {
  if (env.APP_ENV !== 'production') return;
  const [funding, connections] = await Promise.all([
    db.sandboxFundingRecord.count(),
    db.sandboxPlatformConnection.count(),
  ]);
  if (funding > 0 || connections > 0) {
    throw new Error(
      `Refusing to start in production: the database contains simulated data ` +
        `(sandbox_funding_records=${funding}, sandbox_platform_connections=${connections}). ` +
        `Remove it before deploying.`,
    );
  }
}
