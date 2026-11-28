'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { MeResponse } from '@clipx/contracts';
import { Alert, useToast } from '@clipx/ui';
import { api } from '@/lib/api';
import {
  normaliseReferralCode,
  referralBelongsToAccount,
  type StoredReferral,
} from '@/lib/referral-code';
import { claimErrorText, isDefinitiveClaimError } from '@/lib/referral-errors';

/**
 * R-3 (D-036): referral attribution from a share link (/register?ref=CODE).
 *
 * The code is kept in this browser (localStorage, every access wrapped in try/catch) from the
 * register page until the account is signed in with a verified email; the app then claims it
 * once (POST /referrals/claim) and forgets it. A definitive refusal also forgets it and shows a
 * short, non-blocking message; a transient failure (network, rate limit, 5xx) keeps it for the
 * next visit. Nothing here is trusted by the API, which re-checks every claim.
 */

export const REFERRAL_STORAGE_KEY = 'clipx.referral';
export function readStoredReferral(): StoredReferral | null {
  try {
    const raw = window.localStorage.getItem(REFERRAL_STORAGE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<StoredReferral>;
    const code = normaliseReferralCode(typeof v.code === 'string' ? v.code : null);
    return code && typeof v.savedAt === 'number' ? { code, savedAt: v.savedAt } : null;
  } catch {
    return null;
  }
}

export function storeReferral(code: string, now = Date.now()): void {
  try {
    window.localStorage.setItem(REFERRAL_STORAGE_KEY, JSON.stringify({ code, savedAt: now }));
  } catch {
    /* storage unavailable: the code can still be entered on the Referrals page */
  }
}

export function clearStoredReferral(): void {
  try {
    window.localStorage.removeItem(REFERRAL_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Register page note: keeps a valid ?ref= code for after email verification, and says so.
 * Must sit inside a Suspense boundary (useSearchParams).
 */
export function ReferralSignupNote() {
  const params = useSearchParams();
  const raw = params.get('ref');
  const [code, setCode] = useState<string | null>(null);
  const invalid = !!raw && !normaliseReferralCode(raw);
  useEffect(() => {
    const fromLink = normaliseReferralCode(params.get('ref'));
    if (fromLink) storeReferral(fromLink);
    setCode(fromLink ?? readStoredReferral()?.code ?? null);
  }, [params]);
  if (invalid) {
    return (
      <Alert tone="warning">
        The referral code in this link is not valid, so it will not be applied. You can create your
        account as usual.
      </Alert>
    );
  }
  if (!code) return null;
  return (
    <Alert tone="info">
      <span data-testid="referral-note">
        Referral code <span className="font-mono font-semibold">{code}</span> will be applied after
        you verify your email and log in.
      </span>
    </Alert>
  );
}

/** Verify-email page note while a code is waiting to be claimed. */
export function ReferralPendingNote() {
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => setCode(readStoredReferral()?.code ?? null), []);
  if (!code) return null;
  return (
    <p className="mt-4 text-sm text-fg-secondary">
      Your referral code <span className="font-mono font-semibold text-fg">{code}</span> is applied
      the next time you are logged in with a verified email.
    </p>
  );
}

/** One claim attempt per user and code per page load (StrictMode runs effects twice). */
const attempted = new Set<string>();

/** Mounted in the signed-in app shell: claims a stored code once the email is verified. */
export function ReferralAutoClaim({
  me,
}: {
  me: Pick<MeResponse, 'id' | 'emailVerified' | 'createdAt'>;
}) {
  const toast = useToast();
  useEffect(() => {
    if (!me.emailVerified) return;
    const stored = readStoredReferral();
    if (!stored) return;
    if (!referralBelongsToAccount(stored, me.createdAt)) {
      // Not part of this account's sign-up; the code can still be entered by hand.
      clearStoredReferral();
      return;
    }
    const key = `${me.id}:${stored.code}`;
    if (attempted.has(key)) return;
    attempted.add(key);
    api('/referrals/claim', { method: 'POST', body: { code: stored.code } })
      .then(() => {
        clearStoredReferral();
        toast(`Referral code ${stored.code} applied.`, 'success');
      })
      .catch((e: unknown) => {
        if (!isDefinitiveClaimError(e)) return; // kept for the next visit
        clearStoredReferral();
        toast(`Referral code ${stored.code} was not applied. ${claimErrorText(e)}`, 'info');
      });
  }, [me.id, me.emailVerified, me.createdAt, toast]);
  return null;
}
