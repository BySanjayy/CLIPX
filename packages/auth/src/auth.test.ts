import { describe, expect, it } from 'vitest';
import { PLATFORM_ROLES, type PlatformRole } from '@clipx/contracts';
import {
  assertMakerChecker,
  can,
  hashPassword,
  MakerCheckerViolation,
  platformPermissions,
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
  it('submission:read follows PERMISSIONS_MATRIX §4.1: member denied (P-5)', () => {
    for (const orgRole of [
      'brand_owner',
      'brand_admin',
      'brand_moderator',
      'brand_analyst',
    ] as const)
      expect(can({ platformRoles: [], orgRole }, 'submission:read'), orgRole).toBe(true);
    expect(can({ platformRoles: [], orgRole: 'brand_member' }, 'submission:read')).toBe(false);
    expect(can({ platformRoles: [], orgRole: 'brand_member' }, 'campaign:read')).toBe(true);
    expect(can({ platformRoles: [], orgRole: 'brand_member' }, 'org:read')).toBe(true);
  });
  it('support queue: read for support, risk and super admin; work for support and super admin (P-1)', () => {
    const read = (r: PlatformRole) => can({ platformRoles: [r] }, 'admin:support:read');
    const work = (r: PlatformRole) => can({ platformRoles: [r] }, 'admin:support:tickets');
    expect(PLATFORM_ROLES.filter(read)).toEqual(['support_agent', 'risk_reviewer', 'super_admin']);
    expect(PLATFORM_ROLES.filter(work)).toEqual(['support_agent', 'super_admin']);
    expect(platformPermissions(['platform_admin']).has('admin:support:read')).toBe(false);
  });
  it('maker-checker rejects self-approval', () => {
    expect(() => assertMakerChecker('finance:adjustment:approve', 'u1', 'u1')).toThrow(
      MakerCheckerViolation,
    );
    expect(() => assertMakerChecker('finance:adjustment:approve', 'u1', 'u2')).not.toThrow();
  });
});
