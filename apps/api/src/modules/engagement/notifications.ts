import { Router } from 'express';
import { z } from 'zod';
import {
  GATED_NOTIFICATION_TYPES,
  isGatedNotificationType,
  notificationListQuerySchema,
  updateNotificationPreferencesSchema,
  type NotificationDto,
  type NotificationPreferencesDto,
} from '@clipx/contracts';
import type { Prisma } from '@clipx/database';
import type { AppContext } from '../../context';
import { audit } from '../../lib/audit';
import { AppError, iso, parse, send } from '../../lib/http';
import { NOTIFICATION_TYPES, type NotificationType } from '../../lib/notify';
import { requireAuth } from '../../middleware/auth';

/** A malformed id cannot match any row: answer 404 like any other miss (never a 500). */
export function idOr404(raw: unknown): string {
  const r = z.uuid().safeParse(raw);
  if (!r.success) throw new AppError('NOT_FOUND');
  return r.data;
}

function toNotificationDto(n: {
  id: string;
  type: string;
  title: string;
  body: string;
  data: Prisma.JsonValue;
  readAt: Date | null;
  createdAt: Date;
}): NotificationDto {
  const data =
    n.data && typeof n.data === 'object' && !Array.isArray(n.data)
      ? (n.data as Record<string, unknown>)
      : {};
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    data,
    readAt: n.readAt ? iso(n.readAt) : null,
    createdAt: iso(n.createdAt),
  };
}

/**
 * MS §41 in-app notifications. The database is the source of truth; clients poll
 * GET /unread-count. Every query is scoped to the caller: another user's notification
 * is indistinguishable from a missing one (404).
 */
export function notificationRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth);

  r.get('/', async (req, res) => {
    const q = parse(notificationListQuerySchema, req.query);
    const userId = req.auth!.userId;
    if (q.cursor) {
      // A cursor must be one of the caller's own rows (deleted ones included, so paging
      // survives a delete); anything else would reveal another user's timeline position.
      const own = await ctx.db.notification.findFirst({
        where: { id: q.cursor, userId },
        select: { id: true },
      });
      if (!own)
        throw new AppError('VALIDATION_FAILED', 'Invalid cursor.', {
          fields: { cursor: 'Invalid' },
        });
    }
    const rows = await ctx.db.notification.findMany({
      where: { userId, deletedAt: null, ...(q.unreadOnly ? { readAt: null } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, q.limit);
    send(req, res, 200, page.map(toNotificationDto), {
      limit: q.limit,
      nextCursor: rows.length > q.limit ? page[page.length - 1]!.id : null,
    });
  });

  r.get('/unread-count', async (req, res) => {
    const count = await ctx.db.notification.count({
      where: { userId: req.auth!.userId, readAt: null, deletedAt: null },
    });
    send(req, res, 200, { count });
  });

  r.post('/read-all', async (req, res) => {
    const result = await ctx.db.notification.updateMany({
      where: { userId: req.auth!.userId, readAt: null, deletedAt: null },
      data: { readAt: new Date() },
    });
    send(req, res, 200, { updated: result.count });
  });

  r.post('/:id/read', async (req, res) => {
    const id = idOr404(req.params.id);
    const userId = req.auth!.userId;
    // Idempotent: marking an already-read notification keeps its original readAt.
    await ctx.db.notification.updateMany({
      where: { id, userId, deletedAt: null, readAt: null },
      data: { readAt: new Date() },
    });
    const n = await ctx.db.notification.findFirst({ where: { id, userId, deletedAt: null } });
    if (!n) throw new AppError('NOT_FOUND');
    send(req, res, 200, toNotificationDto(n));
  });

  /** Soft delete: the row stays (dedupe keys keep working, so a replayed event cannot re-notify). */
  r.delete('/:id', async (req, res) => {
    const id = idOr404(req.params.id);
    const result = await ctx.db.notification.updateMany({
      where: { id, userId: req.auth!.userId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (result.count === 0) throw new AppError('NOT_FOUND');
    res.status(204).end();
  });

  return r;
}

const SMS_GATED_MESSAGE =
  'SMS notifications are not available yet. In-app and email notifications are available.';

/** True when the client tried to set an SMS preference anywhere in the body. */
function mentionsSms(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;
  if ('sms' in body) return true;
  const prefs = (body as { preferences?: unknown }).preferences;
  return (
    Array.isArray(prefs) &&
    prefs.some((p) => !!p && typeof p === 'object' && 'sms' in (p as object))
  );
}

async function loadPreferences(
  ctx: AppContext,
  userId: string,
): Promise<NotificationPreferencesDto> {
  const rows = await ctx.db.notificationPreference.findMany({ where: { userId } });
  const byType = new Map(rows.map((p) => [p.type, p]));
  return {
    // Every known type, with the effective values (no row = default on).
    preferences: NOTIFICATION_TYPES.map((type) => ({
      type,
      inApp: byType.get(type)?.inApp ?? true,
      email: byType.get(type)?.email ?? true,
      // Gated types (criterion 21) have no producer yet: shown, never deliverable or editable.
      available: !isGatedNotificationType(type),
    })),
    channels: { inApp: 'available', email: 'available', sms: 'feature_gated' },
  };
}

/** MS §41 GET|PATCH /notification-preferences. notify() reads these on every event. */
export function notificationPreferenceRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth);

  r.get('/', async (req, res) => {
    send(req, res, 200, await loadPreferences(ctx, req.auth!.userId));
  });

  r.patch('/', async (req, res) => {
    // Checked before schema validation so the client learns the channel is gated (criterion 31).
    if (mentionsSms(req.body)) {
      throw new AppError('FEATURE_DISABLED', SMS_GATED_MESSAGE, { channel: 'sms' });
    }
    const input = parse(updateNotificationPreferencesSchema, req.body);
    const known = new Set<string>(NOTIFICATION_TYPES);
    const fields: Record<string, string> = {};
    const seen = new Set<string>();
    // A gated type is a known feature that is not available yet: 403, not a validation error.
    const gated = input.preferences.find((p) => isGatedNotificationType(p.type));
    if (gated) {
      throw new AppError(
        'FEATURE_DISABLED',
        GATED_NOTIFICATION_TYPES[gated.type as NotificationType],
        { type: gated.type },
      );
    }
    input.preferences.forEach((p, i) => {
      if (!known.has(p.type)) fields[`preferences.${i}.type`] = 'Unknown notification type';
      else if (seen.has(p.type)) fields[`preferences.${i}.type`] = 'Listed more than once';
      seen.add(p.type);
    });
    if (Object.keys(fields).length) throw new AppError('VALIDATION_FAILED', undefined, { fields });

    const userId = req.auth!.userId;
    await ctx.db.$transaction(async (tx) => {
      for (const p of input.preferences) {
        const type = p.type as NotificationType;
        await tx.notificationPreference.upsert({
          where: { userId_type: { userId, type } },
          create: { userId, type, inApp: p.inApp ?? true, email: p.email ?? true },
          update: {
            ...(p.inApp !== undefined ? { inApp: p.inApp } : {}),
            ...(p.email !== undefined ? { email: p.email } : {}),
          },
        });
      }
      await audit(tx, req, {
        action: 'notification_preferences.updated',
        entityType: 'user',
        entityId: userId,
        metadata: {
          changes: input.preferences.map((p) => ({
            type: p.type,
            ...(p.inApp !== undefined ? { inApp: p.inApp } : {}),
            ...(p.email !== undefined ? { email: p.email } : {}),
          })),
        },
      });
    });
    send(req, res, 200, await loadPreferences(ctx, userId));
  });

  return r;
}
