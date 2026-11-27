import { ipKeyGenerator, rateLimit, type Options } from 'express-rate-limit';
import { ERROR_MESSAGES } from '@clipx/contracts';

/**
 * In-memory limiter (single process). Phase 1 local default per D-015; a Redis
 * store is required before running more than one API instance (Phase 4 hardening).
 */
export function limiter(
  name: string,
  windowMs: number,
  limit: number,
  keyExtra?: (body: unknown) => string,
) {
  const opts: Partial<Options> = {
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    identifier: name,
    keyGenerator: (req) => {
      // ipKeyGenerator groups IPv6 by /56 subnet so clients cannot rotate addresses to evade limits.
      const ip = ipKeyGenerator(req.ip ?? '0.0.0.0');
      return keyExtra ? `${name}:${ip}:${keyExtra(req.body)}` : `${name}:${ip}`;
    },
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMITED',
          message: ERROR_MESSAGES.RATE_LIMITED,
          details: {},
          requestId: req.requestId,
        },
      });
    },
  };
  return rateLimit(opts);
}

export const emailKey = (body: unknown) =>
  typeof body === 'object' && body && 'email' in body
    ? String((body as { email: unknown }).email)
        // Same normalisation as the Zod email schema, so ' a@x.in' cannot get its own budget.
        .trim()
        .toLowerCase()
        .slice(0, 254)
    : '';
