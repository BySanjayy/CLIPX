'use client';

import Link from 'next/link';
import { Alert } from '@clipx/ui';

/**
 * Plain explanations for every MS §17 join/apply failure. `code` is the API error code;
 * `message` is the API's own message, always shown so the specific reason is never lost.
 */
const TITLES: Record<string, string> = {
  SOCIAL_ACCOUNT_NOT_CONNECTED: 'A connected platform account is needed to join',
  CREATOR_NOT_ELIGIBLE: 'You are not eligible for this campaign',
  APPLICATION_REQUIRED: 'This campaign takes applications',
  CAMPAIGN_NOT_ACTIVE: 'This campaign is not accepting creators',
  ALREADY_JOINED: 'You have already joined this campaign',
  UNSUPPORTED_PLATFORM: 'This campaign uses a platform that is not available yet',
  PERMISSION_DENIED: 'A creator account is needed',
  EMAIL_NOT_VERIFIED: 'Verify your email first',
  NOT_FOUND: 'This campaign is not available to you',
  INVALID_TOKEN: 'This invitation cannot be used',
  CONFLICT: 'This could not be completed',
  RATE_LIMITED: 'Too many attempts',
};

export function JoinProblem({
  code,
  message,
  sandboxAvailable,
  tone = 'warning',
}: {
  code: string;
  message: string;
  /** True only when the API reports simulated connections are available (local/test). */
  sandboxAvailable?: boolean;
  tone?: 'warning' | 'danger';
}) {
  const title = TITLES[code] ?? 'This could not be completed';
  return (
    <Alert tone={tone} className="flex flex-col gap-1.5">
      <strong className="font-semibold">{title}</strong>
      {code === 'SOCIAL_ACCOUNT_NOT_CONNECTED' ? (
        <>
          <span>
            Joining needs a connected YouTube or Instagram account. Platform connections launch with
            social integrations, so joining is not possible yet. You can still read the rules and
            save the campaign.
          </span>
          {sandboxAvailable && (
            <Link
              href="/creator/settings/preferences#platform-connections"
              className="font-medium text-primary-ink underline underline-offset-4"
            >
              Add a simulated connection (test environment only)
            </Link>
          )}
        </>
      ) : (
        <span>{message}</span>
      )}
      {code === 'EMAIL_NOT_VERIFIED' && (
        <span>Use the link in the email we sent when you signed up.</span>
      )}
      {code === 'PERMISSION_DENIED' && (
        <span>Switch to your creator workspace from the top bar, or create a creator account.</span>
      )}
    </Alert>
  );
}
