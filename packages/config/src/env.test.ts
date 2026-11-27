import { describe, expect, it } from 'vitest';
import { ConfigError, corsOrigins, loadServerEnv } from './env';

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
});
