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
import nodePg from 'pg';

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

export interface TestDatabaseOptions {
  /**
   * Default TimeZone of the test database (`ALTER DATABASE ... SET timezone`, e.g.
   * 'Asia/Kolkata'), to simulate a server or database that does not run in UTC. New sessions,
   * including the migration run, start in this zone unless the client sets its own.
   * Omitted: the cluster default is kept (initdb takes it from the operating system).
   */
  timeZone?: string;
}

/**
 * Sets the per-database default TimeZone of the database behind `url` (null removes it) and
 * returns the setting it replaced (null when there was none). The server quotes the database
 * name and the value, and refuses an unknown zone name.
 */
async function setDatabaseTimeZone(url: string, timeZone: string | null): Promise<string | null> {
  const client = new nodePg.Client({ connectionString: url });
  await client.connect();
  try {
    const before = await client.query<{ setting: string }>(
      `SELECT unnest(s.setconfig) AS setting FROM pg_db_role_setting s
       JOIN pg_database d ON d.oid = s.setdatabase
       WHERE d.datname = current_database() AND s.setrole = 0`,
    );
    const previous = before.rows
      .map((r) => /^timezone=(.*)$/i.exec(r.setting)?.[1])
      .find((v) => v !== undefined);
    const statement = await client.query<{ sql: string }>(
      timeZone === null
        ? `SELECT format('ALTER DATABASE %I RESET timezone', current_database()) AS sql`
        : `SELECT format('ALTER DATABASE %I SET timezone TO %L', current_database(), $1::text) AS sql`,
      timeZone === null ? [] : [timeZone],
    );
    await client.query(statement.rows[0]!.sql);
    return previous ?? null;
  } finally {
    await client.end();
  }
}

export async function startTestDatabase(options: TestDatabaseOptions = {}): Promise<TestDatabase> {
  const { timeZone } = options;
  if (process.env.TEST_DATABASE_URL) {
    const url = process.env.TEST_DATABASE_URL;
    // A database this helper did not create: its own default is put back on stop().
    const previous = timeZone ? await setDatabaseTimeZone(url, timeZone) : undefined;
    migrate(url);
    return {
      url,
      stop: async () => {
        if (previous !== undefined) await setDatabaseTimeZone(url, previous);
      },
    };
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
  if (timeZone) await setDatabaseTimeZone(url, timeZone);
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
