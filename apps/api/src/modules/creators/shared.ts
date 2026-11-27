import type { RequestHandler } from 'express';
import type { AvailabilityStatus } from '@clipx/contracts';
import { Prisma, type Tx } from '@clipx/database';
import { AppError } from '../../lib/http';

export const PHASE3: AvailabilityStatus = 'available_with_tracking_phase_3';
export const PHASE4: AvailabilityStatus = 'available_with_payments_phase_4';

/** `{ key: null }` for every key of an availability map: unknown values are never invented. */
export function nullsFor<K extends string>(map: Record<K, AvailabilityStatus>): Record<K, null> {
  return Object.fromEntries(Object.keys(map).map((k) => [k, null])) as Record<K, null>;
}

/** /creators/me routes are the creator workspace: the platform role `creator` is required. */
export const requireCreator: RequestHandler = (req, _res, next) => {
  if (!req.auth) return next(new AppError('AUTH_REQUIRED'));
  if (!req.auth.platformRoles.includes('creator')) {
    return next(new AppError('PERMISSION_DENIED', 'This needs a creator account.'));
  }
  next();
};

/**
 * A file referenced by a profile or brand must be a live, clean upload of the right purpose
 * owned by the caller (avatars) or by the organization (logos). A file the caller cannot
 * see is reported exactly like a missing one (no existence leak).
 */
export async function assertUsableFile(
  tx: Tx,
  fileId: string,
  scope: { ownerUserId: string } | { organizationId: string },
  purpose: 'avatar' | 'brand_logo',
  field: string,
): Promise<void> {
  const f = await tx.file.findFirst({ where: { id: fileId, deletedAt: null, ...scope } });
  if (!f) {
    throw new AppError('VALIDATION_FAILED', 'The selected file was not found.', {
      fields: { [field]: 'File not found' },
    });
  }
  if (f.purpose !== purpose) {
    throw new AppError('VALIDATION_FAILED', 'The selected file was not uploaded for this use.', {
      fields: { [field]: `Upload the file with purpose ${purpose}` },
    });
  }
  if (f.scanStatus !== 'clean') {
    throw new AppError(
      'UPLOAD_REJECTED',
      'This file cannot be used until it passes a malware scan.',
      { fields: { [field]: 'File not scanned clean' }, scanStatus: f.scanStatus },
    );
  }
}

export const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** Cursor page from `limit + 1` rows. */
export function pageOf<T extends { id: string }>(rows: T[], limit: number) {
  const page = rows.slice(0, limit);
  return {
    page,
    meta: { limit, nextCursor: rows.length > limit ? page[page.length - 1]!.id : null },
  };
}

export const invalidCursor = () =>
  new AppError('VALIDATION_FAILED', 'The cursor is not valid for this list.', {
    fields: { cursor: 'Invalid cursor' },
  });

/**
 * Organization names placed in notifications (which are also emailed) lose control
 * characters and anything URL-like, so the platform cannot relay phishing text (D-030).
 */
export function safeOrgName(input: string, fallback: string): string {
  const cleaned = input
    // eslint-disable-next-line no-control-regex -- removing control characters is the point
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  if (!cleaned) return fallback;
  const urlLike = /(https?:|\/\/|www\.|@|\b[a-z0-9-]+\.(?:[a-z]{2,}|xn--[a-z0-9-]+)\b)/i;
  return urlLike.test(cleaned) ? fallback : cleaned;
}

/** Only the changed keys of `next` relative to `current` (for audit before/after). */
export function diff<T extends Record<string, unknown>>(
  current: Record<string, unknown>,
  next: T,
): { before: Record<string, unknown>; after: Record<string, unknown> } {
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(next)) {
    if (v === undefined) continue;
    const cur = current[k];
    const same = JSON.stringify(cur ?? null) === JSON.stringify(v ?? null);
    if (!same) {
      before[k] = cur ?? null;
      after[k] = v ?? null;
    }
  }
  return { before, after };
}
