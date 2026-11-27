import type { PrismaClient } from '@clipx/database';
import { sha256Hex } from '@clipx/utilities';
import { AppError } from '../../lib/http';

/**
 * Login throttling (D-019), replacing account lockout. Failures are counted per
 * (email, client IP) pair in PostgreSQL, so a stranger who only knows an email
 * cannot lock its owner out: the owner's attempts from another IP use another key.
 * The same rules apply to unknown emails, so throttling reveals nothing.
 */
export const THROTTLE = {
  windowMs: 15 * 60_000,
  freeFailures: 5,
  maxDelayMs: 15 * 60_000,
} as const;

export function throttleKey(email: string, ip: string | undefined): string {
  return sha256Hex(`${email.trim().toLowerCase()}|${ip ?? 'unknown'}`);
}

/** Delay after the n-th consecutive failure: 0 below the free allowance, then 1 s, 2 s, 4 s … capped. */
export function delayAfterFailures(failures: number): number {
  if (failures < THROTTLE.freeFailures) return 0;
  return Math.min(1000 * 2 ** (failures - THROTTLE.freeFailures), THROTTLE.maxDelayMs);
}

export async function assertNotThrottled(db: PrismaClient, key: string, now: Date): Promise<void> {
  const row = await db.loginThrottle.findUnique({ where: { key } });
  if (row?.blockedUntil && row.blockedUntil > now) {
    const retryAfterSeconds = Math.ceil((row.blockedUntil.getTime() - now.getTime()) / 1000);
    throw new AppError('RATE_LIMITED', 'Too many sign-in attempts. Please wait and try again.', {
      retryAfterSeconds,
    });
  }
}

/** Atomically count a failure (window resets after 15 min) and set the next allowed time. */
export async function recordFailure(db: PrismaClient, key: string, now: Date): Promise<number> {
  const windowStart = new Date(now.getTime() - THROTTLE.windowMs);
  const rows = await db.$queryRaw<{ failures: number }[]>`
    INSERT INTO login_throttles (key, failures, window_started_at, updated_at)
    VALUES (${key}, 1, ${now}, ${now})
    ON CONFLICT (key) DO UPDATE SET
      failures = CASE WHEN login_throttles.window_started_at < ${windowStart} THEN 1
                      ELSE login_throttles.failures + 1 END,
      window_started_at = CASE WHEN login_throttles.window_started_at < ${windowStart} THEN ${now}
                               ELSE login_throttles.window_started_at END,
      updated_at = ${now}
    RETURNING failures`;
  const failures = rows[0]?.failures ?? 1;
  const delay = delayAfterFailures(failures);
  if (delay > 0) {
    await db.loginThrottle.update({
      where: { key },
      data: { blockedUntil: new Date(now.getTime() + delay) },
    });
  }
  return failures;
}

export async function clearThrottle(db: PrismaClient, key: string): Promise<void> {
  await db.loginThrottle.deleteMany({ where: { key } });
}
