import { isLocalOrTest, type ServerEnv } from '@clipx/config';
import type { PrismaClient } from '@clipx/database';

/**
 * Platform connection check for MS §17 join validation (D-023).
 * Production until Phase 3: always `not_connected` -> joining fails closed with
 * SOCIAL_ACCOUNT_NOT_CONNECTED. Local/test only: simulated connections with no account data.
 * A missing or unverified connection never counts as verified.
 */
export type ConnectionResult =
  | { status: 'not_connected'; source: 'none' }
  | { status: 'simulated_connected'; source: 'sandbox' };

export interface PlatformConnectionCheck {
  readonly kind: 'unavailable' | 'sandbox';
  check(creatorId: string, platforms: readonly string[]): Promise<ConnectionResult>;
  /** Account facts (followers etc.) are unknown until real integrations: always null. */
  followerCount(creatorId: string, platform: string): Promise<number | null>;
}

export const unavailableConnections: PlatformConnectionCheck = {
  kind: 'unavailable',
  async check() {
    return { status: 'not_connected', source: 'none' };
  },
  async followerCount() {
    return null;
  },
};

export function sandboxConnections(db: PrismaClient): PlatformConnectionCheck {
  return {
    kind: 'sandbox',
    async check(creatorId, platforms) {
      const row = await db.sandboxPlatformConnection.findFirst({
        where: { creatorId, isSimulated: true, platform: { in: platforms as never[] } },
      });
      return row
        ? { status: 'simulated_connected', source: 'sandbox' }
        : { status: 'not_connected', source: 'none' };
    },
    async followerCount() {
      return null; // never fabricated (D-023)
    },
  };
}

/**
 * Sandbox only in local and test (D-023, P-3). Config validation already refuses the gate in
 * dev, staging and production; this check refuses it again if a value slipped past it.
 */
export function platformConnectionsFor(
  env: ServerEnv,
  db: PrismaClient,
  flagOn: boolean,
): PlatformConnectionCheck {
  if (!isLocalOrTest(env.APP_ENV) || !env.SANDBOX_PLATFORM_CONNECTIONS_ENABLED || !flagOn) {
    return unavailableConnections;
  }
  return sandboxConnections(db);
}
