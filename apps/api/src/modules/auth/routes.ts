import { Router, type Request } from 'express';
import { z } from 'zod';
import {
  emailRequestSchema,
  loginRequestSchema,
  passwordChangeSchema,
  passwordResetSchema,
  registerRequestSchema,
  tokenRequestSchema,
} from '@clipx/contracts';
import type { AppContext } from '../../context';
import { AppError, iso, parse, send } from '../../lib/http';
import { clearAuthCookies, CSRF_COOKIE, REFRESH_COOKIE, setAuthCookies } from '../../lib/cookies';
import { limiter } from '../../lib/rate-limit';
import { requireAuth } from '../../middleware/auth';
import * as auth from './service';

const MIN = 60_000;

export function authRoutes(ctx: AppContext): Router {
  const r = Router();
  // Approved limits (D-019). Login abuse is further throttled per (email, IP) in throttle.ts.
  const loginLimit = [
    limiter('login', 15 * MIN, 20, 'ip+email'),
    limiter('login-ip', 15 * MIN, 100, 'ip'),
  ];
  const registerLimit = [
    limiter('register-ip', 60 * MIN, 100, 'ip'),
    limiter('register-ip-email', 60 * MIN, 5, 'ip+email'),
  ];
  const forgotLimit = [
    limiter('reset-email', 60 * MIN, 5, 'email'),
    limiter('reset-ip', 60 * MIN, 20, 'ip'),
  ];
  const resetSubmitLimit = limiter('reset-submit-ip', 60 * MIN, 20, 'ip');
  const verifyLimit = limiter('email-verify', 60 * MIN, 60, 'ip');

  /** Hands the browser its CSRF token (double-submit). The csrf middleware sets the cookie. */
  r.get('/csrf', (req, res) =>
    send(req, res, 200, { csrfToken: req.cookies[CSRF_COOKIE] as string }),
  );

  r.post('/register', ...registerLimit, async (req, res) => {
    const input = parse(registerRequestSchema, req.body);
    await auth.register(ctx, req, input);
    send(req, res, 202, {
      status: 'verification_email_sent',
      message: 'If this email can be used, we have sent a verification link.',
    });
  });

  r.post('/login', ...loginLimit, async (req, res) => {
    const { email, password } = parse(loginRequestSchema, req.body);
    const tokens = await auth.login(ctx, req, email, password);
    setAuthCookies(res, ctx.env, tokens.accessToken, tokens.refreshToken);
    send(req, res, 200, { twoFactorRequired: false, sessionId: tokens.sessionId });
  });

  r.post('/refresh', async (req, res) => {
    const presented = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (!presented) throw new AppError('AUTH_REQUIRED');
    try {
      const tokens = await auth.refresh(ctx, req, presented);
      setAuthCookies(res, ctx.env, tokens.accessToken, tokens.refreshToken);
      send(req, res, 200, { sessionId: tokens.sessionId });
    } catch (e) {
      clearAuthCookies(res, ctx.env);
      throw e;
    }
  });

  /**
   * Who is logging out: the access token if still valid, otherwise the refresh cookie
   * (its path covers /api/v1/auth). Without this fallback, logging out after the 15-minute
   * access cookie expired left the 30-day session alive on shared computers.
   */
  const caller = async (req: Request) =>
    req.auth
      ? { userId: req.auth.userId, sessionId: req.auth.sessionId }
      : auth.sessionFromRefreshToken(ctx, req.cookies?.[REFRESH_COOKIE] as string | undefined);

  r.post('/logout', async (req, res) => {
    const who = await caller(req);
    if (who)
      await auth.revokeSessions(ctx, req, who.userId, { sessionId: who.sessionId }, 'logout');
    clearAuthCookies(res, ctx.env);
    res.status(204).end(); // idempotent: logging out twice is not an error
  });

  r.post('/logout-all', async (req, res) => {
    const who = await caller(req);
    clearAuthCookies(res, ctx.env);
    if (!who) throw new AppError('AUTH_REQUIRED');
    await auth.revokeSessions(ctx, req, who.userId, {}, 'logout_all');
    res.status(204).end();
  });

  r.post('/email/verification/request', verifyLimit, requireAuth, async (req, res) => {
    await auth.requestEmailVerification(ctx, req, req.auth!.userId);
    send(req, res, 202, { status: 'verification_email_sent' });
  });

  r.post('/email/verification/confirm', verifyLimit, async (req, res) => {
    const { token } = parse(tokenRequestSchema, req.body);
    await auth.confirmEmailVerification(ctx, req, token);
    send(req, res, 200, { emailVerified: true });
  });

  r.post('/password/forgot', ...forgotLimit, async (req, res) => {
    const { email } = parse(emailRequestSchema, req.body);
    await auth.forgotPassword(ctx, req, email);
    send(req, res, 202, {
      status: 'reset_email_sent',
      message: 'If an account exists for this email, we have sent a reset link.',
    });
  });

  r.post('/password/reset', resetSubmitLimit, async (req, res) => {
    const { token, password } = parse(passwordResetSchema, req.body);
    await auth.resetPassword(ctx, req, token, password);
    clearAuthCookies(res, ctx.env);
    send(req, res, 200, { passwordReset: true });
  });

  r.post('/password/change', ...loginLimit, requireAuth, async (req, res) => {
    const { currentPassword, newPassword } = parse(passwordChangeSchema, req.body);
    await auth.changePassword(
      ctx,
      req,
      req.auth!.userId,
      req.auth!.sessionId,
      currentPassword,
      newPassword,
    );
    send(req, res, 200, { passwordChanged: true });
  });

  /** Recent authentication for sensitive admin actions (D-019). */
  r.post('/reauthenticate', ...loginLimit, requireAuth, async (req, res) => {
    const { password } = parse(z.object({ password: z.string().min(1).max(128) }), req.body);
    const at = await auth.reauthenticate(ctx, req, req.auth!.userId, req.auth!.sessionId, password);
    send(req, res, 200, {
      reauthenticatedAt: at.toISOString(),
      validForSeconds: ctx.env.REAUTH_WINDOW_SECONDS,
    });
  });

  r.get('/sessions', requireAuth, async (req, res) => {
    const sessions = await ctx.db.authSession.findMany({
      where: { userId: req.auth!.userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
      take: 50,
    });
    send(
      req,
      res,
      200,
      sessions.map((s) => ({
        id: s.id,
        userAgent: s.userAgent,
        ipAddress: s.ipAddress,
        createdAt: iso(s.createdAt),
        lastUsedAt: iso(s.lastUsedAt),
        current: s.id === req.auth!.sessionId,
      })),
    );
  });

  r.delete('/sessions/:sessionId', requireAuth, async (req, res) => {
    const sessionId = String(req.params.sessionId);
    // A malformed id cannot match any session: answer 404 like any other miss (never a DB error/500).
    if (!z.uuid().safeParse(sessionId).success) throw new AppError('NOT_FOUND');
    const count = await auth.revokeSessions(
      ctx,
      req,
      req.auth!.userId,
      { sessionId },
      'user_revoked',
    );
    // Same 404 whether the session is someone else's or does not exist (no IDOR leak).
    if (count === 0) throw new AppError('NOT_FOUND');
    if (req.params.sessionId === req.auth!.sessionId) clearAuthCookies(res, ctx.env);
    res.status(204).end();
  });

  // Gated until providers/credentials exist (MS §11; EP §9). Endpoints exist so clients get a clear answer.
  const gated = (feature: string) => (_req: unknown, _res: unknown) => {
    throw new AppError('FEATURE_DISABLED', `${feature} is not available yet.`, { feature });
  };
  r.get('/google/start', gated('Google sign-in'));
  r.get('/google/callback', gated('Google sign-in'));
  r.post('/phone/otp/request', gated('Phone verification'));
  r.post('/phone/otp/verify', gated('Phone verification'));
  r.post('/2fa/setup', gated('Two-factor authentication'));
  r.post('/2fa/verify', gated('Two-factor authentication'));
  r.post('/2fa/disable', gated('Two-factor authentication'));

  return r;
}
