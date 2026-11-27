import type { RequestHandler } from 'express';
import type { FeatureFlagKey } from '@clipx/config/flags';
import { isFlagEnabled } from '@clipx/database';
import {
  devAutocleanScanner,
  fundingGateFor,
  localStorageAdapter,
  noScanner,
  platformConnectionsFor,
  type FundingGate,
  type MalwareScanner,
  type PlatformConnectionCheck,
  type StorageAdapter,
} from '@clipx/integrations';
import { join } from 'node:path';
import type { AppContext } from '../context';
import { AppError } from './http';

/** Funding status source for this request (D-022): unfunded unless env gate + flag. */
export async function fundingGate(ctx: AppContext): Promise<FundingGate> {
  return fundingGateFor(ctx.env, ctx.db, await isFlagEnabled(ctx.db, 'sandbox.funding'));
}

/** Platform connection source (D-023): unavailable unless env gate + flag. */
export async function platformConnections(ctx: AppContext): Promise<PlatformConnectionCheck> {
  return platformConnectionsFor(
    ctx.env,
    ctx.db,
    await isFlagEnabled(ctx.db, 'sandbox.platform_connections'),
  );
}

type EnvGate =
  | 'SANDBOX_FUNDING_ENABLED'
  | 'SANDBOX_PLATFORM_CONNECTIONS_ENABLED'
  | 'UPLOADS_ENABLED'
  | 'ADMIN_APPROVALS_ENABLED';

/**
 * Route guard: the capability is on only when the env hard gate is on and (if given)
 * the runtime flag is on. Off = 404 for simulation routes (they "do not exist"), or
 * FEATURE_DISABLED for real features, chosen by `whenOff`.
 */
export function requireCapability(
  ctx: AppContext,
  envGate: EnvGate,
  flag: FeatureFlagKey | null,
  whenOff: 'not_found' | 'disabled' = 'not_found',
): RequestHandler {
  return async (_req, _res, next) => {
    const on = ctx.env[envGate] && (flag ? await isFlagEnabled(ctx.db, flag) : true);
    if (on) return next();
    next(whenOff === 'not_found' ? new AppError('NOT_FOUND') : new AppError('FEATURE_DISABLED'));
  };
}

let storageSingleton: StorageAdapter | undefined;
/** Local private storage (D-025). Root is outside any served directory. */
export function storage(): StorageAdapter {
  storageSingleton ??= localStorageAdapter(
    process.env.CLIPX_UPLOAD_DIR ?? join(process.cwd(), '../../.local/uploads'),
  );
  return storageSingleton;
}

export function scanner(ctx: AppContext): MalwareScanner {
  return ctx.env.UPLOADS_DEV_SCAN_AUTOCLEAN && ctx.env.APP_ENV !== 'production'
    ? devAutocleanScanner
    : noScanner;
}
