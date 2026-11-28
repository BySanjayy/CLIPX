import { describe, expect, it } from 'vitest';
import { ConfigError, corsOrigins, loadServerEnv, trustProxySetting } from './env';

const base = { DATABASE_URL: 'postgresql://x@localhost/db', JWT_ACCESS_SECRET: 'a'.repeat(32) };

describe('loadServerEnv', () => {
  it('applies safe defaults', () => {
    const env = loadServerEnv(base);
    expect(env.API_PORT).toBe(4000);
    expect(env.REAL_MONEY_ENABLED).toBe(false);
    expect(env.COOKIE_SECURE).toBe(false);
  });
  it('fails fast on weak secrets without echoing values', () => {
    try {
      loadServerEnv({ DATABASE_URL: 'x', JWT_ACCESS_SECRET: 'short-secret-value' });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      expect(String(e)).toContain('JWT_ACCESS_SECRET');
      expect(String(e)).not.toContain('short-secret-value');
    }
  });
  it('enforces production hardening', () => {
    expect(() => loadServerEnv({ ...base, APP_ENV: 'production' })).toThrow(/COOKIE_SECURE/);
  });
  it('blocks real money outside production', () => {
    expect(() => loadServerEnv({ ...base, REAL_MONEY_ENABLED: 'true' })).toThrow(
      /REAL_MONEY_ENABLED/,
    );
  });
  it('parses the CORS allowlist', () => {
    expect(
      corsOrigins(loadServerEnv({ ...base, CORS_ORIGINS: 'http://a.test, http://b.test' })),
    ).toEqual(['http://a.test', 'http://b.test']);
  });
  it('refuses a production build that does not name its environment', () => {
    expect(() => loadServerEnv({ ...base, NODE_ENV: 'production' })).toThrow(/APP_ENV/);
  });
  it('hardens staging like production', () => {
    expect(() => loadServerEnv({ ...base, APP_ENV: 'staging' })).toThrow(/COOKIE_SECURE/);
    expect(() =>
      loadServerEnv({
        ...base,
        APP_ENV: 'staging',
        COOKIE_SECURE: 'true',
        EMAIL_TRANSPORT: 'console',
      }),
    ).toThrow(/EMAIL_TRANSPORT/);
  });
  it('treats empty env values as unset (CORS falls back to WEB_ORIGIN)', () => {
    const env = loadServerEnv({ ...base, CORS_ORIGINS: '', REDIS_URL: '', COOKIE_DOMAIN: '' });
    expect(corsOrigins(env)).toEqual(['http://localhost:3000']);
    expect(env.REDIS_URL).toBeUndefined();
    expect(env.COOKIE_DOMAIN).toBeUndefined();
  });
  const deployed = {
    ...base,
    APP_ENV: 'production',
    COOKIE_SECURE: 'true',
    EMAIL_TRANSPORT: 'smtp',
    SMTP_URL: 'smtp://mail.internal:587',
  };
  it('blocks deployed environments until client-IP trust is configured and verified (D-019)', () => {
    expect(() => loadServerEnv(deployed)).toThrow(/TRUST_PROXY/);
    expect(() => loadServerEnv({ ...deployed, TRUST_PROXY: '10.0.0.0/8' })).toThrow(
      /CLIENT_IP_TOPOLOGY_VERIFIED/,
    );
    const ok = loadServerEnv({
      ...deployed,
      TRUST_PROXY: '10.0.0.0/8',
      CLIENT_IP_TOPOLOGY_VERIFIED: 'true',
    });
    expect(trustProxySetting(ok)).toEqual(['10.0.0.0/8']);
  });
  it('rejects hop-count or blanket proxy trust', () => {
    expect(() => loadServerEnv({ ...base, TRUST_PROXY: '1' })).toThrow(/explicitly/);
    expect(() => loadServerEnv({ ...base, TRUST_PROXY: 'true' })).toThrow(/explicitly/);
    expect(trustProxySetting(loadServerEnv(base))).toBe(false);
  });
  it('refuses every simulation and gated capability in production', () => {
    const prod = { ...deployed, TRUST_PROXY: '10.0.0.0/8', CLIENT_IP_TOPOLOGY_VERIFIED: 'true' };
    for (const k of [
      'SANDBOX_FUNDING_ENABLED',
      'SANDBOX_PLATFORM_CONNECTIONS_ENABLED',
      'UPLOADS_DEV_SCAN_AUTOCLEAN',
      'UPLOADS_ENABLED',
      'ADMIN_APPROVALS_ENABLED',
    ]) {
      expect(() => loadServerEnv({ ...prod, [k]: 'true' }), k).toThrow(new RegExp(k));
    }
    expect(() =>
      loadServerEnv({ ...prod, REAL_MONEY_ENABLED: 'true', SANDBOX_FUNDING_ENABLED: 'true' }),
    ).toThrow(/REAL_MONEY_ENABLED/);
  });
  it('allows simulation outside production', () => {
    const env = loadServerEnv({ ...base, SANDBOX_FUNDING_ENABLED: 'true', APP_ENV: 'test' });
    expect(env.SANDBOX_FUNDING_ENABLED).toBe(true);
  });
});

describe('local/test-only simulation gates (P-3, D-023, D-025)', () => {
  /** Minimal env that otherwise passes validation in each APP_ENV. */
  const envFor = (APP_ENV: string): Record<string, string> => ({
    ...base,
    APP_ENV,
    ...(APP_ENV === 'staging' || APP_ENV === 'production'
      ? {
          COOKIE_SECURE: 'true',
          EMAIL_TRANSPORT: 'smtp',
          SMTP_URL: 'smtp://mail.internal:587',
          TRUST_PROXY: '10.0.0.0/8',
          CLIENT_IP_TOPOLOGY_VERIFIED: 'true',
        }
      : {}),
  });
  const ALL = ['local', 'test', 'dev', 'staging', 'production'] as const;
  it('every APP_ENV boots with the gates off', () => {
    for (const appEnv of ALL) {
      const env = loadServerEnv(envFor(appEnv));
      expect(env.APP_ENV, appEnv).toBe(appEnv);
      expect(env.SANDBOX_PLATFORM_CONNECTIONS_ENABLED).toBe(false);
      expect(env.UPLOADS_DEV_SCAN_AUTOCLEAN).toBe(false);
    }
  });
  for (const gate of [
    'SANDBOX_PLATFORM_CONNECTIONS_ENABLED',
    'UPLOADS_DEV_SCAN_AUTOCLEAN',
  ] as const) {
    it(`${gate} is accepted in local and test only`, () => {
      for (const appEnv of ['local', 'test'] as const) {
        expect(loadServerEnv({ ...envFor(appEnv), [gate]: 'true' })[gate], appEnv).toBe(true);
      }
      for (const appEnv of ['dev', 'staging', 'production'] as const) {
        let err: unknown;
        try {
          loadServerEnv({ ...envFor(appEnv), [gate]: 'true' });
        } catch (e) {
          err = e;
        }
        expect(err, appEnv).toBeInstanceOf(ConfigError);
        const issues = (err as ConfigError).issues.filter((i) => i.startsWith(`${gate}:`));
        expect(issues, appEnv).toHaveLength(1);
        expect(issues[0], appEnv).toMatch(/local and test only/);
      }
    });
  }
  it('SANDBOX_FUNDING_ENABLED stays allowed everywhere except production (D-022)', () => {
    for (const appEnv of ['local', 'test', 'dev', 'staging'] as const) {
      expect(
        loadServerEnv({ ...envFor(appEnv), SANDBOX_FUNDING_ENABLED: 'true' })
          .SANDBOX_FUNDING_ENABLED,
        appEnv,
      ).toBe(true);
    }
    expect(() =>
      loadServerEnv({ ...envFor('production'), SANDBOX_FUNDING_ENABLED: 'true' }),
    ).toThrow(/SANDBOX_FUNDING_ENABLED/);
  });
});
