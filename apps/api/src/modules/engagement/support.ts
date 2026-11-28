import { Router, type Request } from 'express';
import { platformPermissions } from '@clipx/auth';
import {
  PLATFORM_ROLES,
  adminTicketQueueQuerySchema,
  assignTicketSchema,
  canTransitionTicket,
  createTicketSchema,
  staffTicketMessageSchema,
  staffTicketStatusSchema,
  ticketListQuerySchema,
  ticketReplySchema,
  type PlatformRole,
  type TicketDetailDto,
  type TicketDto,
  type TicketMessageDto,
  type TicketStatus,
} from '@clipx/contracts';
import type {
  FileModel,
  Prisma,
  SupportMessageModel,
  SupportTicketModel,
  Tx,
} from '@clipx/database';
import type { AppContext } from '../../context';
import { audit } from '../../lib/audit';
import { AppError, iso, parse, send } from '../../lib/http';
import { withIdempotency } from '../../lib/idempotency';
import { notify } from '../../lib/notify';
import {
  requireAuth,
  requirePlatformPermission,
  requireVerifiedEmail,
} from '../../middleware/auth';
import { loadCampaignForViewer } from '../campaigns/access';
import { sendFileContent } from '../files/routes';
import { idOr404 } from './notifications';

/** Ticket creation cap per requester (chosen: 10 per rolling hour), counted in PostgreSQL. */
export const TICKETS_PER_HOUR = 10;
const HOUR_MS = 60 * 60 * 1000;
const MAX_MESSAGES = 500;
/** Access records (staff reads/downloads) are audited but are not resolution history. */
const STAFF_ACCESS_ACTIONS = [
  'support_ticket.viewed_by_staff',
  'support_ticket.attachment_downloaded_by_staff',
];

const STATUS_LABEL: Record<TicketStatus, string> = {
  OPEN: 'open',
  PENDING_USER: 'waiting for your reply',
  ESCALATED: 'escalated to a senior support specialist',
  RESOLVED: 'resolved',
  CLOSED: 'closed',
};

type FileMeta = Pick<FileModel, 'id' | 'originalName' | 'contentType' | 'sizeBytes' | 'scanStatus'>;

function attachmentDto(f: FileMeta | undefined) {
  return f
    ? {
        id: f.id,
        name: f.originalName,
        contentType: f.contentType,
        sizeBytes: f.sizeBytes,
        scanStatus: f.scanStatus,
      }
    : null;
}

export function toTicketDto(t: SupportTicketModel): TicketDto {
  return {
    id: t.id,
    category: t.category,
    subject: t.subject,
    status: t.status,
    campaignId: t.campaignId,
    createdAt: iso(t.createdAt),
    updatedAt: iso(t.updatedAt),
    resolvedAt: t.resolvedAt ? iso(t.resolvedAt) : null,
    version: t.version,
  };
}

/** Attachments are referenced by id only (no FK in the schema): resolve them in one query. */
async function filesById(db: Tx | AppContext['db'], messages: SupportMessageModel[]) {
  const ids = [...new Set(messages.map((m) => m.attachmentFileId).filter((x): x is string => !!x))];
  if (!ids.length) return new Map<string, FileMeta>();
  const files = await db.file.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: { id: true, originalName: true, contentType: true, sizeBytes: true, scanStatus: true },
  });
  return new Map(files.map((f) => [f.id, f]));
}

/**
 * The requester's view. Internal notes are filtered in the query itself, so no code path
 * can hand them to the requester (criterion 32).
 */
async function requesterDetail(
  db: Tx | AppContext['db'],
  ticket: SupportTicketModel,
): Promise<TicketDetailDto> {
  const messages = await db.supportMessage.findMany({
    where: { ticketId: ticket.id, isInternal: false },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: MAX_MESSAGES,
  });
  const files = await filesById(db, messages);
  return {
    ...toTicketDto(ticket),
    messages: messages.map((m): TicketMessageDto => ({
      id: m.id,
      authorRole: m.authorId === ticket.requesterId ? 'requester' : 'staff',
      body: m.body,
      attachment: attachmentDto(m.attachmentFileId ? files.get(m.attachmentFileId) : undefined),
      createdAt: iso(m.createdAt),
    })),
  };
}

/** An attachment must be the author's own, non-deleted, malware-scan-clean file (D-025). */
async function requireCleanOwnFile(ctx: AppContext, userId: string, fileId: string): Promise<void> {
  const f = await ctx.db.file.findFirst({
    where: { id: fileId, ownerUserId: userId, deletedAt: null },
    select: { scanStatus: true },
  });
  if (!f) {
    throw new AppError('VALIDATION_FAILED', 'Attachment not found.', {
      fields: { attachmentFileId: 'Upload the file first, then attach it.' },
    });
  }
  if (f.scanStatus !== 'clean') {
    throw new AppError(
      'UPLOAD_REJECTED',
      'This attachment cannot be used until it passes a malware scan.',
      { scanStatus: f.scanStatus },
    );
  }
}

async function requireOwnTicket(ctx: AppContext, req: Request, rawId: unknown) {
  const id = idOr404(rawId);
  const t = await ctx.db.supportTicket.findFirst({ where: { id, requesterId: req.auth!.userId } });
  if (!t) throw new AppError('NOT_FOUND');
  return t;
}

/**
 * R-6: lock the ticket row for the rest of the transaction and read it again, so a reply
 * sees the latest committed status (a concurrent close or escalation either finished before
 * the lock was granted, or waits for this transaction).
 */
async function lockTicket(tx: Tx, id: string): Promise<SupportTicketModel> {
  await tx.$queryRaw`SELECT id FROM support_tickets WHERE id = ${id}::uuid FOR UPDATE`;
  return tx.supportTicket.findUniqueOrThrow({ where: { id } });
}

function ticketChanged(): AppError {
  return new AppError(
    'CONFLICT',
    'This ticket changed while you were viewing it. Reload and try again.',
  );
}

function ticketClosed(): AppError {
  return new AppError(
    'CONFLICT',
    'This ticket is closed. Open a new ticket if you still need help.',
    {
      status: 'CLOSED',
    },
  );
}

/** Cursor must be a row the caller may list; anything else is a 400, never a 500. */
async function checkCursor(ctx: AppContext, cursor: string | undefined, requesterId?: string) {
  if (!cursor) return;
  const row = await ctx.db.supportTicket.findFirst({
    where: { id: cursor, ...(requesterId ? { requesterId } : {}) },
    select: { id: true },
  });
  if (!row)
    throw new AppError('VALIDATION_FAILED', 'Invalid cursor.', { fields: { cursor: 'Invalid' } });
}

/**
 * MS §44 Support for the requester (creators, brand and agency members): ticket creation,
 * status, conversation history, attachments, copyright reports and the MS §10.4
 * "report campaign" action (category REPORT_CAMPAIGN).
 */
export function supportRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth);

  r.post('/tickets', requireVerifiedEmail, async (req, res) => {
    const input = parse(createTicketSchema, req.body);
    const userId = req.auth!.userId;
    // A campaign reference must be one the requester can see (404 otherwise, no existence leak).
    if (input.campaignId) await loadCampaignForViewer(ctx, req, { id: input.campaignId });
    if (input.attachmentFileId) await requireCleanOwnFile(ctx, userId, input.attachmentFileId);

    const result = await withIdempotency(ctx, req, async (tx) => {
      const recent = await tx.supportTicket.count({
        where: { requesterId: userId, createdAt: { gte: new Date(Date.now() - HOUR_MS) } },
      });
      if (recent >= TICKETS_PER_HOUR) {
        throw new AppError(
          'RATE_LIMITED',
          'You have opened several tickets in the last hour. Add details to an existing ticket or try again later.',
          { limit: TICKETS_PER_HOUR, windowMinutes: 60 },
        );
      }
      // Context only: the requester's own active workspace (never the reported campaign's org).
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { activeOrganizationId: true },
      });
      const orgId =
        user.activeOrganizationId &&
        (await tx.organizationMember.findUnique({
          where: { organizationId_userId: { organizationId: user.activeOrganizationId, userId } },
          select: { id: true },
        }))
          ? user.activeOrganizationId
          : null;
      const ticket = await tx.supportTicket.create({
        data: {
          requesterId: userId,
          organizationId: orgId,
          campaignId: input.campaignId ?? null,
          category: input.category,
          subject: input.subject,
        },
      });
      await tx.supportMessage.create({
        data: {
          ticketId: ticket.id,
          authorId: userId,
          body: input.body,
          isInternal: false,
          attachmentFileId: input.attachmentFileId ?? null,
        },
      });
      await audit(tx, req, {
        action: 'support_ticket.created',
        entityType: 'support_ticket',
        entityId: ticket.id,
        metadata: {
          category: input.category,
          campaignId: input.campaignId ?? null,
          hasAttachment: !!input.attachmentFileId,
        },
      });
      return { status: 201, body: await requesterDetail(tx, ticket) };
    });
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    send(req, res, result.status, result.body);
  });

  r.get('/tickets', async (req, res) => {
    const q = parse(ticketListQuerySchema, req.query);
    const userId = req.auth!.userId;
    await checkCursor(ctx, q.cursor, userId);
    const rows = await ctx.db.supportTicket.findMany({
      where: {
        requesterId: userId,
        ...(q.status ? { status: q.status } : {}),
        ...(q.category ? { category: q.category } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, q.limit);
    send(req, res, 200, page.map(toTicketDto), {
      limit: q.limit,
      nextCursor: rows.length > q.limit ? page[page.length - 1]!.id : null,
    });
  });

  r.get('/tickets/:id', async (req, res) => {
    const t = await requireOwnTicket(ctx, req, req.params.id);
    send(req, res, 200, await requesterDetail(ctx.db, t));
  });

  /** Requester reply: reopens a waiting or resolved ticket (an escalation stays escalated). */
  r.post('/tickets/:id/messages', requireVerifiedEmail, async (req, res) => {
    const t0 = await requireOwnTicket(ctx, req, req.params.id);
    const input = parse(ticketReplySchema, req.body);
    const userId = req.auth!.userId;
    if (input.attachmentFileId) await requireCleanOwnFile(ctx, userId, input.attachmentFileId);
    const result = await withIdempotency(
      ctx,
      req,
      async (tx) => {
        const t = await lockTicket(tx, t0.id);
        if (t.status === 'CLOSED') throw ticketClosed();
        const next: TicketStatus = t.status === 'ESCALATED' ? 'ESCALATED' : 'OPEN';
        // Version bumps on every requester reply so a staff decision made on a stale view
        // fails. Guarded on the status and version read under the lock, before any write.
        const guarded = await tx.supportTicket.updateMany({
          where: { id: t.id, version: t.version, status: t.status },
          data: {
            status: next,
            version: { increment: 1 },
            ...(next === 'OPEN' ? { resolvedAt: null } : {}),
          },
        });
        if (guarded.count !== 1) throw ticketChanged();
        const m = await tx.supportMessage.create({
          data: {
            ticketId: t.id,
            authorId: userId,
            body: input.body,
            isInternal: false,
            attachmentFileId: input.attachmentFileId ?? null,
          },
        });
        const updated = await tx.supportTicket.findUniqueOrThrow({ where: { id: t.id } });
        await audit(tx, req, {
          action: 'support_ticket.requester_replied',
          entityType: 'support_ticket',
          entityId: t.id,
          metadata: {
            messageId: m.id,
            from: t.status,
            to: next,
            hasAttachment: !!input.attachmentFileId,
          },
        });
        return { status: 201, body: await requesterDetail(tx, updated) };
      },
      { required: false },
    );
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    send(req, res, result.status, result.body);
  });

  /** Requester closes their own ticket. Closing a closed ticket is a no-op (idempotent). */
  r.post('/tickets/:id/close', async (req, res) => {
    const t = await requireOwnTicket(ctx, req, req.params.id);
    if (t.status === 'CLOSED') return send(req, res, 200, await requesterDetail(ctx.db, t));
    const body = await ctx.db.$transaction(async (tx) => {
      const r2 = await tx.supportTicket.updateMany({
        where: { id: t.id, version: t.version },
        data: {
          status: 'CLOSED',
          version: { increment: 1 },
          resolvedAt: t.resolvedAt ?? new Date(),
        },
      });
      if (r2.count === 0) throw ticketChanged();
      await audit(tx, req, {
        action: 'support_ticket.closed_by_requester',
        entityType: 'support_ticket',
        entityId: t.id,
        metadata: { from: t.status, to: 'CLOSED' },
      });
      return requesterDetail(tx, await tx.supportTicket.findUniqueOrThrow({ where: { id: t.id } }));
    });
    send(req, res, 200, body);
  });

  /** Download an attachment on a message the requester can see (never an internal note's). */
  r.get('/tickets/:id/messages/:messageId/attachment', async (req, res) => {
    const t = await requireOwnTicket(ctx, req, req.params.id);
    const messageId = idOr404(req.params.messageId);
    const m = await ctx.db.supportMessage.findFirst({
      where: { id: messageId, ticketId: t.id, isInternal: false },
    });
    if (!m?.attachmentFileId) throw new AppError('NOT_FOUND');
    const f = await ctx.db.file.findFirst({ where: { id: m.attachmentFileId, deletedAt: null } });
    if (!f) throw new AppError('NOT_FOUND');
    await sendFileContent(res, f);
  });

  return r;
}

// ───────────── Support staff (admin:support:read, admin:support:tickets) ─────────────

/**
 * P-1 (PERMISSIONS_MATRIX §4.2: support sees masked PII only): staff DTOs never carry the
 * requester's full email address, for any staff role. First character of the local part and
 * the full domain, e.g. "a***@example.com".
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

/** Staff view of ticket rows; requester and assignee names resolved in one query per page. */
async function staffTicketDtos(db: Tx | AppContext['db'], tickets: SupportTicketModel[]) {
  const ids = new Set<string>();
  for (const t of tickets) {
    ids.add(t.requesterId);
    if (t.assigneeId) ids.add(t.assigneeId);
  }
  const people = ids.size
    ? await db.user.findMany({
        where: { id: { in: [...ids] } },
        select: { id: true, displayName: true, email: true },
      })
    : [];
  const byId = new Map(people.map((p) => [p.id, p]));
  return tickets.map((t) => {
    const requester = byId.get(t.requesterId);
    const assignee = t.assigneeId ? byId.get(t.assigneeId) : undefined;
    return {
      ...toTicketDto(t),
      organizationId: t.organizationId,
      requester: requester
        ? {
            id: requester.id,
            displayName: requester.displayName,
            email: maskEmail(requester.email),
            emailMasked: true as const,
          }
        : null,
      assignee: assignee ? { id: assignee.id, displayName: assignee.displayName } : null,
    };
  });
}

async function staffTicketDto(db: Tx | AppContext['db'], t: SupportTicketModel) {
  return (await staffTicketDtos(db, [t]))[0]!;
}

async function staffDetail(db: Tx | AppContext['db'], t: SupportTicketModel) {
  const [base, messages, history] = await Promise.all([
    staffTicketDto(db, t),
    db.supportMessage.findMany({
      where: { ticketId: t.id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: MAX_MESSAGES,
    }),
    // Administrative resolution history (MS §44), from the append-only audit log.
    db.auditLog.findMany({
      where: {
        entityType: 'support_ticket',
        entityId: t.id,
        action: { notIn: STAFF_ACCESS_ACTIONS },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { action: true, actorUserId: true, metadata: true, createdAt: true },
    }),
  ]);
  const files = await filesById(db, messages);
  const authors = await db.user.findMany({
    where: { id: { in: [...new Set(messages.map((m) => m.authorId))] } },
    select: { id: true, displayName: true },
  });
  const authorName = new Map(authors.map((a) => [a.id, a.displayName]));
  return {
    ...base,
    messages: messages.map((m) => ({
      id: m.id,
      authorId: m.authorId,
      authorName: authorName.get(m.authorId) ?? null,
      authorRole: m.authorId === t.requesterId ? ('requester' as const) : ('staff' as const),
      isInternal: m.isInternal,
      body: m.body,
      attachment: attachmentDto(m.attachmentFileId ? files.get(m.attachmentFileId) : undefined),
      createdAt: iso(m.createdAt),
    })),
    history: history.map((h) => ({
      action: h.action,
      actorUserId: h.actorUserId,
      metadata: h.metadata,
      at: iso(h.createdAt),
    })),
  };
}

async function staffTicket(ctx: AppContext, rawId: unknown): Promise<SupportTicketModel> {
  const t = await ctx.db.supportTicket.findUnique({ where: { id: idOr404(rawId) } });
  if (!t) throw new AppError('NOT_FOUND');
  return t;
}

/** Holds admin:support:tickets (can work tickets) through an unrevoked platform role, and is active. */
async function isSupportStaff(ctx: AppContext, userId: string): Promise<boolean> {
  const user = await ctx.db.user.findUnique({
    where: { id: userId },
    select: {
      status: true,
      roles: { where: { revokedAt: null }, select: { role: { select: { key: true } } } },
    },
  });
  if (!user || user.status !== 'active') return false;
  const roles = user.roles
    .map((x) => x.role.key)
    .filter((k): k is PlatformRole => (PLATFORM_ROLES as readonly string[]).includes(k));
  return platformPermissions(roles).has('admin:support:tickets');
}

async function notifyRequester(
  tx: Tx,
  t: SupportTicketModel,
  title: string,
  body: string,
  dedupeKey: string,
): Promise<void> {
  await notify(tx, {
    userId: t.requesterId,
    type: 'support_ticket_update',
    title,
    body,
    data: { ticketId: t.id },
    dedupeKey,
  });
}

const quoted = (subject: string) =>
  `"${subject.length > 100 ? `${subject.slice(0, 97)}...` : subject}"`;

/**
 * Support queue for staff (MS §43 support tools, MS §44 internal notes, escalation and
 * resolution history). Every action is audited; message bodies never enter audit metadata.
 *
 * P-1 (PERMISSIONS_MATRIX §4.2 "support tickets / appeals read"): reading the queue, a ticket
 * and its attachments needs admin:support:read (support agent, risk reviewer, super admin);
 * replies, internal notes, status changes and assignment also need admin:support:tickets
 * (support agent, super admin). Platform admins hold neither.
 */
export function adminSupportRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requirePlatformPermission('admin:support:read'));
  const canWork = requirePlatformPermission('admin:support:tickets');

  /** Queue: oldest first (FIFO work order), filterable by status, category and assignee. */
  r.get('/tickets', async (req, res) => {
    const q = parse(adminTicketQueueQuerySchema, req.query);
    await checkCursor(ctx, q.cursor);
    const assigneeFilter: Prisma.SupportTicketWhereInput =
      q.assignee === 'me'
        ? { assigneeId: req.auth!.userId }
        : q.assignee === 'unassigned'
          ? { assigneeId: null }
          : q.assignee
            ? { assigneeId: q.assignee }
            : {};
    const rows = await ctx.db.supportTicket.findMany({
      where: {
        ...(q.status ? { status: q.status } : {}),
        ...(q.category ? { category: q.category } : {}),
        ...assigneeFilter,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, q.limit);
    send(req, res, 200, await staffTicketDtos(ctx.db, page), {
      limit: q.limit,
      nextCursor: rows.length > q.limit ? page[page.length - 1]!.id : null,
    });
  });

  r.get('/tickets/:id', async (req, res) => {
    const t = await staffTicket(ctx, req.params.id);
    // Staff reading a user's conversation is itself recorded (access to personal data).
    await ctx.db.$transaction((tx) =>
      audit(tx, req, {
        action: 'support_ticket.viewed_by_staff',
        entityType: 'support_ticket',
        entityId: t.id,
        actorType: 'admin',
      }),
    );
    send(req, res, 200, await staffDetail(ctx.db, t));
  });

  /** Public reply (notifies the requester) or internal note (never shown or notified). */
  r.post('/tickets/:id/messages', canWork, async (req, res) => {
    const t0 = await staffTicket(ctx, req.params.id);
    const input = parse(staffTicketMessageSchema, req.body);
    const staffId = req.auth!.userId;
    if (input.attachmentFileId) await requireCleanOwnFile(ctx, staffId, input.attachmentFileId);
    const result = await withIdempotency(
      ctx,
      req,
      async (tx) => {
        // R-6: under the row lock, a public reply cannot land on a ticket closed meanwhile.
        const t = await lockTicket(tx, t0.id);
        if (!input.isInternal && t.status === 'CLOSED') throw ticketClosed();
        const touched = await tx.supportTicket.updateMany({
          where: { id: t.id, version: t.version, status: t.status },
          data: { updatedAt: new Date() },
        });
        if (touched.count !== 1) throw ticketChanged();
        const m = await tx.supportMessage.create({
          data: {
            ticketId: t.id,
            authorId: staffId,
            body: input.body,
            isInternal: input.isInternal,
            attachmentFileId: input.attachmentFileId ?? null,
          },
        });
        const updated = await tx.supportTicket.findUniqueOrThrow({ where: { id: t.id } });
        if (!input.isInternal) {
          await notifyRequester(
            tx,
            t,
            'Support replied to your ticket',
            `There is a new reply on your support ticket ${quoted(t.subject)}.`,
            `support_ticket:${t.id}:message:${m.id}`,
          );
        }
        await audit(tx, req, {
          action: input.isInternal
            ? 'support_ticket.internal_note_added'
            : 'support_ticket.staff_replied',
          entityType: 'support_ticket',
          entityId: t.id,
          actorType: 'admin',
          metadata: {
            messageId: m.id,
            isInternal: input.isInternal,
            hasAttachment: !!input.attachmentFileId,
          },
        });
        return { status: 201, body: await staffDetail(tx, updated) };
      },
      { required: false },
    );
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    send(req, res, result.status, result.body);
  });

  /** Status change with optimistic concurrency (stale expectedVersion = 409 CONFLICT). */
  r.post('/tickets/:id/status', canWork, async (req, res) => {
    const t0 = await staffTicket(ctx, req.params.id);
    const input = parse(staffTicketStatusSchema, req.body);
    const body = await ctx.db.$transaction(async (tx) => {
      const t = await tx.supportTicket.findUniqueOrThrow({ where: { id: t0.id } });
      if (t.version !== input.expectedVersion) {
        throw new AppError(
          'CONFLICT',
          'This ticket changed since you loaded it. Reload and try again.',
          {
            currentVersion: t.version,
          },
        );
      }
      if (!canTransitionTicket(t.status, input.status)) {
        throw new AppError('CONFLICT', 'This status change is not allowed.', {
          from: t.status,
          to: input.status,
        });
      }
      const now = new Date();
      const resolvedAt =
        input.status === 'RESOLVED'
          ? now
          : input.status === 'CLOSED'
            ? (t.resolvedAt ?? now)
            : null;
      const r2 = await tx.supportTicket.updateMany({
        where: { id: t.id, version: input.expectedVersion },
        data: { status: input.status, version: { increment: 1 }, resolvedAt },
      });
      if (r2.count === 0) {
        throw new AppError(
          'CONFLICT',
          'This ticket changed since you loaded it. Reload and try again.',
        );
      }
      const updated = await tx.supportTicket.findUniqueOrThrow({ where: { id: t.id } });
      await notifyRequester(
        tx,
        updated,
        'Your support ticket was updated',
        `Your support ticket ${quoted(t.subject)} is now ${STATUS_LABEL[input.status]}.`,
        `support_ticket:${t.id}:status:v${updated.version}`,
      );
      await audit(tx, req, {
        action: 'support_ticket.status_changed',
        entityType: 'support_ticket',
        entityId: t.id,
        actorType: 'admin',
        before: { status: t.status, version: t.version },
        after: { status: updated.status, version: updated.version },
        metadata: { from: t.status, to: updated.status, reason: input.reason },
      });
      return staffTicketDto(tx, updated);
    });
    send(req, res, 200, body);
  });

  /** Assign to a support staff member (must hold admin:support:tickets), or null to unassign. */
  r.post('/tickets/:id/assign', canWork, async (req, res) => {
    const t0 = await staffTicket(ctx, req.params.id);
    const input = parse(assignTicketSchema, req.body);
    if (input.assigneeUserId && !(await isSupportStaff(ctx, input.assigneeUserId))) {
      throw new AppError('VALIDATION_FAILED', 'Tickets can only be assigned to support staff.', {
        fields: { assigneeUserId: 'Not a support staff member' },
      });
    }
    const body = await ctx.db.$transaction(async (tx) => {
      const t = await tx.supportTicket.findUniqueOrThrow({ where: { id: t0.id } });
      if (t.assigneeId === input.assigneeUserId) return staffTicketDto(tx, t);
      const updated = await tx.supportTicket.update({
        where: { id: t.id },
        data: { assigneeId: input.assigneeUserId, version: { increment: 1 } },
      });
      await audit(tx, req, {
        action: 'support_ticket.assigned',
        entityType: 'support_ticket',
        entityId: t.id,
        actorType: 'admin',
        before: { assigneeId: t.assigneeId },
        after: { assigneeId: updated.assigneeId },
        metadata: {
          fromAssigneeId: t.assigneeId,
          toAssigneeId: updated.assigneeId,
          reason: input.reason,
        },
      });
      return staffTicketDto(tx, updated);
    });
    send(req, res, 200, body);
  });

  /** Staff download of any message attachment on the ticket (clean files only, D-025). */
  r.get('/tickets/:id/messages/:messageId/attachment', async (req, res) => {
    const t = await staffTicket(ctx, req.params.id);
    const m = await ctx.db.supportMessage.findFirst({
      where: { id: idOr404(req.params.messageId), ticketId: t.id },
    });
    if (!m?.attachmentFileId) throw new AppError('NOT_FOUND');
    const f = await ctx.db.file.findFirst({ where: { id: m.attachmentFileId, deletedAt: null } });
    if (!f) throw new AppError('NOT_FOUND');
    if (f.scanStatus === 'clean') {
      await ctx.db.$transaction((tx) =>
        audit(tx, req, {
          action: 'support_ticket.attachment_downloaded_by_staff',
          entityType: 'support_ticket',
          entityId: t.id,
          actorType: 'admin',
          metadata: { messageId: m.id, fileId: f.id },
        }),
      );
    }
    await sendFileContent(res, f); // refuses anything not scan-clean
  });

  return r;
}
