import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');
/** `FOO=` in an env file is an empty string; treat it as unset so defaults apply. */
const optionalString = z.preprocess((v) => (v === '' ? undefined : v), z.string().optional());

/**
 * Server environment schema. Parsed once at process start; the process refuses
 * to boot on invalid config (fail fast, no silent defaults for secrets).
 */
export const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_ENV: z.enum(['local', 'test', 'dev', 'staging', 'production']).default('local'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),

    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    WEB_ORIGIN: z.url().default('http://localhost:3000'),
    /** Comma-separated CORS allowlist; defaults to WEB_ORIGIN. */
    CORS_ORIGINS: optionalString,
    PUBLIC_API_URL: z.url().default('http://localhost:4000'),

    DATABASE_URL: z.string().min(1),
    REDIS_URL: optionalString,

    /** HS256 secret for short-lived access tokens. Min 32 chars. */
    JWT_ACCESS_SECRET: z.string().min(32),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    REFRESH_TOKEN_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(3600)
      .default(60 * 60 * 24 * 30),
    COOKIE_SECURE: bool.default(false),
    COOKIE_DOMAIN: optionalString,

    EMAIL_TRANSPORT: z.enum(['console', 'smtp']).default('console'),
    SMTP_URL: optionalString,
    EMAIL_FROM: z.string().default('CLIPX <no-reply@clipx.local>'),

    /** Real money must stay off until legal/provider approvals are recorded (D-013). */
    REAL_MONEY_ENABLED: bool.default(false),

    /** Interface the API binds to (D-019). Containers override with 0.0.0.0. */
    API_HOST: z.string().default('127.0.0.1'),
    /**
     * Proxies whose X-Forwarded-For is trusted: comma-separated IPs/CIDRs or proxy-addr
     * keywords (loopback, linklocal, uniquelocal). Unset = trust none (D-019).
     */
    TRUST_PROXY: optionalString,
    /** Set by operations only after verifying the edge overwrites/appends XFF (D-019). */
    CLIENT_IP_TOPOLOGY_VERIFIED: bool.default(false),
    /** 12 h maximum session for privileged platform roles (D-019). */
    ADMIN_SESSION_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(900)
      .default(60 * 60 * 12),
    /** Window in which a password re-entry counts as recent authentication (D-019). */
    REAUTH_WINDOW_SECONDS: z.coerce.number().int().min(60).max(3600).default(600),

    // Simulation and gated capabilities (D-022..D-026, D-029). All fail closed in production.
    SANDBOX_FUNDING_ENABLED: bool.default(false),
    SANDBOX_PLATFORM_CONNECTIONS_ENABLED: bool.default(false),
    UPLOADS_ENABLED: bool.default(false),
    UPLOADS_DEV_SCAN_AUTOCLEAN: bool.default(false),
    ADMIN_APPROVALS_ENABLED: bool.default(false),
  })
  .superRefine((env, ctx) => {
    // A production build must say which deployed environment it is; the 'local'
    // default would otherwise silently skip all hardening below.
    if (env.NODE_ENV === 'production' && (env.APP_ENV === 'local' || env.APP_ENV === 'test')) {
      ctx.addIssue({
        code: 'custom',
        path: ['APP_ENV'],
        message: 'must be dev, staging or production when NODE_ENV=production',
      });
    }
    if (env.APP_ENV === 'production' || env.APP_ENV === 'staging') {
      if (!env.COOKIE_SECURE)
        ctx.addIssue({
          code: 'custom',
          path: ['COOKIE_SECURE'],
          message: `must be true in ${env.APP_ENV}`,
        });
      if (env.EMAIL_TRANSPORT === 'console')
        ctx.addIssue({
          code: 'custom',
          path: ['EMAIL_TRANSPORT'],
          message: `console transport not allowed in ${env.APP_ENV}`,
        });
    }
    if (env.EMAIL_TRANSPORT === 'smtp' && !env.SMTP_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_URL'],
        message: 'required when EMAIL_TRANSPORT=smtp',
      });
    }
    const deployed = env.APP_ENV === 'production' || env.APP_ENV === 'staging';
    if (deployed && !env.TRUST_PROXY) {
      ctx.addIssue({
        code: 'custom',
        path: ['TRUST_PROXY'],
        message: `must list the trusted proxies in ${env.APP_ENV} (D-019)`,
      });
    }
    if (deployed && !env.CLIENT_IP_TOPOLOGY_VERIFIED) {
      ctx.addIssue({
        code: 'custom',
        path: ['CLIENT_IP_TOPOLOGY_VERIFIED'],
        message: `deployment blocked until client-IP derivation is verified (D-019, DEPLOYMENT.md)`,
      });
    }
    if (env.TRUST_PROXY && /^(true|\d+)$/i.test(env.TRUST_PROXY.trim())) {
      ctx.addIssue({
        code: 'custom',
        path: ['TRUST_PROXY'],
        message: 'must name proxies explicitly; hop counts and "true" are not allowed (D-019)',
      });
    }
    if (env.APP_ENV === 'production') {
      const simulation: (keyof typeof env)[] = [
        'SANDBOX_FUNDING_ENABLED',
        'SANDBOX_PLATFORM_CONNECTIONS_ENABLED',
        'UPLOADS_DEV_SCAN_AUTOCLEAN',
      ];
      for (const k of simulation)
        if (env[k])
          ctx.addIssue({
            code: 'custom',
            path: [k],
            message: 'simulation is never allowed in production',
          });
      if (env.UPLOADS_ENABLED)
        ctx.addIssue({
          code: 'custom',
          path: ['UPLOADS_ENABLED'],
          message:
            'blocked in production until durable storage and malware scanning are verified (D-025)',
        });
      if (env.ADMIN_APPROVALS_ENABLED)
        ctx.addIssue({
          code: 'custom',
          path: ['ADMIN_APPROVALS_ENABLED'],
          message: 'blocked in production until administrator 2FA exists (D-026)',
        });
    }
    if (env.REAL_MONEY_ENABLED && (env.SANDBOX_FUNDING_ENABLED || env.APP_ENV !== 'production')) {
      ctx.addIssue({
        code: 'custom',
        path: ['REAL_MONEY_ENABLED'],
        message: 'only allowed in production after approvals, never with sandbox funding',
      });
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export class ConfigError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid configuration:\n  ${issues.join('\n  ')}`);
    this.name = 'ConfigError';
  }
}

/** Parse env. Error messages name the variable but never echo its value (it may be a secret). */
export function loadServerEnv(source: Record<string, string | undefined> = process.env): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    );
  }
  return result.data;
}

export function corsOrigins(env: ServerEnv): string[] {
  return (env.CORS_ORIGINS ?? env.WEB_ORIGIN)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Express `trust proxy` value from TRUST_PROXY (D-019): explicit list, or false = trust none. */
export function trustProxySetting(env: ServerEnv): string[] | false {
  const list = (env.TRUST_PROXY ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length ? list : false;
}
