import type { Request } from 'express';
import { burnPasswordCheck, hashPassword, signAccessToken, verifyPassword } from '@clipx/auth';
import type { RegisterRequest } from '@clipx/contracts';
import { Prisma, type Tx } from '@clipx/database';
import { newOpaqueToken, sha256Hex } from '@clipx/utilities';
import type { AppContext } from '../../context';
import { BRAND } from '@clipx/config';
import { audit, outbox } from '../../lib/audit';
import { AppError } from '../../lib/http';
import { notify } from '../../lib/notify';
import { uniqueOrgSlug } from '../organizations/service';
import { recordAcceptances } from '../../lib/legal';
import { PRIVILEGED_PLATFORM_ROLES } from '@clipx/contracts';
import { assertNotThrottled, clearThrottle, recordFailure, throttleKey } from './throttle';

const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
/** Concurrent refresh grace window (D-019). */
export const REFRESH_GRACE_MS = 10_000;

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
}

async function createVerification(tx: Tx, userId: string, email: string): Promise<string> {
  const token = newOpaqueToken();
  await tx.emailVerification.create({
    data: {
      userId,
      email,
      tokenHash: sha256Hex(token),
      expiresAt: new Date(Date.now() + EMAIL_VERIFY_TTL_MS),
    },
  });
  return token;
}

/**
 * Registration never reveals whether an email exists (MS §31): the response is
 * always 202. An existing account owner gets a notice email instead.
 */
export async function register(
  ctx: AppContext,
  req: Request,
  input: RegisterRequest,
): Promise<void> {
  if ((input.intent === 'brand' || input.intent === 'agency') && !input.organizationName) {
    throw new AppError('VALIDATION_FAILED', undefined, {
      fields: { organizationName: 'Required for brand and agency accounts' },
    });
  }
  const passwordHash = await hashPassword(input.password);
  const existing = await ctx.db.user.findUnique({
    where: { email: input.email },
    select: { id: true },
  });
  if (existing) {
    await ctx.db.$transaction(async (tx) => {
      await outbox(tx, 'email.account_exists_notice', 'user', existing.id, { email: input.email });
      await audit(tx, req, {
        action: 'auth.register_existing_email',
        entityType: 'user',
        entityId: existing.id,
        actorType: 'system',
      });
    });
    return;
  }
  try {
    await createAccount(ctx, req, input, passwordHash);
  } catch (e) {
    // Two concurrent sign-ups with one email: the loser gets the same 202 as everyone else
    // (no 500, no enumeration). The winner's verification email is the only one sent.
    // Only swallow it when the conflict really was the email (not e.g. an org slug race).
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      e.code === 'P2002' &&
      (await ctx.db.user.findUnique({ where: { email: input.email }, select: { id: true } }))
    ) {
      return;
    }
    throw e;
  }
}

async function createAccount(
  ctx: AppContext,
  req: Request,
  input: RegisterRequest,
  passwordHash: string,
): Promise<void> {
  await ctx.db.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: input.email,
        displayName: input.displayName,
        passwordHash,
        profile: { create: {} },
        creatorProfile: input.intent === 'creator' ? { create: {} } : undefined,
      },
    });
    if (input.intent === 'creator') {
      const role = await tx.role.findUniqueOrThrow({ where: { key: 'creator' } });
      await tx.userRole.create({ data: { userId: user.id, roleId: role.id } });
    } else {
      const ownerKey = input.intent === 'brand' ? 'brand_owner' : 'agency_owner';
      const role = await tx.role.findUniqueOrThrow({ where: { key: ownerKey } });
      const org = await tx.organization.create({
        data: {
          type: input.intent,
          name: input.organizationName!,
          slug: await uniqueOrgSlug(tx, input.organizationName!),
          createdById: user.id,
          members: { create: { userId: user.id, roleId: role.id } },
        },
      });
      await tx.user.update({ where: { id: user.id }, data: { activeOrganizationId: org.id } });
      await audit(tx, req, {
        action: 'organization.created',
        entityType: 'organization',
        entityId: org.id,
        organizationId: org.id,
        actorUserId: user.id,
      });
    }
    const token = await createVerification(tx, user.id, user.email);
    await outbox(tx, 'email.verification_requested', 'user', user.id, {
      email: user.email,
      token,
      displayName: user.displayName,
    });
    await audit(tx, req, {
      action: 'auth.registered',
      entityType: 'user',
      entityId: user.id,
      actorUserId: user.id,
      metadata: { intent: input.intent },
    });
    // MS §12 step 1: acceptance of relevant terms is stored with the document version (D-030).
    await recordAcceptances(tx, req, user.id, ['terms', 'privacy'], 'signup');
  });
}

async function issueSession(
  ctx: AppContext,
  tx: Tx,
  req: Request,
  userId: string,
): Promise<IssuedTokens> {
  // Privileged platform roles get a shorter maximum session (D-019).
  const privileged = await tx.userRole.count({
    where: { userId, revokedAt: null, role: { key: { in: [...PRIVILEGED_PLATFORM_ROLES] } } },
  });
  const ttlSeconds = privileged
    ? Math.min(ctx.env.ADMIN_SESSION_TTL_SECONDS, ctx.env.REFRESH_TOKEN_TTL_SECONDS)
    : ctx.env.REFRESH_TOKEN_TTL_SECONDS;
  const session = await tx.authSession.create({
    data: {
      userId,
      userAgent: req.get('user-agent')?.slice(0, 400) ?? null,
      // req.ip can come from X-Forwarded-For; cap it to the column size so a long header
      // cannot turn login into a 500 (trust-proxy topology itself: see PHASE2_READINESS G-01).
      ipAddress: req.ip?.slice(0, 64) ?? null,
      expiresAt: new Date(Date.now() + ttlSeconds * 1000),
    },
  });
  const refreshToken = newOpaqueToken();
  await tx.refreshToken.create({
    data: {
      sessionId: session.id,
      tokenHash: sha256Hex(refreshToken),
      expiresAt: session.expiresAt,
    },
  });
  const accessToken = await signAccessToken(
    { sub: userId, sid: session.id },
    ctx.env.JWT_ACCESS_SECRET,
    ctx.env.ACCESS_TOKEN_TTL_SECONDS,
  );
  return { accessToken, refreshToken, sessionId: session.id };
}

export async function login(
  ctx: AppContext,
  req: Request,
  email: string,
  password: string,
): Promise<IssuedTokens> {
  const now = new Date();
  // Throttle per (email, IP) before any password work; identical for unknown emails (D-019).
  const key = throttleKey(email, req.ip);
  await assertNotThrottled(ctx.db, key, now);
  const user = await ctx.db.user.findUnique({ where: { email } });
  const valid = user?.passwordHash ? await verifyPassword(user.passwordHash, password) : false;
  if (!user?.passwordHash) await burnPasswordCheck(password);
  if (!user || !valid) {
    const failures = await recordFailure(ctx.db, key, now);
    if (user) {
      await ctx.db.$transaction(async (tx) =>
        audit(tx, req, {
          action: 'auth.login_failed',
          entityType: 'user',
          entityId: user.id,
          actorType: 'system',
          metadata: { consecutiveFailuresFromClient: failures },
        }),
      );
    }
    throw new AppError('INVALID_CREDENTIALS');
  }
  if (user.status !== 'active') throw new AppError('ACCOUNT_SUSPENDED');
  await clearThrottle(ctx.db, key);
  return ctx.db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now },
    });
    const tokens = await issueSession(ctx, tx, req, user.id);
    await audit(tx, req, {
      action: 'auth.login',
      entityType: 'auth_session',
      entityId: tokens.sessionId,
      actorUserId: user.id,
    });
    return tokens;
  });
}

/**
 * Rotate a refresh token. Presenting an already-used token means it was stolen
 * or replayed: the whole session family is revoked (MS §31).
 */
export async function refresh(
  ctx: AppContext,
  req: Request,
  presented: string,
): Promise<IssuedTokens> {
  const tokenHash = sha256Hex(presented);
  const row = await ctx.db.refreshToken.findUnique({
    where: { tokenHash },
    include: { session: { include: { user: { select: { status: true } } } } },
  });
  const now = new Date();
  if (!row || row.expiresAt <= now || row.session.revokedAt || row.session.expiresAt <= now) {
    throw new AppError('AUTH_REQUIRED');
  }
  if (row.session.user.status !== 'active') throw new AppError('ACCOUNT_SUSPENDED');
  return ctx.db
    .$transaction(async (tx) => {
      const claimed = await tx.refreshToken.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: now },
      });
      if (claimed.count === 0) {
        // Grace window (D-019): two tabs refreshing at once present the same token. If it was
        // rotated moments ago and its successor is still unused, issue another successor.
        // Serialize concurrent replays of the same token, then allow ONE grace sibling only:
        // any further replay is treated as reuse and revokes the session (D-019).
        await tx.$queryRaw`SELECT id FROM refresh_tokens WHERE id = ${row.id}::uuid FOR UPDATE`;
        const current = await tx.refreshToken.findUnique({
          where: { id: row.id },
          include: { replacedBy: true },
        });
        const siblingsIssued = await tx.auditLog.count({
          where: {
            action: 'auth.refresh_grace',
            entityType: 'auth_session',
            entityId: row.sessionId,
            metadata: { path: ['refreshTokenId'], equals: row.id },
          },
        });
        const graceful =
          siblingsIssued === 0 &&
          current?.usedAt &&
          now.getTime() - current.usedAt.getTime() <= REFRESH_GRACE_MS &&
          current.replacedBy &&
          !current.replacedBy.usedAt;
        if (graceful) {
          const sibling = newOpaqueToken();
          await tx.refreshToken.create({
            data: {
              sessionId: row.sessionId,
              tokenHash: sha256Hex(sibling),
              expiresAt: row.session.expiresAt,
            },
          });
          await audit(tx, req, {
            action: 'auth.refresh_grace',
            entityType: 'auth_session',
            entityId: row.sessionId,
            actorUserId: row.session.userId,
            actorType: 'system',
            metadata: { refreshTokenId: row.id },
          });
          const accessToken = await signAccessToken(
            { sub: row.session.userId, sid: row.sessionId },
            ctx.env.JWT_ACCESS_SECRET,
            ctx.env.ACCESS_TOKEN_TTL_SECONDS,
          );
          return { accessToken, refreshToken: sibling, sessionId: row.sessionId };
        }
        await tx.authSession.update({
          where: { id: row.sessionId },
          data: { revokedAt: now, revokedReason: 'refresh_reuse' },
        });
        await audit(tx, req, {
          action: 'auth.refresh_reuse_detected',
          entityType: 'auth_session',
          entityId: row.sessionId,
          actorUserId: row.session.userId,
          actorType: 'system',
        });
        return null;
      }
      const next = newOpaqueToken();
      const created = await tx.refreshToken.create({
        data: {
          sessionId: row.sessionId,
          tokenHash: sha256Hex(next),
          expiresAt: row.session.expiresAt,
        },
      });
      await tx.refreshToken.update({ where: { id: row.id }, data: { replacedById: created.id } });
      await tx.authSession.update({ where: { id: row.sessionId }, data: { lastUsedAt: now } });
      const accessToken = await signAccessToken(
        { sub: row.session.userId, sid: row.sessionId },
        ctx.env.JWT_ACCESS_SECRET,
        ctx.env.ACCESS_TOKEN_TTL_SECONDS,
      );
      return { accessToken, refreshToken: next, sessionId: row.sessionId };
    })
    .then((r) => {
      // Thrown outside the transaction so the revocation above is committed.
      if (!r) throw new AppError('AUTH_REQUIRED');
      return r;
    });
}

export async function revokeSessions(
  ctx: AppContext,
  req: Request,
  userId: string,
  where: { sessionId?: string; exceptSessionId?: string },
  reason: string,
): Promise<number> {
  return ctx.db.$transaction(async (tx) => {
    const r = await tx.authSession.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(where.sessionId ? { id: where.sessionId } : {}),
        ...(where.exceptSessionId ? { id: { not: where.exceptSessionId } } : {}),
      },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    await audit(tx, req, {
      action: 'auth.sessions_revoked',
      entityType: 'user',
      entityId: userId,
      actorUserId: userId,
      metadata: { reason, count: r.count },
    });
    return r.count;
  });
}

export async function requestEmailVerification(
  ctx: AppContext,
  req: Request,
  userId: string,
): Promise<void> {
  const user = await ctx.db.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.emailVerifiedAt) return;
  await ctx.db.$transaction(async (tx) => {
    const token = await createVerification(tx, user.id, user.email);
    await outbox(tx, 'email.verification_requested', 'user', user.id, {
      email: user.email,
      token,
      displayName: user.displayName,
    });
  });
}

export async function confirmEmailVerification(
  ctx: AppContext,
  req: Request,
  token: string,
): Promise<void> {
  const row = await ctx.db.emailVerification.findUnique({
    where: { tokenHash: sha256Hex(token) },
    include: { user: true },
  });
  if (!row || row.consumedAt || row.expiresAt <= new Date() || row.email !== row.user.email) {
    throw new AppError('INVALID_TOKEN');
  }
  await ctx.db.$transaction(async (tx) => {
    const claimed = await tx.emailVerification.updateMany({
      where: { id: row.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (claimed.count === 0) throw new AppError('INVALID_TOKEN');
    await tx.user.update({
      where: { id: row.userId },
      data: { emailVerifiedAt: row.user.emailVerifiedAt ?? new Date() },
    });
    await audit(tx, req, {
      action: 'auth.email_verified',
      entityType: 'user',
      entityId: row.userId,
      actorUserId: row.userId,
    });
    // MS §41 "Welcome": once per user (dedupe key), even if the email is verified again later.
    await notify(tx, {
      userId: row.userId,
      type: 'welcome',
      title: `Welcome to ${BRAND.name}`,
      body: 'Your email address is verified and your account is ready.',
      dedupeKey: 'welcome',
    });
  });
}

/** Always succeeds from the caller's view (no enumeration). */
export async function forgotPassword(ctx: AppContext, req: Request, email: string): Promise<void> {
  const user = await ctx.db.user.findUnique({ where: { email } });
  if (!user || user.status !== 'active') return;
  await ctx.db.$transaction(async (tx) => {
    const token = newOpaqueToken();
    await tx.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256Hex(token),
        expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
        requestedIp: req.ip?.slice(0, 64) ?? null,
      },
    });
    await outbox(tx, 'email.password_reset_requested', 'user', user.id, {
      email: user.email,
      token,
      displayName: user.displayName,
    });
    await audit(tx, req, {
      action: 'auth.password_reset_requested',
      entityType: 'user',
      entityId: user.id,
      actorType: 'system',
    });
  });
}

export async function resetPassword(
  ctx: AppContext,
  req: Request,
  token: string,
  password: string,
): Promise<void> {
  const row = await ctx.db.passwordResetToken.findUnique({
    where: { tokenHash: sha256Hex(token) },
  });
  if (!row || row.consumedAt || row.expiresAt <= new Date()) throw new AppError('INVALID_TOKEN');
  const passwordHash = await hashPassword(password);
  await ctx.db.$transaction(async (tx) => {
    const claimed = await tx.passwordResetToken.updateMany({
      where: { id: row.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (claimed.count === 0) throw new AppError('INVALID_TOKEN');
    // Any other outstanding reset links for this user die too (an older link must not
    // let someone take the account back after the owner reset it).
    await tx.passwordResetToken.updateMany({
      where: { userId: row.userId, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    await tx.user.update({
      where: { id: row.userId },
      data: { passwordHash, failedLoginCount: 0, lockedUntil: null },
    });
    // Resetting a password signs out every device.
    await tx.authSession.updateMany({
      where: { userId: row.userId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: 'password_reset' },
    });
    await outbox(tx, 'email.password_changed_notice', 'user', row.userId, {});
    await audit(tx, req, {
      action: 'auth.password_reset',
      entityType: 'user',
      entityId: row.userId,
      actorUserId: row.userId,
    });
  });
}

/** Resolve the session behind a refresh cookie (live session only). Used by logout. */
export async function sessionFromRefreshToken(
  ctx: AppContext,
  presented: string | undefined,
): Promise<{ userId: string; sessionId: string } | null> {
  if (!presented || presented.length > 200) return null;
  const row = await ctx.db.refreshToken.findUnique({
    where: { tokenHash: sha256Hex(presented) },
    include: { session: true },
  });
  if (!row || row.session.revokedAt || row.session.expiresAt <= new Date()) return null;
  return { userId: row.session.userId, sessionId: row.sessionId };
}

export async function changePassword(
  ctx: AppContext,
  req: Request,
  userId: string,
  sessionId: string,
  current: string,
  next: string,
): Promise<void> {
  const user = await ctx.db.user.findUniqueOrThrow({ where: { id: userId } });
  if (!user.passwordHash || !(await verifyPassword(user.passwordHash, current))) {
    throw new AppError('INVALID_CREDENTIALS', 'The current password is incorrect.');
  }
  const passwordHash = await hashPassword(next);
  await ctx.db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { passwordHash } });
    await tx.passwordResetToken.updateMany({
      where: { userId, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    await tx.authSession.updateMany({
      where: { userId, revokedAt: null, id: { not: sessionId } },
      data: { revokedAt: new Date(), revokedReason: 'password_change' },
    });
    await outbox(tx, 'email.password_changed_notice', 'user', userId, {});
    await audit(tx, req, {
      action: 'auth.password_changed',
      entityType: 'user',
      entityId: userId,
      actorUserId: userId,
    });
  });
}

/** Recent authentication (D-019): password re-entry stamps the current session. */
export async function reauthenticate(
  ctx: AppContext,
  req: Request,
  userId: string,
  sessionId: string,
  password: string,
): Promise<Date> {
  const now = new Date();
  const user = await ctx.db.user.findUniqueOrThrow({ where: { id: userId } });
  const key = throttleKey(user.email, req.ip);
  await assertNotThrottled(ctx.db, key, now);
  if (!user.passwordHash || !(await verifyPassword(user.passwordHash, password))) {
    await recordFailure(ctx.db, key, now);
    throw new AppError('INVALID_CREDENTIALS', 'The password is incorrect.');
  }
  await clearThrottle(ctx.db, key);
  await ctx.db.$transaction(async (tx) => {
    await tx.authSession.update({ where: { id: sessionId }, data: { reauthenticatedAt: now } });
    await audit(tx, req, {
      action: 'auth.reauthenticated',
      entityType: 'auth_session',
      entityId: sessionId,
    });
  });
  return now;
}
