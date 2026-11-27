/**
 * Test helper: start a throwaway real PostgreSQL (embedded-postgres, D-015),
 * apply migrations, and return its URL. Used by integration tests.
 * If TEST_DATABASE_URL is set (CI with a Postgres service), that is used instead.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, () => {
      const addr = s.address();
      s.close(() =>
        typeof addr === 'object' && addr ? resolve(addr.port) : reject(new Error('no port')),
      );
    });
  });
}

export function migrate(databaseUrl: string): void {
  execFileSync(
    process.execPath,
    [join(PKG_DIR, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'],
    {
      cwd: PKG_DIR,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'pipe',
    },
  );
}

export interface TestDatabase {
  url: string;
  stop(): Promise<void>;
}

export async function startTestDatabase(): Promise<TestDatabase> {
  if (process.env.TEST_DATABASE_URL) {
    migrate(process.env.TEST_DATABASE_URL);
    return { url: process.env.TEST_DATABASE_URL, stop: async () => {} };
  }
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const dir = mkdtempSync(join(tmpdir(), 'clipx-pg-'));
  const port = await freePort();
  const pg = new EmbeddedPostgres({
    databaseDir: join(dir, 'data'),
    port,
    user: 'clipx',
    password: 'clipx-test-only',
    persistent: false,
    // UTF-8 regardless of the OS locale (Windows would otherwise give WIN1252, which rejects
    // Hindi and other non-Latin-1 text with a 500).
    initdbFlags: ['--encoding=UTF8', '--no-locale'],
    onLog: () => {},
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('clipx_test');
  const url = `postgresql://clipx:clipx-test-only@localhost:${port}/clipx_test`;
  migrate(url);
  return {
    url,
    stop: async () => {
      await pg.stop();
      // Windows can briefly keep the data files busy after stop; cleanup is best-effort so a
      // temp-dir EBUSY never fails a green test run (the OS temp dir is cleaned eventually).
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch (e) {
        console.warn(`test database cleanup skipped for ${dir}: ${(e as Error).message}`);
      }
    },
  };
}
