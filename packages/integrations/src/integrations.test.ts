import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadServerEnv } from '@clipx/config';
import type { PrismaClient } from '@clipx/database';
import {
  devAutocleanScanner,
  fundingGateFor,
  localStorageAdapter,
  noScanner,
  platformConnectionsFor,
  safeFilename,
  sniffMime,
} from './index';

const base = { DATABASE_URL: 'postgresql://x@localhost/db', JWT_ACCESS_SECRET: 'a'.repeat(32) };
const fakeDb = {} as PrismaClient;

describe('funding gate selection (D-022)', () => {
  it('is unfunded unless env gate AND flag are on', () => {
    expect(fundingGateFor(loadServerEnv(base), fakeDb, true).kind).toBe('unfunded');
    const on = loadServerEnv({ ...base, SANDBOX_FUNDING_ENABLED: 'true' });
    expect(fundingGateFor(on, fakeDb, false).kind).toBe('unfunded');
    expect(fundingGateFor(on, fakeDb, true).kind).toBe('sandbox');
  });
  it('never uses the sandbox in production, even if a value slipped through', async () => {
    const prodLike = {
      ...loadServerEnv(base),
      APP_ENV: 'production' as const,
      SANDBOX_FUNDING_ENABLED: true,
    };
    const gate = fundingGateFor(prodLike, fakeDb, true);
    expect(gate.kind).toBe('unfunded');
    expect(await gate.getStatus('c1', 100n)).toEqual({ status: 'not_funded', simulated: false });
  });
});

describe('platform connection check (D-023)', () => {
  it('fails closed outside the sandbox and never invents follower counts', async () => {
    const c = platformConnectionsFor(loadServerEnv(base), fakeDb, true);
    expect(c.kind).toBe('unavailable');
    expect(await c.check('u1', ['YOUTUBE'])).toEqual({ status: 'not_connected', source: 'none' });
    expect(await c.followerCount('u1', 'YOUTUBE')).toBeNull();
    const prodLike = {
      ...loadServerEnv(base),
      APP_ENV: 'production' as const,
      SANDBOX_PLATFORM_CONNECTIONS_ENABLED: true,
    };
    expect(platformConnectionsFor(prodLike, fakeDb, true).kind).toBe('unavailable');
  });
});

describe('storage and scanning (D-025)', () => {
  it('sniffs real file signatures, not names', () => {
    expect(sniffMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe(
      'image/png',
    );
    expect(sniffMime(Buffer.from('%PDF-1.7'))).toBe('application/pdf');
    expect(sniffMime(Buffer.from('<script>alert(1)</script>'))).toBeNull();
  });
  it('cleans filenames', () => {
    expect(safeFilename('../../etc/passwd')).toBe('passwd');
    expect(safeFilename('C:\\Users\\a\\photo<1>.png')).toBe('photo1.png');
    expect(safeFilename('\u0000')).toBe('file');
  });
  it('stores privately under the root and round-trips bytes', async () => {
    const s = localStorageAdapter(mkdtempSync(join(tmpdir(), 'clipx-store-')));
    const o = await s.put(Buffer.from('hello'), 'campaign_asset');
    expect(o.storageKey).toMatch(/^campaign_asset\/[0-9a-f-]{36}$/);
    expect((await s.get(o.storageKey)).toString()).toBe('hello');
    await expect(s.get('../outside')).rejects.toThrow();
  });
  it('treats "no scanner" as pending, never clean', async () => {
    expect((await noScanner.scan(Buffer.from('x'))).result).toBe('pending');
    expect((await devAutocleanScanner.scan(Buffer.from('x'))).detail).toMatch(/DEV STUB/);
  });
});
