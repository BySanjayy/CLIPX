import type { Request, Response } from 'express';
import type { z } from 'zod';
import {
  ERROR_MESSAGES,
  ERROR_STATUS,
  type ErrorCode,
  type PageMeta,
  type SuccessEnvelope,
} from '@clipx/contracts';

/** Domain error rendered as the MS §30 error envelope. Never carries stack traces to clients. */
export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message?: string,
    readonly details: Record<string, unknown> = {},
    status?: number,
  ) {
    super(message ?? ERROR_MESSAGES[code] ?? code);
    this.status = status ?? ERROR_STATUS[code];
    this.name = 'AppError';
  }
}

export function envelope<T>(req: Request, data: T, pagination?: PageMeta): SuccessEnvelope<T> {
  return {
    success: true,
    data,
    meta: {
      requestId: req.requestId,
      timestamp: new Date().toISOString(),
      ...(pagination ? { pagination } : {}),
    },
  };
}

export function send<T>(
  req: Request,
  res: Response,
  status: number,
  data: T,
  pagination?: PageMeta,
) {
  res.status(status).json(envelope(req, data, pagination));
}

/** Parse with Zod; failures become VALIDATION_FAILED with per-field messages. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const r = schema.safeParse(input);
  if (!r.success) {
    const fields: Record<string, string> = {};
    for (const issue of r.error.issues) {
      const key = issue.path.join('.') || '_';
      fields[key] ??= issue.message;
    }
    throw new AppError('VALIDATION_FAILED', undefined, { fields });
  }
  return r.data;
}

export const iso = (d: Date) => d.toISOString();
