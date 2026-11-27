import { ipKeyGenerator, rateLimit, type Options } from 'express-rate-limit';
import { ERROR_MESSAGES } from '@clipx/contracts';

/**
 * In-memory limiter (single process). Phase 1 local default per D-015; a Redis
 * store is required before running more than one API instance (Phase 4 hardening).
 */
export type LimitKey = 'ip' | 'ip+email' | 'email';

/**
 * In-memory limiter (single process; Redis store required before multi-instance, G-02).
 * `key` selects what is counted: the client IP, the IP + body email, or the body email
 * alone (so one mailbox cannot be flooded from many IPs). Approved values: D-019.
 */
export function limiter(name: string, windowMs: number, limit: number, key: LimitKey = 'ip') {
  const opts: Partial<Options> = {
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    identifier: name,
    keyGenerator: (req) => {
      // ipKeyGenerator groups IPv6 by /56 subnet so clients cannot rotate addresses to evade limits.
      const ip = ipKeyGenerator(req.ip ?? '0.0.0.0');
      if (key === 'email') return `${name}:email:${emailKey(req.body) || ip}`;
      return key === 'ip+email' ? `${name}:${ip}:${emailKey(req.body)}` : `${name}:${ip}`;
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
