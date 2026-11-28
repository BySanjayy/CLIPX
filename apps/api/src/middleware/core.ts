import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { newOpaqueToken, newRequestId } from '@clipx/utilities';
import type { ErrorEnvelope } from '@clipx/contracts';
import { Prisma } from '@clipx/database';
import type { AppContext } from '../context';
import { AppError } from '../lib/http';
import { CSRF_COOKIE, setCsrfCookie } from '../lib/cookies';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

/** Accept a well-formed inbound X-Request-Id (from the web proxy) or mint one. */
export const requestId: RequestHandler = (req, res, next) => {
  const inbound = req.get('x-request-id');
  req.requestId = inbound && REQUEST_ID_RE.test(inbound) ? inbound : newRequestId();
  res.setHeader('X-Request-Id', req.requestId);
  next();
};

/**
 * CSRF double-submit (MS §11, §45). Every cookie-carrying unsafe request must send
 * X-CSRF-Token equal to the clipx_csrf cookie. Bearer-only requests carry no
 * ambient credentials and are exempt. The cookie is minted on any response that lacks it.
 */
export function csrf(ctx: AppContext): RequestHandler {
  return (req, res, next) => {
    let cookieToken: string | undefined = req.cookies?.[CSRF_COOKIE];
    if (!cookieToken) {
      cookieToken = newOpaqueToken(24);
      setCsrfCookie(res, ctx.env, cookieToken);
      req.cookies[CSRF_COOKIE] = cookieToken;
      res.locals.csrfMinted = true;
    }
    if (SAFE_METHODS.has(req.method)) return next();
    const hasAmbientCredentials = Object.keys(req.cookies ?? {}).some(
      (k) => k.startsWith('clipx_') && k !== CSRF_COOKIE,
    );
    const usesBearer = /^Bearer /i.test(req.get('authorization') ?? '');
    if (!hasAmbientCredentials && usesBearer) return next();
    const header = req.get('x-csrf-token') ?? '';
    const ok =
      !res.locals.csrfMinted &&
      header.length === cookieToken.length &&
      timingSafeEqual(Buffer.from(header), Buffer.from(cookieToken));
    if (!ok) return next(new AppError('CSRF_INVALID'));
    next();
  };
}

export const notFound: RequestHandler = (_req, _res, next) => next(new AppError('NOT_FOUND'));

/**
 * P-7: the state-transition triggers (migration 20261128104940_state_transition_triggers) refuse
 * an invalid status pair with SQLSTATE 23514 and this message. Other CHECK violations keep
 * their 500.
 */
const TRANSITION_REFUSED =
  /^invalid status transition on (campaigns|campaign_applications|campaign_invitations): ([A-Z_]+) -> ([A-Z_]+)$/;
const TRANSITION_CODE = {
  campaigns: 'INVALID_CAMPAIGN_TRANSITION',
  // The services refuse these with CONFLICT (409) too; there is no per-entity code yet.
  campaign_applications: 'CONFLICT',
  campaign_invitations: 'CONFLICT',
} as const;

function transitionRefused(err: unknown): AppError | null {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) return null;
  const cause = (
    err.meta?.driverAdapterError as
      { cause?: { originalCode?: string; originalMessage?: string } } | undefined
  )?.cause;
  const m = cause?.originalCode === '23514' && TRANSITION_REFUSED.exec(cause.originalMessage ?? '');
  if (!m) return null;
  const code = TRANSITION_CODE[m[1] as keyof typeof TRANSITION_CODE];
  return new AppError(
    code,
    code === 'CONFLICT' ? 'This action is not possible in the current state.' : undefined,
    { from: m[2], to: m[3] },
  );
}

export function errorHandler(ctx: AppContext): ErrorRequestHandler {
  return (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    let appErr: AppError;
    const refused = transitionRefused(err);
    if (err instanceof AppError) {
      appErr = err;
    } else if (refused) {
      // The services refuse invalid transitions before writing, so reaching the trigger means a
      // write skipped that check: a conflict for the client, a bug to log for us.
      ctx.logger.error(
        { err, requestId: req.requestId },
        'status transition refused by the database',
      );
      appErr = refused;
    } else if (isBodyParserError(err)) {
      appErr = new AppError(
        'VALIDATION_FAILED',
        'The request body is not valid JSON or is too large.',
      );
    } else {
      ctx.logger.error({ err, requestId: req.requestId }, 'unhandled error');
      appErr = new AppError('INTERNAL_ERROR');
    }
    if (appErr.status >= 500 && err instanceof AppError) {
      ctx.logger.error({ code: appErr.code, requestId: req.requestId }, appErr.message);
    }
    const body: ErrorEnvelope = {
      success: false,
      error: {
        code: appErr.code,
        message: appErr.message,
        details: appErr.details,
        requestId: req.requestId,
      },
    };
    res.status(appErr.status).json(body);
  };
}

function isBodyParserError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    typeof (err as { type: unknown }).type === 'string' &&
    ['entity.parse.failed', 'entity.too.large', 'encoding.unsupported'].includes(
      (err as { type: string }).type,
    )
  );
}
