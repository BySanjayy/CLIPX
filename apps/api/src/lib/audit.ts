import type { Request } from 'express';
import type { Prisma, Tx } from '@clipx/database';

export interface AuditInput {
  action: string;
  entityType: string;
  entityId?: string | null;
  organizationId?: string | null;
  actorUserId?: string | null;
  actorType?: 'user' | 'system' | 'admin';
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  metadata?: Prisma.InputJsonValue;
}

/** Append an audit record inside the caller's transaction (MS §39 step "store audit"). */
export async function audit(tx: Tx, req: Request | null, input: AuditInput): Promise<void> {
  // An explicit `actorUserId: null` means "no person" (system action, P-6); only an omitted
  // actor falls back to the signed-in user.
  const actorUserId =
    input.actorUserId !== undefined ? input.actorUserId : (req?.auth?.userId ?? null);
  await tx.auditLog.create({
    data: {
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      organizationId: input.organizationId ?? null,
      actorUserId,
      actorType: input.actorType ?? (actorUserId ? 'user' : 'system'),
      requestId: req?.requestId ?? null,
      ipAddress: req?.ip?.slice(0, 64) ?? null,
      userAgent: req?.get('user-agent')?.slice(0, 400) ?? null,
      ...(input.before !== undefined ? { before: input.before } : {}),
      ...(input.after !== undefined ? { after: input.after } : {}),
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
    },
  });
}

/** Enqueue an external side effect in the same transaction (transactional outbox, MS §39). */
export async function outbox(
  tx: Tx,
  topic: string,
  aggregateType: string,
  aggregateId: string,
  payload: Prisma.InputJsonValue,
): Promise<void> {
  await tx.outboxEvent.create({ data: { topic, aggregateType, aggregateId, payload } });
}
