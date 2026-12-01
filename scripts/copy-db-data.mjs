#!/usr/bin/env node
/**
 * Copy every row of one CLIPX PostgreSQL database into another, empty, already-migrated one.
 * Written for moving local development data from a WIN1252 cluster to a UTF-8 cluster
 * (docs/DEPLOYMENT.md "Moving the local development database to UTF-8", D-039). PostgreSQL
 * converts the text between encodings on the wire; WIN1252 to UTF-8 is lossless.
 *
 *   node scripts/copy-db-data.mjs --from <source url> --to <target url>            # dry run
 *   node scripts/copy-db-data.mjs --from <source url> --to <target url> --apply
 *
 * Safety:
 * - Both URLs are required; there are no defaults and nothing is read from .env.
 * - The source is only read, inside one READ ONLY REPEATABLE READ transaction.
 * - Without --apply nothing is written anywhere.
 * - The target must be UTF-8, migrated (same tables) and empty (only _prisma_migrations may
 *   have rows): run `pnpm db:migrate` on it first and do NOT seed it before the copy.
 * - The copy runs in one transaction on the target and is committed only when every table's
 *   row count and content hash equal the source and no foreign key is left without its
 *   parent. Any difference rolls everything back.
 * - Foreign keys and triggers are switched off for the load (session_replication_role =
 *   replica, needs a superuser, which the local `clipx` role is) so rows can be inserted in
 *   any order and append-only tables accept them; they are verified afterwards.
 *
 * Timestamps are copied as the instants stored in the source, unchanged.
 */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(ROOT, 'packages/database/package.json'));
const { Client } = require('pg');

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const from = opt('--from');
const to = opt('--to');
const apply = args.includes('--apply');
const SKIP = new Set(['_prisma_migrations']);
const q = (id) => `"${id.replace(/"/g, '""')}"`;
const fail = (msg) => {
  console.error(`copy-db-data: ${msg}`);
  process.exit(1);
};
if (!from || !to) fail('both --from <url> and --to <url> are required');
if (from === to) fail('--from and --to must be different databases');

async function tables(c) {
  const r = await c.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`,
  );
  return r.rows.map((x) => x.table_name);
}

/** Insertable columns of a table on the target, with the type to cast text values back to. */
async function columns(c, table) {
  const r = await c.query(
    `SELECT a.attname AS name, pg_catalog.format_type(a.atttypid, a.atttypmod) AS type
     FROM pg_attribute a
     WHERE a.attrelid = ('public.' || quote_ident($1))::regclass AND a.attnum > 0
       AND NOT a.attisdropped AND a.attgenerated = ''
     ORDER BY a.attnum`,
    [table],
  );
  return r.rows;
}

/** Every row as an array of text values, in a canonical order, plus a content hash. */
async function readAll(c, table, cols) {
  const list = cols.map((x) => `${q(x.name)}::text`).join(', ');
  const r = await c.query({ text: `SELECT ${list} FROM ${q(table)}`, rowMode: 'array' });
  const keyed = r.rows.map((row) => [JSON.stringify(row), row]);
  keyed.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const h = createHash('sha256');
  for (const [k] of keyed) h.update(k).update('\n');
  return { rows: keyed.map((x) => x[1]), hash: h.digest('hex') };
}

async function orphans(c) {
  const fks = await c.query(
    `SELECT con.conname, child.relname AS child, parent.relname AS parent,
            (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(con.conkey) WITH ORDINALITY k(attnum, ord)
               JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum) AS child_cols,
            (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(con.confkey) WITH ORDINALITY k(attnum, ord)
               JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.attnum) AS parent_cols
     FROM pg_constraint con
     JOIN pg_class child ON child.oid = con.conrelid
     JOIN pg_class parent ON parent.oid = con.confrelid
     JOIN pg_namespace n ON n.oid = child.relnamespace
     WHERE con.contype = 'f' AND n.nspname = 'public'`,
  );
  const bad = [];
  for (const f of fks.rows) {
    const notNull = f.child_cols.map((x) => `c.${q(x)} IS NOT NULL`).join(' AND ');
    const match = f.child_cols.map((x, i) => `p.${q(f.parent_cols[i])} = c.${q(x)}`).join(' AND ');
    const r = await c.query(
      `SELECT count(*)::int AS n FROM ${q(f.child)} c
       WHERE ${notNull} AND NOT EXISTS (SELECT 1 FROM ${q(f.parent)} p WHERE ${match})`,
    );
    if (r.rows[0].n > 0) bad.push(`${f.conname}: ${r.rows[0].n}`);
  }
  return { checked: fks.rows.length, bad };
}

const src = new Client({ connectionString: from });
const dst = new Client({ connectionString: to });
await src.connect();
await dst.connect();
let ok = false;
try {
  for (const c of [src, dst]) await c.query(`SET TIME ZONE 'UTC'`);
  await src.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const enc = async (c) => (await c.query('SHOW server_encoding')).rows[0].server_encoding;
  const [srcEnc, dstEnc] = [await enc(src), await enc(dst)];
  if (dstEnc !== 'UTF8') fail(`the target encoding is ${dstEnc}, not UTF8`);
  const [srcTables, dstTables] = [await tables(src), await tables(dst)];
  const missing = srcTables.filter((t) => !dstTables.includes(t));
  if (missing.length)
    fail(`the target has no table(s): ${missing.join(', ')} (run pnpm db:migrate on it)`);
  const work = srcTables.filter((t) => !SKIP.has(t));
  const notEmpty = [];
  for (const t of work) {
    const n = (await dst.query(`SELECT count(*)::int AS n FROM ${q(t)}`)).rows[0].n;
    if (n > 0) notEmpty.push(`${t} (${n})`);
  }
  if (notEmpty.length)
    fail(`the target is not empty: ${notEmpty.join(', ')} (do not seed before the copy)`);

  console.log(
    `source ${srcEnc}, target ${dstEnc}; ${work.length} tables; mode: ${apply ? 'APPLY' : 'dry run'}`,
  );
  if (apply) {
    const su = (await dst.query('SELECT rolsuper FROM pg_roles WHERE rolname = current_user'))
      .rows[0];
    if (!su?.rolsuper)
      fail('the target role is not a superuser (needed to defer foreign keys during the load)');
    await dst.query('BEGIN');
    await dst.query(`SET LOCAL session_replication_role = replica`);
  }
  let total = 0;
  const report = [];
  for (const t of work) {
    const cols = await columns(dst, t);
    const srcCols = new Set((await columns(src, t)).map((x) => x.name));
    const use = cols.filter((x) => srcCols.has(x.name));
    const data = await readAll(src, t, use);
    total += data.rows.length;
    if (apply && data.rows.length) {
      const per = Math.max(1, Math.min(500, Math.floor(60000 / use.length)));
      const names = use.map((x) => q(x.name)).join(', ');
      for (let i = 0; i < data.rows.length; i += per) {
        const chunk = data.rows.slice(i, i + per);
        const values = chunk
          .map(
            (_, r) => `(${use.map((x, k) => `$${r * use.length + k + 1}::${x.type}`).join(', ')})`,
          )
          .join(', ');
        await dst.query(`INSERT INTO ${q(t)} (${names}) VALUES ${values}`, chunk.flat());
      }
    }
    let same = null;
    if (apply) {
      const back = await readAll(dst, t, use);
      same = back.rows.length === data.rows.length && back.hash === data.hash;
    }
    report.push({ table: t, rows: data.rows.length, hash: data.hash.slice(0, 12), same });
  }
  console.log(`rows read from the source: ${total}`);
  if (!apply) {
    for (const r of report) if (r.rows) console.log(`  ${r.table}: ${r.rows}`);
    console.log('dry run: nothing was written. Re-run with --apply to copy.');
    ok = true;
  } else {
    const differ = report.filter((r) => !r.same).map((r) => r.table);
    const fk = await orphans(dst);
    // Serial or identity columns, if any, continue after the highest copied value.
    const seqs = await dst.query(
      `SELECT c.table_name, c.column_name, pg_get_serial_sequence('public.' || quote_ident(c.table_name), c.column_name) AS seq
       FROM information_schema.columns c WHERE c.table_schema = 'public'`,
    );
    for (const s of seqs.rows.filter((x) => x.seq)) {
      await dst.query(
        `SELECT setval($1, COALESCE((SELECT max(${q(s.column_name)}) FROM ${q(s.table_name)}), 1))`,
        [s.seq],
      );
    }
    if (differ.length || fk.bad.length) {
      await dst.query('ROLLBACK');
      fail(
        `verification failed, nothing was kept. Tables that differ: ${differ.join(', ') || 'none'}; ` +
          `foreign keys without a parent: ${fk.bad.join(', ') || 'none'}`,
      );
    }
    await dst.query('COMMIT');
    console.log(
      `copied and verified: ${report.length} tables, ${total} rows, every content hash equal, ` +
        `${fk.checked} foreign keys checked, 0 without a parent. Committed.`,
    );
    ok = true;
  }
} finally {
  await src.query('ROLLBACK').catch(() => {});
  if (!ok) await dst.query('ROLLBACK').catch(() => {});
  await src.end();
  await dst.end();
}
