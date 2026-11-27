import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  REFERRAL_CLAIM_WINDOW_DAYS,
  claimReferralSchema,
  type LeaderboardDto,
  type ReferralSummaryDto,
} from '@clipx/contracts';
import { Prisma } from '@clipx/database';
import type { AppContext } from '../../context';
import { audit } from '../../lib/audit';
import { AppError, iso, parse, send } from '../../lib/http';
import { limiter } from '../../lib/rate-limit';
import { requireAuth, requireVerifiedEmail } from '../../middleware/auth';

const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const CODE_LENGTH = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 8 uppercase A-Z0-9 characters from a CSPRNG (36^8 ≈ 2.8e12 codes; uniqueness by DB index). */
export function newReferralCode(): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** The caller's code, created on first use. Safe under concurrent first requests. */
async function ensureReferralCode(ctx: AppContext, userId: string) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await ctx.db.referralCode.findUnique({ where: { userId } });
    if (existing) return existing;
    try {
      return await ctx.db.$transaction(async (tx) => {
        const created = await tx.referralCode.create({ data: { userId, code: newReferralCode() } });
        await audit(tx, null, {
          action: 'referral_code.created',
          entityType: 'referral_code',
          entityId: created.id,
          actorUserId: userId,
        });
        return created;
      });
    } catch (e) {
      // Either a concurrent request created this user's code (re-read it), or the random code
      // collided with another user's (retry with a new one).
      if (!isUniqueViolation(e)) throw e;
    }
  }
  throw new AppError('SERVICE_UNAVAILABLE', 'Could not create a referral code. Try again.');
}

const REWARDS_GATED = { status: 'feature_gated', flag: 'referrals.rewards' } as const;

/**
 * MS §44 referral links: attribution only. Rewards are FEATURE_GATED (flag referrals.rewards,
 * BR-1406): MS §44 requires defined eligibility, anti-abuse controls, payout rules and budget
 * backing before any reward exists, so no reward is computed, promised or displayed.
 */
export function referralRoutes(ctx: AppContext): Router {
  const r = Router();
  r.use(requireAuth);

  r.get('/me', async (req, res) => {
    const userId = req.auth!.userId;
    const code = await ensureReferralCode(ctx, userId);
    const attributedCount = await ctx.db.referralAttribution.count({
      where: { referralCodeId: code.id },
    });
    const body: ReferralSummaryDto = {
      code: code.code,
      shareLink: `${ctx.env.WEB_ORIGIN}/register?ref=${encodeURIComponent(code.code)}`,
      attributedCount,
      rewards: REWARDS_GATED,
    };
    send(req, res, 200, body);
  });

  /** Attributions to my code: count and dates only, never the referred users' identities. */
  r.get('/me/attributions', async (req, res) => {
    const q = parse(
      z.strictObject({ limit: z.coerce.number().int().min(1).max(100).default(50) }),
      req.query,
    );
    const code = await ctx.db.referralCode.findUnique({ where: { userId: req.auth!.userId } });
    if (!code) return send(req, res, 200, { count: 0, attributions: [] });
    const [count, rows] = await Promise.all([
      ctx.db.referralAttribution.count({ where: { referralCodeId: code.id } }),
      ctx.db.referralAttribution.findMany({
        where: { referralCodeId: code.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: q.limit,
        select: { createdAt: true },
      }),
    ]);
    send(req, res, 200, {
      count,
      attributions: rows.map((a) => ({ attributedAt: iso(a.createdAt) })),
    });
  });

  /** Gated money feature: always FEATURE_DISABLED until rewards are defined (criterion 31). */
  r.get('/me/rewards', (_req, _res) => {
    throw new AppError('FEATURE_DISABLED', 'Referral rewards are not available yet.', {
      flag: 'referrals.rewards',
    });
  });

  /**
   * One-time claim by a newly registered account (within REFERRAL_CLAIM_WINDOW_DAYS).
   * Claiming the same code again returns the existing attribution (idempotent).
   */
  r.post(
    '/claim',
    requireVerifiedEmail,
    limiter('referral-claim', 60 * 60_000, 20, 'ip'),
    async (req, res) => {
      const { code } = parse(claimReferralSchema, req.body);
      const userId = req.auth!.userId;
      const referral = await ctx.db.referralCode.findUnique({
        where: { code },
        include: { user: { select: { status: true } } },
      });
      if (!referral || referral.user.status !== 'active') {
        throw new AppError('NOT_FOUND', 'This referral code does not exist.');
      }
      const existing = await ctx.db.referralAttribution.findUnique({
        where: { referredUserId: userId },
      });
      if (existing) {
        if (existing.referralCodeId === referral.id) {
          return send(req, res, 200, {
            code,
            attributedAt: iso(existing.createdAt),
            replayed: true,
          });
        }
        throw new AppError('CONFLICT', 'Your account already has a referral.', {
          reason: 'already_attributed',
        });
      }
      if (referral.userId === userId) {
        throw new AppError('VALIDATION_FAILED', 'You cannot use your own referral code.', {
          fields: { code: 'This is your own referral code.' },
          reason: 'own_code',
        });
      }
      const me = await ctx.db.user.findUniqueOrThrow({
        where: { id: userId },
        select: { createdAt: true },
      });
      if (Date.now() - me.createdAt.getTime() > REFERRAL_CLAIM_WINDOW_DAYS * DAY_MS) {
        throw new AppError(
          'CONFLICT',
          `Referral codes can only be added within ${REFERRAL_CLAIM_WINDOW_DAYS} days of creating your account.`,
          { reason: 'claim_window_expired', windowDays: REFERRAL_CLAIM_WINDOW_DAYS },
        );
      }
      // No referral loops: the referrer must not have been referred by the caller.
      const loop = await ctx.db.referralAttribution.findFirst({
        where: { referredUserId: referral.userId, referralCode: { userId } },
        select: { id: true },
      });
      if (loop) {
        throw new AppError('CONFLICT', 'This referral is not allowed.', { reason: 'circular' });
      }
      try {
        const attribution = await ctx.db.$transaction(async (tx) => {
          const a = await tx.referralAttribution.create({
            data: { referralCodeId: referral.id, referredUserId: userId },
          });
          await audit(tx, req, {
            action: 'referral.attributed',
            entityType: 'referral_attribution',
            entityId: a.id,
            metadata: { referralCodeId: referral.id },
          });
          return a;
        });
        send(req, res, 201, { code, attributedAt: iso(attribution.createdAt), replayed: false });
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        // A concurrent claim won: same code = idempotent success, different code = conflict.
        const winner = await ctx.db.referralAttribution.findUnique({
          where: { referredUserId: userId },
        });
        if (winner?.referralCodeId === referral.id) {
          return send(req, res, 200, { code, attributedAt: iso(winner.createdAt), replayed: true });
        }
        throw new AppError('CONFLICT', 'Your account already has a referral.', {
          reason: 'already_attributed',
        });
      }
    },
  );

  return r;
}

/**
 * MS §44 opt-in leaderboard. No ranking metric is specified and the data a ranking needs
 * (verified views/earnings) arrives with tracking in Phase 3, so the board is unavailable
 * and lists nobody. Only the real number of opted-in creators is reported.
 */
export function leaderboardRoutes(ctx: AppContext): Router {
  const r = Router();
  r.get('/', async (req, res) => {
    const optedInCreators = await ctx.db.creatorProfile.count({
      where: { leaderboardOptIn: true, user: { status: 'active' } },
    });
    const body: LeaderboardDto = {
      status: 'unavailable',
      reason:
        'Rankings need verified tracking data, which arrives with social platform integrations in Phase 3. No rankings are shown until then.',
      optedInCreators,
      entries: [],
    };
    send(req, res, 200, body);
  });
  return r;
}
