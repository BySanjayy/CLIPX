import type { Request } from 'express';
import { Prisma, type Tx } from '@clipx/database';
import { sha256Hex, stableStringify } from '@clipx/utilities';
import type { AppContext } from '../context';
import { AppError } from './http';

const KEY_RE = /^[A-Za-z0-9_-]{8,100}$/;
const TTL_MS = 24 * 60 * 60 * 1000;

export interface IdempotentResult<T> {
  status: number;
  body: T;
  replayed: boolean;
}

/**
 * MS §39 idempotency: same key + same payload returns the stored result; same
 * key + different payload is IDEMPOTENCY_CONFLICT. The key is claimed and the
 * result stored in the SAME transaction as the domain operation, so a crash
 * mid-way leaves no half-applied state and no stale "in progress" claim.
 */
export async function withIdempotency<T>(
  ctx: AppContext,
  req: Request,
  operation: (tx: Tx) => Promise<{ status: number; body: T }>,
  opts: {
    required: boolean;
    /** Transaction limits for operations that fan out to many rows (default: Prisma's 5 s). */
    tx?: { maxWait?: number; timeout?: number };
  } = { required: true },
): Promise<IdempotentResult<T>> {
  const key = req.get('idempotency-key');
  if (!key) {
    if (opts.required) {
      throw new AppError(
        'VALIDATION_FAILED',
        'Idempotency-Key header is required for this request.',
        {
          fields: { 'Idempotency-Key': 'Required' },
        },
      );
    }
    const r = await ctx.db.$transaction((tx) => operation(tx), opts.tx);
    return { ...r, replayed: false };
  }
  if (!KEY_RE.test(key)) {
    throw new AppError('VALIDATION_FAILED', 'Idempotency-Key must be 8-100 URL-safe characters.');
  }
  const scope = `${req.auth?.userId ?? 'anon'}:${req.method} ${req.baseUrl}${req.route?.path ?? req.path}`;
  const fingerprint = sha256Hex(stableStringify({ params: req.params, body: req.body ?? null }));

  const existing = await ctx.db.idempotencyRecord.findUnique({
    where: { scope_key: { scope, key } },
  });
  if (existing && existing.expiresAt > new Date()) {
    if (existing.requestFingerprint !== fingerprint) throw new AppError('IDEMPOTENCY_CONFLICT');
    return {
      status: existing.responseStatus ?? 200,
      body: existing.responseBody as T,
      replayed: true,
    };
  }

  try {
    const result = await ctx.db.$transaction(async (tx) => {
      if (existing) await tx.idempotencyRecord.delete({ where: { id: existing.id } });
      const r = await operation(tx);
      await tx.idempotencyRecord.create({
        data: {
          scope,
          key,
          requestFingerprint: fingerprint,
          status: 'completed',
          responseStatus: r.status,
          responseBody: r.body as Prisma.InputJsonValue,
          expiresAt: new Date(Date.now() + TTL_MS),
        },
      });
      return r;
    }, opts.tx);
    return { ...result, replayed: false };
  } catch (e) {
    // A concurrent request with the same key won the race: replay its stored result.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      const winner = await ctx.db.idempotencyRecord.findUnique({
        where: { scope_key: { scope, key } },
      });
      if (winner) {
        if (winner.requestFingerprint !== fingerprint) throw new AppError('IDEMPOTENCY_CONFLICT');
        return {
          status: winner.responseStatus ?? 200,
          body: winner.responseBody as T,
          replayed: true,
        };
      }
    }
    throw e;
  }
}
