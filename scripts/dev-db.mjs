#!/usr/bin/env node
/**
 * Local development PostgreSQL without Docker (D-015).
 * Runs real PostgreSQL binaries from the embedded-postgres package as the
 * current user. Data persists in .local/pg (git-ignored). Ctrl+C to stop.
 *
 *   pnpm db:start
 *
 * Connection: postgresql://clipx:clipx-local-dev@localhost:54329/clipx
 * These are local-only credentials for a loopback database, not secrets.
 */
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(join(process.cwd(), 'packages/database/package.json'));
const { default: EmbeddedPostgres } = await import(
  'file://' + require.resolve('embedded-postgres').replace(/\\/g, '/')
);

const dataDir = join(process.cwd(), '.local', 'pg');
const fresh = !existsSync(join(dataDir, 'PG_VERSION'));
const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  port: 54329,
  user: 'clipx',
  password: 'clipx-local-dev',
  persistent: true,
  // UTF-8 regardless of the OS locale (Windows defaults to WIN1252, which rejects Hindi text).
  initdbFlags: ['--encoding=UTF8', '--no-locale'],
  postgresFlags: ['-c', 'listen_addresses=localhost'],
});

if (fresh) await pg.initialise();
await pg.start();
if (fresh) {
  await pg.createDatabase('clipx');
}
console.warn('PostgreSQL running: postgresql://clipx:clipx-local-dev@localhost:54329/clipx');
try {
  const client = pg.getPgClient('clipx');
  await client.connect();
  const { rows } = await client.query("SELECT current_setting('server_encoding') AS enc");
  await client.end();
  if (rows[0]?.enc !== 'UTF8') {
    console.warn(
      `WARNING: this cluster uses ${rows[0]?.enc} encoding, so non-Latin-1 text (e.g. Hindi) fails. ` +
        'It was created before UTF-8 was enforced and is kept as is (D-035). Do not delete or ' +
        're-create .local/pg without a backup and explicit approval; use a separate UTF-8 cluster ' +
        '(DEPLOYMENT.md, "Database encoding") for work that needs non-Latin text.',
    );
  }
} catch {
  // The encoding check is advisory; the database keeps running.
}
console.warn('Press Ctrl+C to stop.');

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
