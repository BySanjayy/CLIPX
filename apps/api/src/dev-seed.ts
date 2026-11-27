/**
 * `pnpm --filter @clipx/api seed:dev` — local/test only (see modules/campaigns/dev-seed.ts).
 * Refuses APP_ENV production/staging and refuses unless SANDBOX_FUNDING_ENABLED=true.
 * Prints the generated test passwords once; they are not stored anywhere else.
 */
import { loadServerEnv } from '@clipx/config';
import { createPrismaClient } from '@clipx/database';
import { SIMULATED_FUNDING_LABEL } from '@clipx/contracts';
import { DevSeedRefused, assertSeedAllowed, runDevSeed } from './modules/campaigns/dev-seed';

async function main() {
  // Checked before parsing the full config, so a deployed environment never gets further.
  const appEnv = process.env.APP_ENV ?? 'local';
  if (appEnv === 'production' || appEnv === 'staging') {
    throw new DevSeedRefused(`The dev seed refuses to run when APP_ENV=${appEnv}.`);
  }
  const env = loadServerEnv();
  assertSeedAllowed(env);
  const db = createPrismaClient(env.DATABASE_URL);
  try {
    const result = await runDevSeed(env, db);
    const out = (s: string) => process.stdout.write(`${s}\n`);
    if (!result) {
      out('Dev seed already applied (dev-brand-owner@clipx.test exists). Nothing changed.');
      return;
    }
    out('Dev seed applied. Test accounts (passwords are shown only now):');
    for (const a of result.accounts)
      out(`  ${a.role.padEnd(16)} ${a.email.padEnd(34)} ${a.password}`);
    out(`[TEST] brand organization: ${result.organizationId}`);
    out(`[TEST] agency organization: ${result.agencyOrganizationId} (active client of the brand)`);
    out(`[TEST] campaigns (funding: ${SIMULATED_FUNDING_LABEL}):`);
    for (const c of result.campaigns) out(`  ${c.status.padEnd(10)} ${c.slug}`);
    out('Run the worker to activate SCHEDULED campaigns (campaign-scheduling job).');
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof DevSeedRefused ? e.message : e);
  process.exit(1);
});
