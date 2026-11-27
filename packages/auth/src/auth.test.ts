import { describe, expect, it } from 'vitest';
import {
  assertMakerChecker,
  can,
  hashPassword,
  MakerCheckerViolation,
  signAccessToken,
  verifyAccessToken,
  verifyPassword,
} from './index';

const SECRET = 'test-secret-test-secret-test-secret!';

describe('password hashing', () => {
  it('hashes with argon2id and verifies', async () => {
    const h = await hashPassword('correct horse battery');
    expect(h.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(h, 'correct horse battery')).toBe(true);
    expect(await verifyPassword(h, 'wrong password!!')).toBe(false);
  });
  it('returns false for malformed hashes instead of throwing', async () => {
    expect(await verifyPassword('not-a-hash', 'x')).toBe(false);
  });
});

describe('access tokens', () => {
  it('round-trips claims', async () => {
    const t = await signAccessToken({ sub: 'u1', sid: 's1' }, SECRET, 60);
    expect(await verifyAccessToken(t, SECRET)).toEqual({
      ok: true,
      claims: { sub: 'u1', sid: 's1' },
    });
  });
  it('rejects a token signed with another secret', async () => {
    const t = await signAccessToken({ sub: 'u1', sid: 's1' }, SECRET, 60);
    expect(await verifyAccessToken(t, SECRET + 'x')).toEqual({ ok: false, reason: 'invalid' });
  });
  it('rejects tampered and alg=none tokens', async () => {
    const t = await signAccessToken({ sub: 'u1', sid: 's1' }, SECRET, 60);
    const [h, p] = t.split('.');
    const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    expect((await verifyAccessToken(`${none}.${p}.`, SECRET)).ok).toBe(false);
    expect((await verifyAccessToken(`${h}.${p}x.sig`, SECRET)).ok).toBe(false);
  });
});

describe('permission checks (MS §11)', () => {
  it('org permissions come only from membership in that org', () => {
    expect(
      can({ platformRoles: ['creator'], orgRole: 'brand_owner' }, 'campaign:budget:update'),
    ).toBe(true);
    expect(can({ platformRoles: ['creator'], orgRole: null }, 'campaign:read')).toBe(false);
    expect(can({ platformRoles: ['platform_admin'], orgRole: null }, 'submission:review')).toBe(
      false,
    );
  });
  it('analyst cannot modify budgets; moderator cannot fund', () => {
    expect(can({ platformRoles: [], orgRole: 'brand_analyst' }, 'campaign:budget:update')).toBe(
      false,
    );
    expect(can({ platformRoles: [], orgRole: 'brand_moderator' }, 'billing:fund')).toBe(false);
  });
  it('maker-checker rejects self-approval', () => {
    expect(() => assertMakerChecker('finance:adjustment:approve', 'u1', 'u1')).toThrow(
      MakerCheckerViolation,
    );
    expect(() => assertMakerChecker('finance:adjustment:approve', 'u1', 'u2')).not.toThrow();
  });
});
