import { PrismaPg } from '@prisma/adapter-pg';
import type { PoolConfig } from 'pg';
import { PrismaClient } from '../generated/prisma/client';

export { Prisma, PrismaClient } from '../generated/prisma/client';
export type * from '../generated/prisma/models';

/** PostgreSQL startup option: UTC is the session default TimeZone of the connection. */
const UTC_SESSION = '-c TimeZone=UTC';

/**
 * Pool settings for `databaseUrl` with session TimeZone UTC on every pooled connection.
 *
 * The pg driver adapter sends a JS Date as UTC wall-clock text without an offset and reads a
 * timestamptz back as if its text were UTC. That is only correct in a UTC session: in any
 * other zone every instant written through Prisma is stored shifted by the zone's offset, raw
 * SQL comparisons with now() are wrong, and around a daylight-saving change values do not
 * even round-trip. The zone is sent in the startup packet, so it holds for every connection
 * the pool opens, overrides the server, database and role defaults, and survives RESET.
 *
 * pg lets the connection string override the pool config, and a later `-c` overrides an
 * earlier one: `options` already present in the URL (or in PGOPTIONS) are kept and the
 * TimeZone setting is appended to them.
 */
function utcPoolConfig(databaseUrl: string): PoolConfig {
  const withUtc = (existing: string | null | undefined) =>
    [existing, UTC_SESSION].filter(Boolean).join(' ');
  let url: URL | null;
  try {
    url = new URL(databaseUrl);
  } catch {
    url = null; // not a URL: pg reports it when it connects
  }
  const fromUrl = url?.searchParams.get('options') ?? null;
  if (url && fromUrl !== null) {
    url.searchParams.set('options', withUtc(fromUrl));
    return { connectionString: url.toString() };
  }
  return { connectionString: databaseUrl, options: withUtc(process.env.PGOPTIONS) };
}

/**
 * The only place application code creates a database connection (API, worker, seeds, tests).
 * Every connection runs with session TimeZone UTC (see {@link utcPoolConfig}).
 */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  const adapter = new PrismaPg(utcPoolConfig(databaseUrl));
  return new PrismaClient({ adapter });
}

/** Interactive transaction client type. */
export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
