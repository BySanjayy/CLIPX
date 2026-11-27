/**
 * Safe seed (MS §51): reference data only — RBAC catalog, feature flags (all
 * money-moving flags OFF), and TEST-ONLY commercial settings (D-013).
 * No users, passwords, or personal data are seeded. Refuses to run in production.
 */
import { config } from 'dotenv';
import { createPrismaClient } from './client';
import { FEATURE_FLAGS } from '@clipx/config/flags';
import { syncRbacCatalog } from './rbac-seed';

config({ path: '../../.env', quiet: true });

const FLAGS = Object.entries(FEATURE_FLAGS);

/** MS §10.2 default campaign categories (admin-configurable later, /admin/categories). */
export const DEFAULT_CATEGORIES = [
  'Gaming',
  'Technology',
  'Podcasts',
  'Entertainment',
  'Education',
  'Fashion',
  'Beauty',
  'Fitness',
  'Finance',
  'Music',
  'Sports',
  'Food',
  'Lifestyle',
  'Business',
  'Movies',
  'Other',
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
    for (const [i, name] of DEFAULT_CATEGORIES.entries()) {
      const slug = name.toLowerCase();
      await db.campaignCategory.upsert({
        where: { slug },
        create: { slug, name, sortOrder: i },
        update: {},
      });
    }
    // D-028: no fee, tax, commission or payout values are seeded. Pricing reads report
    // "unconfigured" until approved values exist.
    // Legacy flag names from Phase 1 (renamed by D-029) are removed if present.
    await db.featureFlag.deleteMany({
      where: { key: { in: ['payments.live', 'payouts.live', 'marketplace.referrals'] } },
    });
    console.warn('Seed complete: RBAC catalog, feature flags (all OFF), campaign categories.');
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
