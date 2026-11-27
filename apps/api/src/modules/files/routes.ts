import express, { Router } from 'express';
import { z } from 'zod';
import { safeFilename, sniffMime } from '@clipx/integrations';
import type { AppContext } from '../../context';
import { audit } from '../../lib/audit';
import { requireCapability, scanner, storage } from '../../lib/capabilities';
import { AppError, iso, parse, send } from '../../lib/http';
import { effectiveOrgAccess } from '../../lib/org-access';
import { limiter } from '../../lib/rate-limit';
import { requireAuth, requireVerifiedEmail } from '../../middleware/auth';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const PURPOSES = ['campaign_asset', 'avatar', 'brand_logo', 'support_attachment'] as const;
const uploadQuery = z.strictObject({
  purpose: z.enum(PURPOSES),
  organizationId: z.uuid().optional(),
});

export function toFileDto(f: {
  id: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  scanStatus: string;
  purpose: string;
  createdAt: Date;
}) {
  return {
    id: f.id,
    name: f.originalName,
    contentType: f.contentType,
    sizeBytes: f.sizeBytes,
    scanStatus: f.scanStatus,
    purpose: f.purpose,
    createdAt: iso(f.createdAt),
  };
}

/**
 * Uploads (D-025): local private storage behind StorageAdapter. Disabled unless
 * UPLOADS_ENABLED + flag uploads.enabled (production refuses UPLOADS_ENABLED).
 * MS §45 checks: size, allowed MIME by actual signature, safe filename, scan status.
 */
export function fileRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth);

  r.post(
    '/',
    requireVerifiedEmail,
    requireCapability(ctx, 'UPLOADS_ENABLED', 'uploads.enabled', 'disabled'),
    limiter('uploads', 60 * 60_000, 60, 'ip'),
    express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES }),
    async (req, res) => {
      const q = parse(uploadQuery, req.query);
      const body = req.body as Buffer;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        throw new AppError('VALIDATION_FAILED', 'The file is empty.');
      }
      const sniffed = sniffMime(body);
      const declared = (req.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
      if (!sniffed || sniffed !== declared) {
        throw new AppError(
          'UPLOAD_REJECTED',
          'This file type is not allowed or does not match its contents.',
          {
            allowed: ['image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'video/mp4'],
          },
        );
      }
      if (q.organizationId) {
        const access = await effectiveOrgAccess(ctx, req.auth!.userId, q.organizationId);
        if (!access) throw new AppError('NOT_FOUND');
        // Writing into an organization's storage needs a write permission (not read-only roles).
        if (
          !access.permissions.has('campaign:update') &&
          !access.permissions.has('org:brands:manage')
        ) {
          throw new AppError('PERMISSION_DENIED');
        }
      }
      let originalName = 'file';
      try {
        originalName = safeFilename(decodeURIComponent(req.get('x-filename') ?? 'file'));
      } catch {
        originalName = 'file'; // malformed percent-encoding: never a 500, never an orphan blob
      }
      const stored = await storage().put(body, q.purpose);
      const scan = await scanner(ctx).scan(body);
      const file = await ctx.db.$transaction(async (tx) => {
        const f = await tx.file.create({
          data: {
            ownerUserId: req.auth!.userId,
            organizationId: q.organizationId ?? null,
            purpose: q.purpose,
            storageKey: stored.storageKey,
            originalName,
            contentType: sniffed,
            sizeBytes: stored.sizeBytes,
            sha256: stored.sha256,
            scanStatus: scan.result,
            scanDetail: scan.detail.slice(0, 200),
          },
        });
        await audit(tx, req, {
          action: 'file.uploaded',
          entityType: 'file',
          entityId: f.id,
          organizationId: q.organizationId ?? null,
          metadata: { scanStatus: scan.result, scanner: scanner(ctx).kind },
        });
        return f;
      });
      send(req, res, 201, toFileDto(file));
    },
  );

  /** Metadata for the uploader or members of the file's organization. */
  r.get('/:id', async (req, res) => {
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const f = await ctx.db.file.findFirst({ where: { id, deletedAt: null } });
    if (!f || !(await canReadFile(ctx, req.auth!.userId, f))) throw new AppError('NOT_FOUND');
    send(req, res, 200, toFileDto(f));
  });

  /** Bytes only for clean files (D-025: pending/rejected/unknown are never served). */
  r.get('/:id/content', async (req, res) => {
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const f = await ctx.db.file.findFirst({ where: { id, deletedAt: null } });
    if (!f || !(await canReadFile(ctx, req.auth!.userId, f))) throw new AppError('NOT_FOUND');
    await sendFileContent(res, f);
  });

  return r;
}

async function canReadFile(
  ctx: AppContext,
  userId: string,
  f: { id: string; ownerUserId: string; organizationId: string | null },
): Promise<boolean> {
  if (f.ownerUserId === userId) return true;
  if (!f.organizationId) return false;
  const access = await effectiveOrgAccess(ctx, userId, f.organizationId);
  if (!access) return false;
  if (access.via === 'member') return true;
  // Delegated agencies read only files the client already uses on its own campaigns.
  const used = await ctx.db.campaign.findFirst({
    where: {
      organizationId: f.organizationId,
      OR: [
        { thumbnailFileId: f.id },
        { coverFileId: f.id },
        { assets: { some: { fileId: f.id } } },
      ],
    },
    select: { id: true },
  });
  return !!used;
}

/** Shared by other modules (e.g. campaign assets) after their own access check. */
export async function sendFileContent(
  res: express.Response,
  f: { storageKey: string; contentType: string; originalName: string; scanStatus: string },
): Promise<void> {
  if (f.scanStatus !== 'clean') {
    throw new AppError(
      'UPLOAD_REJECTED',
      'This file is not available until it passes a malware scan.',
      {
        scanStatus: f.scanStatus,
      },
    );
  }
  const bytes = await storage().get(f.storageKey);
  res.setHeader('Content-Type', f.contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${encodeURIComponent(f.originalName)}"`,
  );
  res.setHeader('Cache-Control', 'private, no-store');
  res.status(200).send(bytes);
}
