import type { Request, RequestHandler } from 'express';
import { z } from 'zod';
import type { CampaignSummaryDto } from '@clipx/contracts';
import { Prisma, type Tx } from '@clipx/database';
import { AppError } from '../../lib/http';

export const idParam = z.object({ id: z.uuid() });

/** Creator-only actions (joining, applying, bookmarks, sandbox connections). */
export const requireCreator: RequestHandler = (req, _res, next) => {
  if (!req.auth) return next(new AppError('AUTH_REQUIRED'));
  if (!isCreator(req)) {
    return next(new AppError('PERMISSION_DENIED', 'Only creator accounts can do this.'));
  }
  next();
};

export const isCreator = (req: Request) => !!req.auth?.platformRoles.includes('creator');

// ───────────── Opaque cursors (base64url JSON) ─────────────

export function encodeCursor(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

export function decodeCursor<S extends z.ZodType>(schema: S, raw: string): z.infer<S> {
  try {
    const parsed = schema.safeParse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
    if (parsed.success) return parsed.data;
  } catch {
    // fall through to the validation error
  }
  throw new AppError('VALIDATION_FAILED', 'The page cursor is invalid.', {
    fields: { cursor: 'Invalid cursor' },
  });
}

const idCursorSchema = z.strictObject({ id: z.uuid() });

/**
 * Row-id cursor for Prisma lists ordered by (createdAt desc, id desc). Prisma resolves the
 * cursor row's sort values in the database, so microsecond timestamps never lose precision.
 */
export function idCursorArgs(raw: string | undefined): { cursor?: { id: string }; skip?: number } {
  if (!raw) return {};
  const { id } = decodeCursor(idCursorSchema, raw);
  return { cursor: { id }, skip: 1 };
}

export function idPage<T extends { id: string }>(rows: T[], limit: number) {
  const page = rows.slice(0, limit);
  return {
    page,
    meta: {
      limit,
      nextCursor: rows.length > limit ? encodeCursor({ id: page[page.length - 1]!.id }) : null,
    },
  };
}

/** Serialize concurrent joins/accepts on one campaign (capacity + duplicate checks). */
export async function lockCampaign(tx: Tx, campaignId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM campaigns WHERE id = ${campaignId}::uuid FOR UPDATE`;
}

export const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

export function campaignSummary(c: {
  id: string;
  slug: string;
  title: string;
  status: CampaignSummaryDto['status'];
  visibility: CampaignSummaryDto['visibility'];
  brand: { name: string } | null;
  organization: { name: string };
}): CampaignSummaryDto {
  return {
    id: c.id,
    slug: c.slug,
    title: c.title,
    status: c.status,
    visibility: c.visibility,
    brandName: c.brand?.name ?? c.organization.name,
  };
}

export const summaryInclude = {
  brand: { select: { name: true } },
  organization: { select: { name: true } },
} as const;
