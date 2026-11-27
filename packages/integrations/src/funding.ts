import type { ServerEnv } from '@clipx/config';
import type { PrismaClient } from '@clipx/database';

/**
 * Funding status (D-022). Domain code never reads a "funded" column; it asks a gate.
 * - Production (Phase 2-3): always `not_funded` until real Phase 4 funding is approved and verified.
 * - Non-production with SANDBOX_FUNDING_ENABLED + flag `sandbox.funding`: simulated records.
 * Simulated funding is never money: no ledger, payment, quote or order rows exist.
 */
export type FundingStatus =
  | { status: 'not_funded'; simulated: false }
  | { status: 'simulated_funded'; simulated: true; simulatedAmountMinor: bigint; recordedAt: Date };

export interface FundingGate {
  readonly kind: 'unfunded' | 'sandbox';
  getStatus(campaignId: string, requiredMinor: bigint | null): Promise<FundingStatus>;
}

export const unfundedGate: FundingGate = {
  kind: 'unfunded',
  async getStatus() {
    return { status: 'not_funded', simulated: false };
  },
};

export function sandboxFundingGate(db: PrismaClient): FundingGate {
  return {
    kind: 'sandbox',
    async getStatus(campaignId, requiredMinor) {
      const latest = await db.sandboxFundingRecord.findFirst({
        where: { campaignId, isSimulated: true },
        orderBy: { createdAt: 'desc' },
      });
      // Simulated funding must cover the requested budget, like real funding would (MS §16).
      if (
        !latest ||
        (requiredMinor !== null && latest.simulatedRewardBudgetMinor < requiredMinor)
      ) {
        return { status: 'not_funded', simulated: false };
      }
      return {
        status: 'simulated_funded',
        simulated: true,
        simulatedAmountMinor: latest.simulatedRewardBudgetMinor,
        recordedAt: latest.createdAt,
      };
    },
  };
}

/** Sandbox only when the env hard gate AND the runtime flag are on, and never in production. */
export function fundingGateFor(env: ServerEnv, db: PrismaClient, flagOn: boolean): FundingGate {
  if (env.APP_ENV === 'production' || !env.SANDBOX_FUNDING_ENABLED || !flagOn) return unfundedGate;
  return sandboxFundingGate(db);
}
