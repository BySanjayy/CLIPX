import { ApiError } from './api';

/**
 * The same claim can never succeed: unknown code (404), own code (400), already attributed,
 * claim window over or circular (409). Anything else (network, 401, 403, 429, 5xx) may.
 */
export const isDefinitiveClaimError = (e: unknown) =>
  e instanceof ApiError && (e.status === 400 || e.status === 404 || e.status === 409);

/** Readable text for a refused claim; the API's message is already user-facing. */
export function claimErrorText(e: unknown): string {
  if (!(e instanceof ApiError)) return 'The referral code could not be applied. Try again later.';
  if (e.status === 404) return 'We could not find that referral code. Check it and try again.';
  return e.message;
}
