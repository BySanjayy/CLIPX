import { Router } from 'express';
import {
  createOrganizationSchema,
  inviteMemberSchema,
  pageQuerySchema,
  tokenRequestSchema,
  updateMemberSchema,
  updateOrganizationSchema,
  type OrgRole,
} from '@clipx/contracts';
import { z } from 'zod';
import type { AppContext } from '../../context';
import { audit } from '../../lib/audit';
import { AppError, iso, parse, send } from '../../lib/http';
import { withIdempotency } from '../../lib/idempotency';
import { requireAuth, requireVerifiedEmail } from '../../middleware/auth';
import * as orgs from './service';

const idParam = z.object({ id: z.uuid() });
const memberParam = z.object({ id: z.uuid(), memberId: z.uuid() });

export function organizationRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth);

  r.post('/', requireVerifiedEmail, async (req, res) => {
    const input = parse(createOrganizationSchema, req.body);
    const result = await withIdempotency(ctx, req, async (tx) => ({
      status: 201,
      body: await orgs.createOrganization(ctx, tx, req, input.name, input.type),
    }));
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    send(req, res, result.status, result.body);
  });

  r.get('/', async (req, res) => {
    // Cursor is a membership id; reject non-UUIDs as 400 instead of letting Prisma fail with 500.
    const { limit, cursor } = parse(
      pageQuerySchema.extend({ cursor: z.uuid().optional() }),
      req.query,
    );
    const rows = await ctx.db.organizationMember.findMany({
      where: { userId: req.auth!.userId },
      include: { organization: true, role: true },
      orderBy: { id: 'asc' },
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, limit);
    send(
      req,
      res,
      200,
      page.map((m) => orgs.toOrgDto(m.organization, m.role.key as OrgRole)),
      { limit, nextCursor: rows.length > limit ? page[page.length - 1]!.id : null },
    );
  });

  r.get('/:id', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const m = await orgs.requireOrgPermission(ctx, req, id, 'org:read');
    send(req, res, 200, orgs.toOrgDto(m.organization, m.roleKey));
  });

  /** Optimistic concurrency: If-Match must carry the current version. */
  r.patch('/:id', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const input = parse(updateOrganizationSchema, req.body);
    const ifMatch = Number(req.get('if-match')?.replace(/"/g, ''));
    if (!Number.isInteger(ifMatch) || ifMatch < 1 || ifMatch > 2_147_483_647) {
      throw new AppError(
        'VALIDATION_FAILED',
        'If-Match header with the current version is required.',
        { fields: { 'If-Match': 'Required' } },
      );
    }
    const m = await orgs.requireOrgPermission(ctx, req, id, 'org:update');
    const updated = await ctx.db.$transaction(async (tx) => {
      const r2 = await tx.organization.updateMany({
        where: { id, version: ifMatch },
        data: { ...input, version: { increment: 1 } },
      });
      if (r2.count === 0)
        throw new AppError(
          'CONFLICT',
          'This organization was changed by someone else. Reload and try again.',
        );
      await audit(tx, req, {
        action: 'organization.updated',
        entityType: 'organization',
        entityId: id,
        organizationId: id,
        before: { name: m.organization.name, websiteUrl: m.organization.websiteUrl },
        after: input,
      });
      return tx.organization.findUniqueOrThrow({ where: { id } });
    });
    send(req, res, 200, orgs.toOrgDto(updated, m.roleKey));
  });

  r.get('/:id/members', async (req, res) => {
    const { id } = parse(idParam, req.params);
    await orgs.requireOrgPermission(ctx, req, id, 'org:members:read');
    const members = await ctx.db.organizationMember.findMany({
      where: { organizationId: id },
      include: { user: true, role: true },
      orderBy: { joinedAt: 'asc' },
      take: 500,
    });
    send(
      req,
      res,
      200,
      members.map((m) => ({
        id: m.id,
        userId: m.userId,
        displayName: m.user.displayName,
        email: m.user.email,
        role: m.role.key,
        joinedAt: iso(m.joinedAt),
      })),
    );
  });

  r.post('/:id/invitations', requireVerifiedEmail, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const input = parse(inviteMemberSchema, req.body);
    const result = await withIdempotency(ctx, req, async (tx) => ({
      status: 201,
      body: await orgs.inviteMember(ctx, tx, req, id, input.email, input.role),
    }));
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    send(req, res, result.status, result.body);
  });

  r.patch('/:id/members/:memberId', async (req, res) => {
    const { id, memberId } = parse(memberParam, req.params);
    const { role } = parse(updateMemberSchema, req.body);
    send(req, res, 200, await orgs.updateMemberRole(ctx, req, id, memberId, role));
  });

  r.delete('/:id/members/:memberId', async (req, res) => {
    const { id, memberId } = parse(memberParam, req.params);
    await orgs.removeMember(ctx, req, id, memberId);
    res.status(204).end();
  });

  return r;
}

export function invitationRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth);
  r.post('/:token/accept', async (req, res) => {
    const { token } = parse(tokenRequestSchema, { token: req.params.token });
    send(req, res, 200, await orgs.respondToInvitation(ctx, req, token, true));
  });
  r.post('/:token/decline', async (req, res) => {
    const { token } = parse(tokenRequestSchema, { token: req.params.token });
    send(req, res, 200, await orgs.respondToInvitation(ctx, req, token, false));
  });
  return r;
}
