import type { RequestHandler } from 'express';
import { verifyAccessToken, can, type PermissionContext } from '@clipx/auth';
import { PLATFORM_ROLES, type Permission, type PlatformRole } from '@clipx/contracts';
import type { AppContext } from '../context';
import { AppError } from '../lib/http';
import { ACCESS_COOKIE } from '../lib/cookies';

/**
 * Resolves the caller from the access-token cookie (browsers) or Bearer header
 * (non-browser clients). The session row is checked on every request so that
 * revocation is immediate (MS §11 session revocation).
 */
export function authenticate(ctx: AppContext): RequestHandler {
  return async (req, _res, next) => {
    const header = req.get('authorization');
    const bearer = header && /^Bearer (.+)$/i.exec(header)?.[1];
    const cookie = req.cookies?.[ACCESS_COOKIE] as string | undefined;
    const token = cookie ?? bearer;
    if (!token) return next();
    const result = await verifyAccessToken(token, ctx.env.JWT_ACCESS_SECRET);
    if (!result.ok) return next();
    const session = await ctx.db.authSession.findUnique({
      where: { id: result.claims.sid },
      include: {
        user: {
          select: {
            id: true,
            status: true,
            emailVerifiedAt: true,
            roles: { where: { revokedAt: null }, select: { role: { select: { key: true } } } },
          },
        },
      },
    });
    if (
      !session ||
      session.userId !== result.claims.sub ||
      session.revokedAt ||
      session.expiresAt <= new Date()
    ) {
      return next();
    }
    if (session.user.status !== 'active') return next(new AppError('ACCOUNT_SUSPENDED'));
    const platformRoles = session.user.roles
      .map((r) => r.role.key)
      .filter((k): k is PlatformRole => (PLATFORM_ROLES as readonly string[]).includes(k));
    req.auth = {
      userId: session.userId,
      sessionId: session.id,
      platformRoles,
      emailVerified: !!session.user.emailVerifiedAt,
      reauthenticatedAt: session.reauthenticatedAt,
      via: cookie ? 'cookie' : 'bearer',
    };
    next();
  };
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.auth) return next(new AppError('AUTH_REQUIRED'));
  next();
};

export const requireVerifiedEmail: RequestHandler = (req, _res, next) => {
  if (!req.auth) return next(new AppError('AUTH_REQUIRED'));
  if (!req.auth.emailVerified)
    return next(new AppError('EMAIL_NOT_VERIFIED', 'Verify your email address first.'));
  next();
};

/** Platform-scope permission gate (admin, finance, risk). */
export function requirePlatformPermission(permission: Permission): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) return next(new AppError('AUTH_REQUIRED'));
    const ctx: PermissionContext = { platformRoles: req.auth.platformRoles, orgRole: null };
    if (!can(ctx, permission)) return next(new AppError('PERMISSION_DENIED'));
    next();
  };
}

/**
 * Sensitive administrative actions need a password re-entry on this session within
 * REAUTH_WINDOW_SECONDS (D-019). Use after an authorization check.
 */
export function requireRecentAuth(ctx: AppContext): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) return next(new AppError('AUTH_REQUIRED'));
    const at = req.auth.reauthenticatedAt;
    const fresh = at && Date.now() - at.getTime() <= ctx.env.REAUTH_WINDOW_SECONDS * 1000;
    if (!fresh) return next(new AppError('REAUTHENTICATION_REQUIRED'));
    next();
  };
}
