import { describe, expect, it } from 'vitest';
import { loadServerEnv, type ServerEnv } from '@clipx/config';
import type { PrismaClient } from '@clipx/database';
import { platformConnectionsFor } from './index';

/**
 * P-3 (D-023): simulated platform connections are local/test only. Config validation refuses
 * the gate in dev, staging and production; this adapter refuses it again even if a value
 * slipped past validation (defence in depth).
 */
const base = { DATABASE_URL: 'postgresql://x@localhost/db', JWT_ACCESS_SECRET: 'a'.repeat(32) };
const fakeDb = {} as PrismaClient;
const envIn = (APP_ENV: ServerEnv['APP_ENV']): ServerEnv => ({
  ...loadServerEnv(base),
  APP_ENV,
  SANDBOX_PLATFORM_CONNECTIONS_ENABLED: true,
});

describe('platform connection sandbox outside local/test (P-3)', () => {
  it('is used in local and test when the gate and flag are on', () => {
    for (const appEnv of ['local', 'test'] as const) {
      expect(platformConnectionsFor(envIn(appEnv), fakeDb, true).kind, appEnv).toBe('sandbox');
      expect(platformConnectionsFor(envIn(appEnv), fakeDb, false).kind, appEnv).toBe('unavailable');
    }
  });
  it('is never used in dev, staging or production, whatever the env value says', () => {
    for (const appEnv of ['dev', 'staging', 'production'] as const) {
      expect(platformConnectionsFor(envIn(appEnv), fakeDb, true).kind, appEnv).toBe('unavailable');
    }
  });
});
