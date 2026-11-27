import type { CookieOptions, Response } from 'express';
import type { ServerEnv } from '@clipx/config';

export const ACCESS_COOKIE = 'clipx_at';
export const REFRESH_COOKIE = 'clipx_rt';
export const CSRF_COOKIE = 'clipx_csrf';
/** Refresh cookie is only sent to auth endpoints. */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

function base(env: ServerEnv): CookieOptions {
  return {
    secure: env.COOKIE_SECURE,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };
}

export function setAuthCookies(
  res: Response,
  env: ServerEnv,
  accessToken: string,
  refreshToken: string,
) {
  res.cookie(ACCESS_COOKIE, accessToken, {
    ...base(env),
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: env.ACCESS_TOKEN_TTL_SECONDS * 1000,
  });
  res.cookie(REFRESH_COOKIE, refreshToken, {
    ...base(env),
    httpOnly: true,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
    maxAge: env.REFRESH_TOKEN_TTL_SECONDS * 1000,
  });
}

export function clearAuthCookies(res: Response, env: ServerEnv) {
  res.clearCookie(ACCESS_COOKIE, { ...base(env), path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...base(env), path: REFRESH_COOKIE_PATH });
}

/** Readable (non-HttpOnly) CSRF cookie for the double-submit pattern. */
export function setCsrfCookie(res: Response, env: ServerEnv, token: string) {
  res.cookie(CSRF_COOKIE, token, { ...base(env), httpOnly: false, sameSite: 'lax', path: '/' });
}
