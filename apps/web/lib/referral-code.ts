/** Pure referral helpers (no client-only imports: the register page uses them on the server). */

/** Same format the API accepts (claimReferralSchema): 6-20 letters or digits, upper-cased. */
export const REFERRAL_CODE_RE = /^[A-Z0-9]{6,20}$/;

/** A valid referral code from a link or a form, upper-cased; null when it is not one. */
export function normaliseReferralCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const code = raw.trim().toUpperCase();
  return REFERRAL_CODE_RE.test(code) ? code : null;
}

/** A code from a share link, kept in this browser until it is claimed (R-3). */
export interface StoredReferral {
  code: string;
  /** Epoch milliseconds when the link was opened. */
  savedAt: number;
}

/**
 * A code saved this long after the account was created was not part of its sign-up (for
 * example, someone else's link opened later on a shared computer), so it is not claimed
 * automatically. One hour of slack covers clock differences between browser and server.
 */
export const SIGNUP_SLACK_MS = 60 * 60_000;

/** The stored code was saved before (or around) this account's registration. */
export function referralBelongsToAccount(
  stored: StoredReferral,
  accountCreatedAt: string,
): boolean {
  const created = new Date(accountCreatedAt).getTime();
  return Number.isFinite(created) && stored.savedAt <= created + SIGNUP_SLACK_MS;
}
