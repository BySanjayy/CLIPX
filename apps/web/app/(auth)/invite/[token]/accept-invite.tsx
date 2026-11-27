'use client';

import { TokenAction } from '@/components/auth-forms';

const path = (t: string) => `/invitations/${encodeURIComponent(t)}/accept`;

export function AcceptInvite({ token }: { token: string }) {
  return (
    <TokenAction
      token={token}
      path={path}
      success="You have joined the workspace. Switch to it from the top bar."
      failure="This invitation is invalid, expired, or for a different email address."
    />
  );
}
