import { z } from 'zod';
import { ERROR_CODES } from './errors';

/** MS §30 standard success response. */
export interface SuccessEnvelope<T> {
  success: true;
  data: T;
  meta: { requestId: string; timestamp: string; pagination?: PageMeta };
}

/** MS §30 standard error response. */
export interface ErrorEnvelope {
  success: false;
  error: {
    code: string;
    message: string;
    details: Record<string, unknown>;
    requestId: string;
  };
}

export interface PageMeta {
  nextCursor: string | null;
  limit: number;
}

export const errorEnvelopeSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    details: z.record(z.string(), z.unknown()),
    requestId: z.string(),
  }),
});

export function successEnvelopeSchema<T extends z.ZodType>(data: T) {
  return z.object({
    success: z.literal(true),
    data,
    meta: z.object({
      requestId: z.string(),
      timestamp: z.string(),
      pagination: z.object({ nextCursor: z.string().nullable(), limit: z.number() }).optional(),
    }),
  });
}

/** Cursor pagination query (MS §30 / §49). */
export const pageQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type PageQuery = z.infer<typeof pageQuerySchema>;

/** Money on the wire: integer paise as a decimal string (D-012). */
export const moneyStringSchema = z
  .string()
  .regex(/^-?(0|[1-9][0-9]*)$/, 'Money must be an integer amount of paise as a string');
