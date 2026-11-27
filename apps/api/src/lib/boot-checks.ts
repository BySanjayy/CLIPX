import type { ServerEnv } from '@clipx/config';
import type { PrismaClient } from '@clipx/database';

/**
 * CLIPX stores Indian-language text (names, briefs, captions). A deployed API refuses to start
 * on a database whose server encoding is not UTF-8; local and test only get a warning back.
 */
export async function checkDatabaseEncoding(
  db: Pick<PrismaClient, '$queryRaw'>,
  env: Pick<ServerEnv, 'APP_ENV'>,
): Promise<string | null> {
  const rows = await db.$queryRaw<
    { enc: string }[]
  >`SELECT current_setting('server_encoding') AS enc`;
  const enc = rows[0]?.enc ?? 'unknown';
  if (enc === 'UTF8') return null;
  const message =
    `The database server encoding is ${enc}, not UTF8: non-Latin-1 text (for example Hindi) ` +
    `will be rejected. Create the database with ENCODING 'UTF8'.`;
  if (env.APP_ENV === 'staging' || env.APP_ENV === 'production' || env.APP_ENV === 'dev') {
    throw new Error(`Refusing to start: ${message}`);
  }
  return message;
}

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
