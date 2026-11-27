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
    if (env.REAL_MONEY_ENABLED && env.APP_ENV !== 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['REAL_MONEY_ENABLED'],
        message: 'only allowed in production after approvals',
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
