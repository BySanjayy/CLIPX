/**
 * Safe seed (MS §51): reference data only — RBAC catalog, feature flags (all
 * money-moving flags OFF), and TEST-ONLY commercial settings (D-013).
 * No users, passwords, or personal data are seeded. Refuses to run in production.
 */
import { config } from 'dotenv';
import { createPrismaClient } from './client';
import { syncRbacCatalog } from './rbac-seed';

config({ path: '../../.env', quiet: true });

const FLAGS: [string, string][] = [
  ['payments.live', 'Real-money brand funding. OFF until provider + legal approval (D-013).'],
  ['payouts.live', 'Real creator payouts. OFF until provider + legal approval (D-013).'],
  ['auth.google', 'Google sign-in. OFF until OAuth credentials are configured.'],
  ['auth.phone_otp', 'Phone OTP. OFF until an approved SMS provider is configured.'],
  ['auth.two_factor', 'TOTP two-factor authentication. Not implemented in Phase 1.'],
  ['marketplace.referrals', 'Referral rewards. Money-moving parts gated until Phase 3/4 (D-003).'],
];

async function main() {
  if (process.env.APP_ENV === 'production') throw new Error('Seed refuses to run in production.');
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const db = createPrismaClient(url);
  try {
    await syncRbacCatalog(db);
    for (const [key, description] of FLAGS) {
      await db.featureFlag.upsert({
        where: { key },
        create: { key, description, enabled: false },
        update: {},
      });
    }
    // Placeholder commercial settings: explicitly TEST-ONLY, values intentionally not set here.
    // Phase 3 seeds the MS §23 test defaults with isTestOnly=true.
    console.warn('Seed complete: RBAC catalog, feature flags (all OFF).');
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
