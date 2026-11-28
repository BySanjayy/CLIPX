import { defineConfig, devices } from '@playwright/test';

/**
 * E2E against the production builds of web + api (run `pnpm build` first).
 * Needs PostgreSQL: locally `pnpm db:start` (D-015), in CI a service container. The suite writes
 * to the database in DATABASE_URL; point it at a throwaway database to keep local data.
 *
 * `pnpm test:e2e` runs two shards, each with freshly started servers: one process cannot run
 * the whole suite because the API's per-IP limits (D-019: 100 logins per 15 minutes, 60 email
 * verifications per hour) are not relaxed for tests and a single run reaches them (D-038).
 * `pnpm --filter @clipx/web test:e2e:single <spec>` runs chosen specs in one invocation.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:3000', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'pnpm --filter @clipx/api start',
      // Local/test-only capabilities exercised by the Phase 2 specs (production refuses both).
      env: {
        APP_ENV: 'test',
        ADMIN_APPROVALS_ENABLED: 'true',
        SANDBOX_FUNDING_ENABLED: 'true',
        SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'true',
      },
      url: 'http://localhost:4000/api/v1/health/ready',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @clipx/web start',
      url: 'http://localhost:3000',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
