import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';

// Load the repo-root .env (never committed). CI passes DATABASE_URL directly.
config({ path: '../../.env', quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx src/seed.ts' },
  datasource: {
    // `prisma generate` does not connect, so a placeholder is fine when unset.
    url: process.env.DATABASE_URL ?? 'postgresql://unset@localhost:5432/unset',
  },
});
